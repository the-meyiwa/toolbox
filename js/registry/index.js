/* ============================================================
   Registry access layer.

   Everything that needs to know about tools goes through here, so the
   raw array is never walked ad hoc across the app.
   ============================================================ */

import { TOOLS } from './tools.js';
import { CATEGORIES, CATEGORY_IDS, ALIASES, validateRegistry } from './schema.js';
import { TASKS, byTask, taskOf } from './kinds.js';
import {getCurrentUser} from '../lib/supabase.js';
import { TOOL_MERGES } from './merges.js';
import { interfaceAvailable } from './mobile.js';
import { listedTool } from './contextual.js';
export { listedTool, CONTEXTUAL_CONVERTERS } from './contextual.js';

export { TOOLS, CATEGORIES, ALIASES, TASKS, byTask, taskOf };

/** Core tool IDs cannot be overwritten or removed at runtime. */
const CORE_TOOL_IDS = new Set(TOOLS.map(t => t.id));
const DYNAMIC_TOOL_IDS = new Set();
const registryListeners = new Set();

for (const t of TOOLS) {
  if (!t.source) t.source = 'core';
}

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
function attachVisibilityGetter(tool) {
  const base = !!tool.hidden;
  Object.defineProperty(tool, 'hidden', { get: () => base || !canUseTool(tool), enumerable: true, configurable: true });
}
for (const t of TOOLS) attachVisibilityGetter(t);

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

   Built once from `accepts` / `produces`, updated in place when Modules load or unload. */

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

/* ---------------- dynamic Module runtime API ---------------- */

function notifyRegistryChange(detail) {
  for (const fn of registryListeners) {
    try { fn(detail); } catch (err) { console.error('registry listener failed', err); }
  }
  if (typeof window !== 'undefined' && typeof CustomEvent === 'function') {
    window.dispatchEvent(new CustomEvent('toolbox:registrychange', { detail }));
  }
}

function removeFromArray(arr, id) {
  for (let i = arr.length - 1; i >= 0; i--) {
    if (arr[i]?.id === id) arr.splice(i, 1);
  }
}

function removeDynamicInternal(id) {
  const existing = BY_ID.get(id);
  if (!existing || CORE_TOOL_IDS.has(id) || !DYNAMIC_TOOL_IDS.has(id)) return false;
  removeFromArray(TOOLS, id);
  removeFromArray(PUBLIC_TOOLS, id);
  removeFromArray(OFFLINE_TOOLS, id);
  BY_ID.delete(id);
  DYNAMIC_TOOL_IDS.delete(id);
  for (const kind of existing.accepts ?? []) {
    const bucket = ACCEPTS.get(kind);
    if (!bucket) continue;
    removeFromArray(bucket, id);
    if (!bucket.length) {
      ACCEPTS.delete(kind);
      OPENABLE_KINDS.delete(kind);
    }
  }
  return true;
}

export const isCoreTool = (id) => CORE_TOOL_IDS.has(id);
export const isDynamicTool = (id) => DYNAMIC_TOOL_IDS.has(id);
export const listDynamicTools = () => TOOLS.filter(t => DYNAMIC_TOOL_IDS.has(t.id));

export function onRegistryChange(fn) {
  if (typeof fn !== 'function') return () => {};
  registryListeners.add(fn);
  return () => registryListeners.delete(fn);
}

/**
 * Registers or replaces a runtime Module in the authoritative Toolbox registry.
 * Mutates live exports (TOOLS, BY_ID, PUBLIC_TOOLS, OFFLINE_TOOLS, ACCEPTS, OPENABLE_KINDS) in place.
 */
export function registerDynamicTool(tool) {
  if (!tool || typeof tool.id !== 'string' || !/^[a-z0-9][a-z0-9-]{1,63}$/.test(tool.id)) {
    throw new Error('Module id must be 2–64 lowercase letters, numbers, or hyphens.');
  }
  if (CORE_TOOL_IDS.has(tool.id)) {
    throw new Error(`Module id "${tool.id}" conflicts with a built-in Toolbox tool.`);
  }
  if (!tool.name || !String(tool.name).trim()) throw new Error('Module name is required.');
  if (!tool.description || !String(tool.description).trim()) throw new Error('Module description is required.');
  if (!tool.icon) throw new Error('Module icon is required.');
  if (!CATEGORY_IDS.has(tool.category) || tool.category === 'private') {
    throw new Error(`Invalid Module category "${tool.category}".`);
  }
  if (!Array.isArray(tool.keywords) || !tool.keywords.length) {
    throw new Error('Module requires at least one keyword.');
  }

  removeDynamicInternal(tool.id);

  const entry = {
    ...tool,
    description: String(tool.description).trim().replace(/\.+$/, ''),
    admin: false,
    source: 'module',
  };
  attachVisibilityGetter(entry);

  TOOLS.push(entry);
  BY_ID.set(entry.id, entry);
  PUBLIC_TOOLS.push(entry);
  if (entry.offline !== false) OFFLINE_TOOLS.push(entry);
  for (const kind of entry.accepts ?? []) {
    if (!ACCEPTS.has(kind)) ACCEPTS.set(kind, []);
    ACCEPTS.get(kind).push(entry);
    OPENABLE_KINDS.add(kind);
  }
  DYNAMIC_TOOL_IDS.add(entry.id);

  notifyRegistryChange({ type: 'register', id: entry.id, tool: entry });
  return entry;
}

export function unregisterDynamicTool(id) {
  const removed = removeDynamicInternal(id);
  if (removed) notifyRegistryChange({ type: 'unregister', id });
  return removed;
}

/* Structural problems surface loudly in dev; production builds are validated before ship. */
if (import.meta.env?.DEV) {
  const problems = validateRegistry(TOOLS);
  if (problems.length) {
    throw new Error(`Tool registry has ${problems.length} problem(s):\n  ${problems.join('\n  ')}`);
  }
}
