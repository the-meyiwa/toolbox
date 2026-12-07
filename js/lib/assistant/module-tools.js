/* ============================================================
   TOOLBOX — Assistant Modules Tool Pack
   Enables the Assistant to create, inspect, update, open and manage
   persistent user-owned Toolbox Modules via the authoritative store.
   ============================================================ */

import { registerToolPack } from './tool-packs.js';
import { CATEGORY_IDS } from '../../registry/schema.js';
import { MODULE_ICON_PRESETS, PERMISSION_IDS } from '../modules/schema.js';
import {
  deleteModule,
  forkModule,
  getModule,
  listModules,
  saveModule,
} from '../modules/store.js';

const MODULE_TOOL_DECLARATIONS = [
  {
    name: 'modules_list',
    description: 'List installed persistent custom Toolbox Modules (separate from built-in tools and temporary chat mini-tools).',
    parameters: {
      type: 'OBJECT',
      properties: {
        kind: { type: 'STRING', enum: ['declarative', 'sandbox'], description: 'Optional filter by Module kind.' },
      },
    },
  },
  {
    name: 'modules_get',
    description: 'Read full manifest, permissions, and definition/source of an installed Toolbox Module by ID.',
    parameters: {
      type: 'OBJECT',
      properties: {
        id: { type: 'STRING', description: 'The Module id (e.g., mod-tip-split).' },
      },
      required: ['id'],
    },
  },
  {
    name: 'modules_create',
    description: 'Create and install a persistent reusable Toolbox Module saved to the user’s Toolbox and appearing in Tools and Search. Use kind "declarative" for structured calculators/text transformers, or "sandbox" for HTML/CSS/JS widgets using window.Toolbox SDK. Request only the minimum required permissions.',
    parameters: {
      type: 'OBJECT',
      properties: {
        id: { type: 'STRING', description: 'Optional slug id (normalized with mod- prefix).' },
        name: { type: 'STRING', description: 'Short display name (1-64 chars).' },
        description: { type: 'STRING', description: 'One concise sentence describing what the Module does.' },
        category: { type: 'STRING', description: 'Valid public category id (e.g., everyday, developer, numbers, text, business, design, productivity->everyday).' },
        kind: { type: 'STRING', enum: ['declarative', 'sandbox'], description: 'Module runtime type.' },
        iconKey: { type: 'STRING', enum: Object.keys(MODULE_ICON_PRESETS), description: 'Preset SVG icon key.' },
        layout: { type: 'STRING', enum: ['standard', 'wide'] },
        keywords: { type: 'ARRAY', items: { type: 'STRING' } },
        intents: { type: 'ARRAY', items: { type: 'STRING' } },
        permissions: { type: 'ARRAY', items: { type: 'STRING', enum: PERMISSION_IDS }, description: 'Minimal permissions needed.' },
        definition: {
          type: 'OBJECT',
          description: 'Required when kind is "declarative": { inputs, outputs } matching Toolbox declarative format.',
        },
        source: {
          type: 'OBJECT',
          properties: {
            html: { type: 'STRING' },
            css: { type: 'STRING' },
            js: { type: 'STRING' },
          },
          description: 'Required when kind is "sandbox". Uses CSS variables (--surface, --text, --ink, --line) and window.Toolbox SDK.',
        },
      },
      required: ['name', 'kind'],
    },
  },
  {
    name: 'modules_update',
    description: 'Update an existing installed Toolbox Module by id. Automatically records a revision snapshot and bumps patch version.',
    parameters: {
      type: 'OBJECT',
      properties: {
        id: { type: 'STRING', description: 'Installed Module id to update.' },
        name: { type: 'STRING' },
        description: { type: 'STRING' },
        category: { type: 'STRING' },
        iconKey: { type: 'STRING', enum: Object.keys(MODULE_ICON_PRESETS) },
        keywords: { type: 'ARRAY', items: { type: 'STRING' } },
        permissions: { type: 'ARRAY', items: { type: 'STRING', enum: PERMISSION_IDS } },
        enabled: { type: 'BOOLEAN' },
        definition: { type: 'OBJECT' },
        source: { type: 'OBJECT', properties: { html: { type: 'STRING' }, css: { type: 'STRING' }, js: { type: 'STRING' } } },
        note: { type: 'STRING', description: 'Short revision note.' },
      },
      required: ['id'],
    },
  },
  {
    name: 'modules_fork',
    description: 'Clone an existing installed Toolbox Module into a new remix.',
    parameters: {
      type: 'OBJECT',
      properties: {
        id: { type: 'STRING', description: 'Source Module id.' },
        name: { type: 'STRING', description: 'Name for the remixed copy.' },
      },
      required: ['id'],
    },
  },
  {
    name: 'modules_open',
    description: 'Open an installed Module or the Modules Hub/Studio in Toolbox.',
    parameters: {
      type: 'OBJECT',
      properties: {
        id: { type: 'STRING', description: 'Optional Module id to open; omit to open the Modules Hub.' },
        edit: { type: 'BOOLEAN', description: 'If true, open this Module in Module Studio for editing.' },
      },
    },
  },
  {
    name: 'modules_delete',
    description: 'Delete an installed user Module. Ask the user to confirm first and pass confirmed: true.',
    parameters: {
      type: 'OBJECT',
      properties: {
        id: { type: 'STRING', description: 'Installed Module id to delete.' },
        confirmed: { type: 'BOOLEAN', description: 'Must be true only after the user confirmed removal.' },
      },
      required: ['id'],
    },
  },
];

function normalizeCategory(cat) {
  const c = String(cat || '').trim().toLowerCase();
  if (CATEGORY_IDS.has(c) && c !== 'private') return c;
  return 'everyday';
}

async function execute(name, args = {}) {
  try {
    if (name === 'modules_list') {
      const all = await listModules();
      const filtered = args.kind ? all.filter(m => m.kind === args.kind) : all;
      return {
        status: 'success',
        modules: filtered.map(m => ({
          id: m.id,
          name: m.name,
          version: m.version,
          kind: m.kind,
          enabled: m.enabled !== false,
          category: m.category,
          description: m.description,
          permissions: m.permissions || [],
          hash: `#${m.id}`,
        })),
        message: filtered.length
          ? `Found ${filtered.length} installed Module${filtered.length === 1 ? '' : 's'}.`
          : 'No custom Modules are installed yet.',
      };
    }

    if (name === 'modules_get') {
      const mod = await getModule(args.id);
      if (!mod) return { status: 'error', success: false, message: `No Module with id "${args.id}" was found.` };
      return { status: 'success', module: mod, message: `Loaded Module “${mod.name}” (v${mod.version}).` };
    }

    if (name === 'modules_create') {
      const mod = await saveModule({
        ...args,
        category: normalizeCategory(args.category),
      }, { note: 'Created by Assistant' });
      return {
        status: 'success',
        id: mod.id,
        name: mod.name,
        version: mod.version,
        kind: mod.kind,
        permissions: mod.permissions,
        hash: `#${mod.id}`,
        message: `Installed Module “${mod.name}” (#${mod.id}).`,
      };
    }

    if (name === 'modules_update') {
      const existing = await getModule(args.id);
      if (!existing) return { status: 'error', success: false, message: `No Module with id "${args.id}" was found.` };
      const patch = { ...existing, ...args };
      if (args.category !== undefined) patch.category = normalizeCategory(args.category);
      if (args.source && existing.source) {
        patch.source = { ...existing.source, ...args.source };
      }
      const updated = await saveModule(patch, {
        note: args.note || 'Updated by Assistant',
        bumpVersion: true,
      });
      return {
        status: 'success',
        id: updated.id,
        name: updated.name,
        version: updated.version,
        kind: updated.kind,
        hash: `#${updated.id}`,
        message: `Updated Module “${updated.name}” to v${updated.version}.`,
      };
    }

    if (name === 'modules_fork') {
      const forked = await forkModule(args.id, { name: args.name });
      return {
        status: 'success',
        id: forked.id,
        name: forked.name,
        version: forked.version,
        hash: `#${forked.id}`,
        message: `Created remix “${forked.name}” (#${forked.id}).`,
      };
    }

    if (name === 'modules_open') {
      if (!args.id) {
        if (typeof window !== 'undefined') window.location.hash = '#modules';
        return { status: 'success', hash: '#modules', message: 'Opened Modules.' };
      }
      const mod = await getModule(args.id);
      if (!mod) return { status: 'error', success: false, message: `No Module with id "${args.id}" was found.` };
      const target = args.edit ? `#modules?edit=${encodeURIComponent(mod.id)}` : `#${mod.id}`;
      if (typeof window !== 'undefined') window.location.hash = target;
      return { status: 'success', id: mod.id, hash: target, message: `Opened ${args.edit ? 'Module Studio for ' : ''}“${mod.name}”.` };
    }

    if (name === 'modules_delete') {
      const mod = await getModule(args.id);
      if (!mod) return { status: 'error', success: false, message: `No Module with id "${args.id}" was found.` };
      if (args.confirmed !== true) {
        return {
          status: 'confirmation_required',
          success: false,
          id: mod.id,
          name: mod.name,
          message: `Ask the user to confirm removing “${mod.name}” (${mod.id}) and its saved Module data before calling modules_delete with confirmed: true.`,
        };
      }
      await deleteModule(mod.id);
      return { status: 'success', id: mod.id, message: `Removed Module “${mod.name}”.` };
    }
  } catch (err) {
    return { status: 'error', success: false, message: err?.message || 'Module action failed.' };
  }
  return undefined;
}

registerToolPack({
  id: 'modules',
  declarations: MODULE_TOOL_DECLARATIONS,
  execute,
  groups: {
    modules: {
      label: 'Toolbox Modules: build, inspect, update, remix, open and manage reusable custom Modules installed in Toolbox',
      tools: MODULE_TOOL_DECLARATIONS.map(d => d.name),
      match: /\b(module|modules|tbmod|build (me )?(a )?(reusable |persistent |custom )?(tool|module)|create (a )?(reusable |persistent |custom )?(tool|module)|my modules|install(ed)? module|remix module|module studio)\b/i,
    },
  },
});

export { MODULE_TOOL_DECLARATIONS, execute as executeModuleTool };
