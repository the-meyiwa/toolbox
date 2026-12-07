/* ============================================================
   TOOLBOX — Module Manifest Schema, Permissions & Packaging

   One canonical contract for user- and Assistant-built Modules.
   ============================================================ */

import { CATEGORY_IDS } from '../../registry/schema.js';
import { KIND_IDS } from '../../registry/kinds.js';
import { validateChatTool } from '../assistant/chat-tools.js';
import { MODULE_ICON_PRESETS, sanitizeModuleIcon, moduleToRegistryEntry } from './registry-entry.js';

export { MODULE_ICON_PRESETS, sanitizeModuleIcon, moduleToRegistryEntry };

export const MODULE_FORMAT = 'toolbox.module';
export const MODULE_SCHEMA_VERSION = 1;
export const MAX_SOURCE_BYTES = 512 * 1024;
export const MAX_REVISIONS = 15;

export const MODULE_PERMISSIONS = Object.freeze({
  storage: {
    id: 'storage',
    label: 'Private storage',
    description: 'Save and load data private to this Module on your device',
    risk: 'low',
  },
  clipboard: {
    id: 'clipboard',
    label: 'Clipboard copy',
    description: 'Copy results to your clipboard when you trigger an action',
    risk: 'low',
  },
  artifacts: {
    id: 'artifacts',
    label: 'Work handoff',
    description: 'Receive work from other tools and pass outputs onward',
    risk: 'low',
  },
  'files:read': {
    id: 'files:read',
    label: 'Read Files',
    description: 'List and read files saved in Toolbox Files',
    risk: 'medium',
  },
  'files:write': {
    id: 'files:write',
    label: 'Save to Files',
    description: 'Save generated outputs into Toolbox Files',
    risk: 'medium',
  },
  actions: {
    id: 'actions',
    label: 'Run Toolbox tools',
    description: 'Inspect and invoke safe built-in Toolbox capabilities',
    risk: 'medium',
  },
  network: {
    id: 'network',
    label: 'Web requests',
    description: 'Connect to external HTTPS services (marks this Module as Online)',
    risk: 'elevated',
  },
});

export const PERMISSION_IDS = Object.freeze(Object.keys(MODULE_PERMISSIONS));

export function normalizeModuleId(raw, fallbackName = 'module') {
  let slug = String(raw || fallbackName || 'module')
    .toLowerCase()
    .trim()
    .replace(/^mod-+/i, '')
    .replace(/[^a-z0-9]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 52)
    .replace(/-+$/g, '');
  if (!slug) slug = 'custom';
  return `mod-${slug}`;
}

export function bumpPatchVersion(version = '1.0.0') {
  const m = /^(\d+)\.(\d+)\.(\d+)$/.exec(String(version || '').trim());
  if (!m) return '1.0.1';
  return `${m[1]}.${m[2]}.${Number(m[3]) + 1}`;
}

const utf8Bytes = (s) => new TextEncoder().encode(String(s ?? '')).length;

function cleanStringList(raw, { max = 20, maxLen = 60, lower = false } = {}) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    let v = String(item ?? '').trim().slice(0, maxLen);
    if (lower) v = v.toLowerCase();
    if (!v || seen.has(v)) continue;
    seen.add(v);
    out.push(v);
    if (out.length >= max) break;
  }
  return out;
}

function cleanKindsList(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const k = String(item ?? '').trim();
    if (!KIND_IDS.has(k) || seen.has(k)) continue;
    seen.add(k);
    out.push(k);
  }
  return out;
}

function cleanPermissions(raw) {
  if (!Array.isArray(raw)) return [];
  const seen = new Set();
  const out = [];
  for (const item of raw) {
    const p = String(item ?? '').trim();
    if (!Object.hasOwn(MODULE_PERMISSIONS, p) || seen.has(p)) continue;
    seen.add(p);
    out.push(p);
  }
  return out;
}

function normalizeDeclarativeId(id) {
  let clean = String(id || 'mod').toLowerCase().replace(/[^a-z0-9_]+/g, '_').replace(/^_+|_+$/g, '').slice(0, 40);
  if (!clean || !/^[a-z]/.test(clean)) clean = `m_${clean || 'tool'}`.slice(0, 40);
  return clean;
}

function cleanRevisions(raw) {
  if (!Array.isArray(raw)) return [];
  return raw
    .filter(r => r && typeof r === 'object' && (r.kind === 'declarative' || r.kind === 'sandbox'))
    .slice(0, MAX_REVISIONS)
    .map(r => ({
      version: /^\d+\.\d+\.\d+$/.test(String(r.version || '')) ? String(r.version) : '1.0.0',
      savedAt: Number.isFinite(r.savedAt) ? r.savedAt : Date.now(),
      note: String(r.note || '').trim().slice(0, 120),
      kind: r.kind,
      source: r.kind === 'sandbox' && r.source ? {
        html: String(r.source.html ?? ''),
        css: String(r.source.css ?? ''),
        js: String(r.source.js ?? ''),
      } : null,
      definition: r.kind === 'declarative' && r.definition ? r.definition : null,
    }));
}

export function validateModuleManifest(input, { existing = null } = {}) {
  if (!input || typeof input !== 'object') {
    throw new Error('A Module manifest object is required.');
  }

  const name = String(input.name ?? '').trim().slice(0, 64);
  if (!name) throw new Error('Module name is required.');

  const id = existing?.id || normalizeModuleId(input.id, name);
  if (!/^mod-[a-z0-9][a-z0-9-]{0,59}$/.test(id)) {
    throw new Error(`Invalid Module id "${id}".`);
  }

  const rawVersion = String(input.version ?? existing?.version ?? '1.0.0').trim();
  const version = /^\d+\.\d+\.\d+$/.test(rawVersion) ? rawVersion : '1.0.0';

  const rawDesc = String(input.description ?? existing?.description ?? '').trim().replace(/\.+$/, '').slice(0, 160);
  const description = rawDesc || `${name} custom Module`;

  const rawCategory = input.category ?? existing?.category;
  const category = (rawCategory == null || rawCategory === '') ? 'everyday' : String(rawCategory).trim();
  if (!CATEGORY_IDS.has(category) || category === 'private') {
    throw new Error(`Invalid Module category "${category}".`);
  }

  let kind = input.kind ?? existing?.kind;
  if (!kind) {
    if (input.definition) kind = 'declarative';
    else if (input.source) kind = 'sandbox';
  }
  if (kind !== 'declarative' && kind !== 'sandbox') {
    throw new Error('Module kind must be "declarative" or "sandbox".');
  }

  let iconKey = 'cube';
  if (typeof input.iconKey === 'string' && Object.hasOwn(MODULE_ICON_PRESETS, input.iconKey)) {
    iconKey = input.iconKey;
  } else if (typeof input.icon === 'string' && Object.hasOwn(MODULE_ICON_PRESETS, input.icon)) {
    iconKey = input.icon;
  } else if (input.icon) {
    const matched = Object.entries(MODULE_ICON_PRESETS).find(([, svg]) => svg === String(input.icon).trim());
    iconKey = matched ? matched[0] : 'custom';
  } else if (existing?.iconKey) {
    iconKey = existing.iconKey;
  }

  const icon = sanitizeModuleIcon(
    input.icon && !Object.hasOwn(MODULE_ICON_PRESETS, input.icon)
      ? input.icon
      : (iconKey !== 'custom' ? iconKey : (existing?.icon || 'cube'))
  );

  const layout = (input.layout ?? existing?.layout) === 'wide' ? 'wide' : 'standard';

  let keywords = cleanStringList(input.keywords ?? existing?.keywords ?? [], { max: 24, maxLen: 40, lower: true });
  if (!keywords.length) {
    const words = name.toLowerCase().replace(/[^a-z0-9\s-]/g, ' ').split(/\s+/).filter(Boolean);
    keywords = [...new Set([...words, 'module', 'custom'])].slice(0, 24);
  }

  const intents = cleanStringList(input.intents ?? existing?.intents ?? [], { max: 12, maxLen: 80 });
  const accepts = cleanKindsList(input.accepts ?? existing?.accepts ?? []);
  const produces = cleanKindsList(input.produces ?? existing?.produces ?? []);
  const permissions = cleanPermissions(input.permissions ?? existing?.permissions ?? []);
  const enabled = typeof input.enabled === 'boolean' ? input.enabled : (existing?.enabled ?? true);
  const author = String(input.author ?? existing?.author ?? '').trim().slice(0, 64);

  let definition = null;
  let source = null;

  if (kind === 'declarative') {
    const rawDef = input.definition || (existing?.kind === 'declarative' ? existing.definition : null);
    if (!rawDef || typeof rawDef !== 'object') {
      throw new Error('Declarative Modules require a definition with inputs and outputs.');
    }
    const validated = validateChatTool({
      ...rawDef,
      id: normalizeDeclarativeId(rawDef.id || id),
      name,
      description,
    });
    definition = {
      inputs: validated.inputs,
      outputs: validated.outputs,
    };
  } else {
    const rawSrc = input.source ?? (existing?.kind === 'sandbox' ? existing.source : {});
    source = {
      html: String(rawSrc?.html ?? ''),
      css: String(rawSrc?.css ?? ''),
      js: String(rawSrc?.js ?? ''),
    };
    const totalBytes = utf8Bytes(source.html) + utf8Bytes(source.css) + utf8Bytes(source.js);
    if (totalBytes > MAX_SOURCE_BYTES) {
      throw new Error(`Module source exceeds the ${Math.round(MAX_SOURCE_BYTES / 1024)} KB size limit.`);
    }
  }

  const now = Date.now();
  const createdAt = Number.isFinite(input.createdAt) ? input.createdAt : (Number.isFinite(existing?.createdAt) ? existing.createdAt : now);
  const updatedAt = Number.isFinite(input.updatedAt) ? input.updatedAt : now;
  const revisions = cleanRevisions(input.revisions ?? existing?.revisions ?? []);

  return {
    id,
    name,
    version,
    description,
    category,
    kind,
    iconKey,
    icon,
    layout,
    keywords,
    intents,
    accepts,
    produces,
    permissions,
    enabled,
    author,
    definition,
    source,
    revisions,
    createdAt,
    updatedAt,
  };
}

export function toManifestSummary(manifest) {
  return {
    id: manifest.id,
    name: manifest.name,
    version: manifest.version,
    description: manifest.description,
    category: manifest.category,
    kind: manifest.kind,
    iconKey: manifest.iconKey,
    icon: manifest.icon,
    layout: manifest.layout,
    keywords: manifest.keywords,
    intents: manifest.intents,
    accepts: manifest.accepts,
    produces: manifest.produces,
    permissions: manifest.permissions,
    enabled: manifest.enabled !== false,
    author: manifest.author || '',
    createdAt: manifest.createdAt,
    updatedAt: manifest.updatedAt,
  };
}

export function serializeModulePackage(manifest) {
  const m = validateModuleManifest(manifest);
  const pkg = {
    format: MODULE_FORMAT,
    schemaVersion: MODULE_SCHEMA_VERSION,
    exportedAt: new Date().toISOString(),
    module: {
      id: m.id,
      name: m.name,
      version: m.version,
      description: m.description,
      category: m.category,
      kind: m.kind,
      iconKey: m.iconKey,
      icon: m.icon,
      layout: m.layout,
      keywords: m.keywords,
      intents: m.intents,
      accepts: m.accepts,
      produces: m.produces,
      permissions: m.permissions,
      author: m.author,
      definition: m.definition,
      source: m.source,
    },
  };
  return JSON.stringify(pkg, null, 2);
}

export function parseModulePackage(raw) {
  let parsed = raw;
  if (typeof raw === 'string') {
    try {
      parsed = JSON.parse(raw);
    } catch {
      throw new Error('This Module file is not valid JSON.');
    }
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new Error('This file is not a valid Toolbox Module.');
  }
  if (parsed.format && parsed.format !== MODULE_FORMAT) {
    throw new Error('Unsupported Module package format.');
  }
  const payload = parsed.module && typeof parsed.module === 'object' ? parsed.module : parsed;
  return validateModuleManifest(payload);
}
