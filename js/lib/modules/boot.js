/* ============================================================
   TOOLBOX — Synchronous Module Boot Hydration

   Keeps startup fast by reading only the lightweight metadata cache
   and deferring runtime execution to dynamic import on open.
   ============================================================ */

import { registerDynamicTool, unregisterDynamicTool, isDynamicTool, listDynamicTools } from '../../registry/index.js';
import { registerModuleResolver } from '../../registry/loader.js';
import { moduleToRegistryEntry } from './registry-entry.js';

export const MODULE_INDEX_KEY = 'toolbox.modules.index.v1';

let resolverRegistered = false;

export function ensureModuleLoaderRegistered() {
  if (resolverRegistered) return;
  resolverRegistered = true;
  registerModuleResolver((id) => {
    if (!isDynamicTool(id)) return null;
    return () => import('./runtime.js').then((m) => m.createModuleToolExport(id));
  });
}

export function readModuleIndexCache() {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = JSON.parse(localStorage.getItem(MODULE_INDEX_KEY) || '[]');
    return Array.isArray(raw) ? raw.filter(item => item && typeof item.id === 'string') : [];
  } catch {
    return [];
  }
}

export function writeModuleIndexCache(summaries) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(MODULE_INDEX_KEY, JSON.stringify(summaries));
  } catch {
    /* private mode / quota exceeded */
  }
}

export function syncRegistryWithSummaries(summaries = []) {
  ensureModuleLoaderRegistered();
  const activeIds = new Set();
  let count = 0;

  for (const summary of summaries) {
    if (!summary || summary.enabled === false) continue;
    try {
      const entry = moduleToRegistryEntry(summary);
      registerDynamicTool(entry);
      activeIds.add(entry.id);
      count++;
    } catch (err) {
      console.warn('Skipped invalid cached Module', summary?.id, err);
    }
  }

  for (const existing of listDynamicTools()) {
    if (!activeIds.has(existing.id)) {
      unregisterDynamicTool(existing.id);
    }
  }
  return count;
}

export function hydrateInstalledModulesSync() {
  ensureModuleLoaderRegistered();
  return syncRegistryWithSummaries(readModuleIndexCache());
}
