/* ============================================================
   Registry access layer.

   Everything that needs to know about tools goes through here, so the
   raw array is never walked ad hoc across the app.
   ============================================================ */

import { TOOLS } from './tools.js';
import { CATEGORIES, ALIASES, validateRegistry } from './schema.js';
import { TASKS, byTask, taskOf } from './kinds.js';
import {getCurrentUser} from '../lib/supabase.js';
import { TOOL_MERGES } from './merges.js';
import { interfaceAvailable } from './mobile.js';
import { listedTool } from './contextual.js';
export { listedTool, CONTEXTUAL_CONVERTERS } from './contextual.js';

export { TOOLS, CATEGORIES, ALIASES, TASKS, byTask, taskOf };

/** @type {Map<string, import('./schema.js').Tool>} */
export const BY_ID = new Map(TOOLS.map(t => [t.id, t]));

/* Private tools (`admin: true`) exist only for the people allowed to open them
   (js/lib/admin-access.js sets the gate once it knows who is signed in). Until
   then, and for everyone else, they count as hidden everywhere `hidden` is read. */
let gate = () => false;
let visibilityGate = () => undefined;
export function setToolVisibilityGate(fn) { visibilityGate = typeof fn === 'function' ? fn : () => undefined; }
export function setToolGate(fn) { gate = typeof fn === 'function' ? fn : () => false; }
/** True when this tool may be shown and opened by the person signed in now. */
export const canUseTool = (tool) => {
  if (!tool || !interfaceAvailable(tool.id) || (tool.hideSignedOut && !getCurrentUser())) return false;
  const override = tool.id === 'toolbox-admin' ? undefined : visibilityGate(tool.id);
  return typeof override === 'boolean' ? override : !tool.admin || gate(tool.id) === true;
};
for (const t of TOOLS) {
  const base = !!t.hidden;
  Object.defineProperty(t, 'hidden', { get: () => base || !canUseTool(t), enumerable: true, configurable: true });
}
/** The public catalogue: what counts and listings for everyone are built from. */
export const PUBLIC_TOOLS = TOOLS.filter(t => !t.admin);

/** Category id → display label, for search scoring and headings. */
export const CATEGORY_LABELS = Object.fromEntries(CATEGORIES.map(c => [c.id, c.label]));

/** Categories in display order, each with the tools whose primary home it is. */
export function categorised(tools = TOOLS) {
  const visible = tools.filter(listedTool);
  const byCat = new Map();
  for (const t of visible) {
    if (!byCat.has(t.category)) byCat.set(t.category, []);
    byCat.get(t.category).push(t);
  }
  return CATEGORIES
    .filter(c => byCat.has(c.id))
    .sort((a, b) => a.order - b.order)
    .map(c => ({
      ...c,
      // Heavier tools first so a category leads with what people use most.
      tools: byCat.get(c.id).sort((a, b) => (b.weight ?? 50) - (a.weight ?? 50) || a.name.localeCompare(b.name)),
    }));
}

/** Tools listing a category as primary or secondary. */
export function inCategory(categoryId) {
  return TOOLS.filter(t => listedTool(t) && (t.category === categoryId || (t.secondary ?? []).includes(categoryId)));
}

/** The most-used tools, for the home page shortcut row. */
export function popular(n = 8) {
  return [...TOOLS].filter(listedTool).sort((a, b) => (b.weight ?? 50) - (a.weight ?? 50)).slice(0, n);
}

/**
 * Resolve a URL hash to a live tool id, following retirements.
 * @returns {{id: string|null, redirected: boolean}}
 */
export function resolveId(rawId) {
  if (!rawId) return { id: null, redirected: false };
  if (BY_ID.has(rawId)) return { id: rawId, redirected: false };
  const target = ALIASES[rawId];
  if (target && BY_ID.has(target)) return { id: target, redirected: true };
  return { id: null, redirected: false };
}

/** resolveId for a whole hash route: a tool link may carry options after "?" (File Drop's
    pairing link is file-drop?room=…), which the tool reads from the hash itself. */
export function resolveRoute(raw) {
  const at = (raw || '').indexOf('?');
  const slug = at > 0 ? raw.slice(0, at) : raw;
  const params = new URLSearchParams(at > 0 ? raw.slice(at + 1) : '');
  const preset = TOOL_MERGES[slug];
  if (preset) {
    for (const [key, value] of Object.entries(preset.options)) if (!params.has(key)) params.set(key, String(value));
    params.set('mergedFrom', slug);
  }
  return { ...resolveId(slug), query: params.size ? `?${params}` : '' };
}

/** Tools that never touch the network — the ones safe to use offline. */
export const OFFLINE_TOOLS = TOOLS.filter(t => t.offline !== false && !t.admin);

/* ---------------- capability index ----------------

   Built once from `accepts` / `produces`. This is the whole of the
   interop story: a tool declares the kinds of work it can take and the
   kinds it can hand on, and the shell matches them up. No tool ever
   names another tool, so adding one never means editing another. */

/** @type {Map<string, import('./schema.js').Tool[]>} */
const ACCEPTS = new Map();
for (const tool of TOOLS) {
  for (const kind of tool.accepts ?? []) {
    if (!ACCEPTS.has(kind)) ACCEPTS.set(kind, []);
    ACCEPTS.get(kind).push(tool);
  }
}

/** Tools that can be handed an artifact of this kind, heaviest first. */
export function toolsAccepting(kind, { exclude } = {}) {
  return (ACCEPTS.get(kind) ?? [])
    .filter(t => !t.hidden && t.id !== exclude)
    .sort((a, b) => (b.weight ?? 50) - (a.weight ?? 50));
}

/** Every kind any tool can open. Used to decide whether an import is useful. */
export const OPENABLE_KINDS = new Set(ACCEPTS.keys());

/* Structural problems surface loudly in dev and quietly in production:
   a malformed entry should never take the whole app down. */
const problems = validateRegistry(TOOLS);
if (problems.length) {
  const message = `Tool registry has ${problems.length} problem(s):\n  ${problems.join('\n  ')}`;
  if (import.meta.env?.DEV) throw new Error(message);
  console.error(message);
}
