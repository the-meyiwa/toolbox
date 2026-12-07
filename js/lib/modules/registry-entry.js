/* ============================================================
   TOOLBOX — Lightweight Module Registry Entry Helper
   Zero heavy dependencies so boot hydration keeps startup small.
   ============================================================ */

import { CATEGORY_IDS } from '../../registry/schema.js';
import { KIND_IDS } from '../../registry/kinds.js';

const iconSvg = (paths) => `<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.5" stroke-linecap="round" stroke-linejoin="round">${paths}</svg>`;

export const MODULE_ICON_PRESETS = Object.freeze({
  cube: iconSvg('<path d="M12 3 4 7.5v9L12 21l8-4.5v-9L12 3Z"/><path d="M12 12 4 7.5M12 12l8-4.5M12 12v9"/>'),
  calculator: iconSvg('<rect x="5" y="3" width="14" height="18" rx="2"/><path d="M8.5 7h7M9 12h.01M12 12h.01M15 12h.01M9 16h.01M12 16h.01M15 16h.01"/>'),
  sliders: iconSvg('<line x1="4" y1="7" x2="10" y2="7"/><line x1="14" y1="7" x2="20" y2="7"/><circle cx="12" cy="7" r="2"/><line x1="4" y1="17" x2="6" y2="17"/><line x1="10" y1="17" x2="20" y2="17"/><circle cx="8" cy="17" r="2"/>'),
  table: iconSvg('<rect x="3.5" y="4.5" width="17" height="15" rx="2"/><path d="M3.5 9.5h17M3.5 14.5h17M9.5 9.5v10"/>'),
  chart: iconSvg('<path d="M4 19h16"/><path d="M7 16v-5M12 16V6M17 16v-8"/>'),
  code: iconSvg('<path d="m8 8-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>'),
  spark: iconSvg('<path d="M12 3.5l1.7 4.6a2 2 0 0 0 1.2 1.2l4.6 1.7-4.6 1.7a2 2 0 0 0-1.2 1.2L12 18.5l-1.7-4.6a2 2 0 0 0-1.2-1.2L4.5 11l4.6-1.7a2 2 0 0 0 1.2-1.2z"/>'),
  compass: iconSvg('<circle cx="12" cy="12" r="9"/><polygon points="15.5 8.5 13.5 13.5 8.5 15.5 10.5 10.5 15.5 8.5"/>'),
  checklist: iconSvg('<path d="m4.5 7.5 1.8 1.8 3.2-3.3M12 7.5h7.5M4.5 16.5l1.8 1.8 3.2-3.3M12 16.5h7.5"/>'),
  file: iconSvg('<path d="M14 3H7a2 2 0 0 0-2 2v14a2 2 0 0 0 2 2h10a2 2 0 0 0 2-2V8z"/><path d="M14 3v5h5M9 13h6M9 17h4"/>'),
});

const UNSAFE_SVG_RE = /<\s*(?:script|foreignObject|iframe|object|embed)\b|javascript\s*:|data\s*:\s*text\/html|\bon[a-z]+\s*=/i;

export function sanitizeModuleIcon(raw) {
  if (typeof raw === 'string' && Object.hasOwn(MODULE_ICON_PRESETS, raw)) {
    return MODULE_ICON_PRESETS[raw];
  }
  const s = typeof raw === 'string' ? raw.trim() : '';
  if (!s || s.length > 8192 || !s.startsWith('<svg') || !s.endsWith('</svg>') || UNSAFE_SVG_RE.test(s)) {
    return MODULE_ICON_PRESETS.cube;
  }
  return s;
}

export function moduleToRegistryEntry(manifestOrSummary) {
  const m = manifestOrSummary;
  const permissions = Array.isArray(m.permissions) ? m.permissions : [];
  return {
    id: m.id,
    name: m.name,
    description: String(m.description || '').trim().replace(/\.+$/, ''),
    category: CATEGORY_IDS.has(m.category) && m.category !== 'private' ? m.category : 'everyday',
    keywords: Array.isArray(m.keywords) && m.keywords.length ? m.keywords : ['module', 'custom'],
    intents: Array.isArray(m.intents) ? m.intents : [],
    accepts: Array.isArray(m.accepts) ? m.accepts.filter(k => KIND_IDS.has(k)) : [],
    produces: Array.isArray(m.produces) ? m.produces.filter(k => KIND_IDS.has(k)) : [],
    icon: sanitizeModuleIcon(m.icon || m.iconKey),
    weight: 45,
    offline: !permissions.includes('network'),
    layout: m.layout === 'wide' ? 'wide' : 'standard',
    source: 'module',
    moduleKind: m.kind,
    moduleVersion: m.version || '1.0.0',
    permissions,
  };
}
