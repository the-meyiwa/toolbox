import type { ToolboxKernel } from '@kernel/kernel';
import {
  PERMANENT_DOCK_APP_ID,
  type EnvironmentSettings,
  type ThemePreference,
} from '@kernel/settings/settings-service';
import { isValidWallpaperPreset } from '@kernel/settings/wallpapers';
import { basename, dirname, normalizePath } from '@kernel/vfs/path';
import type { VfsNode } from '@kernel/vfs/types';
import { resetWindowPrefsCache } from '@kernel/window-manager/window-manager';
import type { DesktopPosition, Workspace, WorkspaceState } from '@kernel/workspace-manager/workspace-manager';
import type { AppRuntime } from './lifecycle';
import {
  ALL_PERMISSIONS,
  SYSTEM_ONLY_PERMISSIONS,
  validateAppManifest,
  validateAppSource,
  type AppPermission,
  type InstalledAppRecord,
} from './manifest';
import { isBuiltinStoreAppId } from './store-catalog';
import type { PermissionDecision } from './permissions';

export const SNAPSHOT_FORMAT = 'toolbox.snapshot.v1' as const;

export interface SerializedVfsNode {
  path: string;
  name: string;
  parent: string;
  kind: 'file' | 'directory';
  mimeType: string;
  size: number;
  contentBase64?: string;
  createdAt: number;
  updatedAt: number;
  revision: number;
}

export interface SerializedKvEntry {
  appId: string;
  key: string;
  value: unknown;
}

export interface WorkspaceSnapshot {
  format: typeof SNAPSHOT_FORMAT;
  exportedAt: number;
  settings: EnvironmentSettings;
  workspaces: WorkspaceState;
  vfs: SerializedVfsNode[];
  packages: InstalledAppRecord[];
  permissions: Record<string, Partial<Record<AppPermission, PermissionDecision>>>;
  kv: SerializedKvEntry[];
}

function bytesToBase64(bytes: Uint8Array): string {
  if (bytes.byteLength === 0) return '';
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let binary = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    binary += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(binary);
}

function base64ToBytes(encoded: string): Uint8Array {
  if (!encoded) return new Uint8Array();
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(encoded, 'base64'));
  }
  const binary = atob(encoded);
  const bytes = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

export async function exportWorkspaceSnapshot(
  kernel: ToolboxKernel,
  runtime: AppRuntime,
): Promise<string> {
  const rawNodes = await kernel.vfs.exportNodes();
  const vfs: SerializedVfsNode[] = rawNodes.map((n) => ({
    path: n.path,
    name: n.name,
    parent: n.parent,
    kind: n.kind,
    mimeType: n.mimeType,
    size: n.size,
    contentBase64: n.kind === 'file' ? bytesToBase64(n.content || new Uint8Array()) : undefined,
    createdAt: n.createdAt,
    updatedAt: n.updatedAt,
    revision: n.revision,
  }));

  const packages = runtime.registry
    .list({ includeDisabled: true })
    .filter((rec) => rec.manifest.class !== 'system')
    .map((rec) => {
      // Never serialize bearer private authorization leases into portable snapshot backups
      if (!rec.provenance?.privateAuthLease) return rec;
      const { privateAuthLease: _strippedLease, ...safeProvenance } = rec.provenance;
      return {
        ...rec,
        provenance: safeProvenance,
      };
    });

  const kv = await kernel.isolatedStorage.exportAll();

  const snapshot: WorkspaceSnapshot = {
    format: SNAPSHOT_FORMAT,
    exportedAt: Date.now(),
    settings: kernel.settings.store.getState(),
    workspaces: kernel.workspaces.store.getState(),
    vfs,
    packages,
    permissions: runtime.permissions.store.getState(),
    kv,
  };

  return JSON.stringify(snapshot, null, 2);
}

export async function importWorkspaceSnapshot(
  rawJson: string,
  kernel: ToolboxKernel,
  runtime: AppRuntime,
): Promise<{ importedFiles: number; importedPackages: number }> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawJson);
  } catch {
    throw new Error('Snapshot file is not valid JSON.');
  }

  if (!parsed || typeof parsed !== 'object') {
    throw new Error('Snapshot payload is empty or malformed.');
  }
  const obj = parsed as Record<string, unknown>;
  if (obj.format !== SNAPSHOT_FORMAT) {
    throw new Error('Unsupported snapshot format version.');
  }

  // Close active windows and clear persisted window session before mutating runtime state
  await runtime.closeAllWindows();
  runtime.resetWindowSession();
  resetWindowPrefsCache();

  // 1. Validate & import third-party packages (never allow system privilege escalation)
  let importedPackages = 0;
  if (Array.isArray(obj.packages)) {
    for (const entry of obj.packages) {
      if (!entry || typeof entry !== 'object') continue;
      const rec = entry as Record<string, unknown>;
      const manifestRaw = rec.manifest as Record<string, unknown> | undefined;
      if (!manifestRaw || manifestRaw.class === 'system') continue;
      const sourceRaw = rec.source;
      if (!sourceRaw) continue;
      try {
        const rawId = typeof manifestRaw.id === 'string' ? manifestRaw.id : '';
        const builtinStore = isBuiltinStoreAppId(rawId);
        const manifest = validateAppManifest(manifestRaw, {
          allowSystem: false,
          allowVerified: builtinStore,
        });
        const source = validateAppSource(sourceRaw);
        const rawProv = rec.provenance as Record<string, unknown> | undefined;
        const ownerAccountId =
          rawProv && typeof rawProv.ownerAccountId === 'string' && rawProv.ownerAccountId.trim()
            ? rawProv.ownerAccountId.trim()
            : undefined;
        const wasDistributedPrivate =
          rawProv?.installSource === 'private-distribution' || manifest.class === 'private';
        // Never allow snapshot import to downgrade private-distribution apps to 'snapshot'
        // (which would bypass signed 24h lease verification). Restored private apps carry
        // no lease and must reauthorize online via /access/check before launching.
        await runtime.registry.install(manifest, source, {
          installSource: builtinStore
            ? 'store-builtin'
            : wasDistributedPrivate
              ? 'private-distribution'
              : 'snapshot',
          ownerAccountId,
          allowStoreReplacement: false,
        });
        if (rec.enabled === false) {
          await runtime.registry.setEnabled(manifest.id, false);
        } else {
          await runtime.registry.setEnabled(manifest.id, true);
        }
        importedPackages++;
      } catch {
        /* skip invalid or disallowed packages */
      }
    }
  }

  // 2. Import VFS nodes (strictly normalizing every path to reject traversal segments)
  let importedFiles = 0;
  if (Array.isArray(obj.vfs)) {
    const nodes: VfsNode[] = [];
    for (const item of obj.vfs) {
      if (!item || typeof item !== 'object') continue;
      const n = item as Record<string, unknown>;
      if (typeof n.path !== 'string') {
        continue;
      }
      if (n.kind !== 'file' && n.kind !== 'directory') continue;
      let normalized: string;
      try {
        normalized = normalizePath(n.path);
      } catch {
        continue;
      }
      const parent = normalized === '/' ? '/' : dirname(normalized);
      const name = normalized === '/' ? '' : basename(normalized);
      const content =
        n.kind === 'file'
          ? base64ToBytes(typeof n.contentBase64 === 'string' ? n.contentBase64 : '')
          : undefined;
      if (n.kind === 'file') importedFiles++;
      nodes.push({
        path: normalized,
        name,
        parent,
        kind: n.kind,
        mimeType: typeof n.mimeType === 'string' ? n.mimeType : 'application/octet-stream',
        size: content ? content.byteLength : 0,
        content,
        createdAt: typeof n.createdAt === 'number' ? n.createdAt : Date.now(),
        updatedAt: typeof n.updatedAt === 'number' ? n.updatedAt : Date.now(),
        revision: typeof n.revision === 'number' ? n.revision : 1,
      });
    }
    await kernel.vfs.importNodes(nodes);
  }

  // 3. Import isolated app KV entries
  if (Array.isArray(obj.kv)) {
    const validKv: SerializedKvEntry[] = [];
    for (const entry of obj.kv) {
      if (!entry || typeof entry !== 'object') continue;
      const kvRec = entry as Record<string, unknown>;
      if (typeof kvRec.appId === 'string' && typeof kvRec.key === 'string') {
        validKv.push({
          appId: kvRec.appId,
          key: kvRec.key,
          value: kvRec.value ?? null,
        });
      }
    }
    await kernel.isolatedStorage.importEntries(validKv);
  }

  // 4. Import non-system permission grants (only for installed applications declaring that permission)
  if (obj.permissions && typeof obj.permissions === 'object') {
    const permObj = obj.permissions as Record<string, unknown>;
    for (const [appId, appPerms] of Object.entries(permObj)) {
      if (!appPerms || typeof appPerms !== 'object') continue;
      const installed = runtime.registry.get(appId);
      if (!installed) continue;
      for (const [perm, decision] of Object.entries(appPerms as Record<string, unknown>)) {
        if (
          (decision === 'granted' || decision === 'denied') &&
          ALL_PERMISSIONS.has(perm as AppPermission) &&
          !SYSTEM_ONLY_PERMISSIONS.has(perm as AppPermission) &&
          installed.manifest.permissions.includes(perm as AppPermission)
        ) {
          runtime.permissions.setGrant(appId, perm as AppPermission, decision);
        }
      }
    }
  }

  // 5. Restore settings
  if (obj.settings && typeof obj.settings === 'object') {
    const s = obj.settings as Record<string, unknown>;
    const current = kernel.settings.store.getState();
    const theme: ThemePreference =
      s.theme === 'light' || s.theme === 'dark' || s.theme === 'system' ? s.theme : 'system';
    const typography =
      s.typography === 'geist' || s.typography === 'manrope' || s.typography === 'system'
        ? s.typography
        : current.typography;
    const rawPinnedApps = Array.isArray(s.pinnedApps)
      ? s.pinnedApps.filter((x): x is string => typeof x === 'string')
      : current.pinnedApps;
    const pinnedApps = rawPinnedApps.includes(PERMANENT_DOCK_APP_ID)
      ? rawPinnedApps
      : [PERMANENT_DOCK_APP_ID, ...rawPinnedApps];
    const desktopPinnedApps = Array.isArray(s.desktopPinnedApps)
      ? s.desktopPinnedApps.filter((x): x is string => typeof x === 'string')
      : current.desktopPinnedApps;
    const wallpaper = isValidWallpaperPreset(s.wallpaper) ? s.wallpaper : current.wallpaper;
    const dockPosition =
      s.dockPosition === 'bottom' || s.dockPosition === 'left' || s.dockPosition === 'right'
        ? s.dockPosition
        : current.dockPosition;
    const dockSize =
      s.dockSize === 'sm' || s.dockSize === 'md' || s.dockSize === 'lg' ? s.dockSize : current.dockSize;
    kernel.settings.store.setState({
      ...current,
      theme,
      typography,
      pinnedApps,
      desktopPinnedApps,
      clock24h: Boolean(s.clock24h),
      reduceMotion: Boolean(s.reduceMotion),
      showDesktopIcons:
        typeof s.showDesktopIcons === 'boolean' ? s.showDesktopIcons : current.showDesktopIcons,
      wallpaper,
      dockPosition,
      dockSize,
      dockAutoHide: typeof s.dockAutoHide === 'boolean' ? s.dockAutoHide : current.dockAutoHide,
      manualTilingEnabled:
        typeof s.manualTilingEnabled === 'boolean'
          ? s.manualTilingEnabled
          : current.manualTilingEnabled,
      environmentMode:
        s.environmentMode === 'standard' || s.environmentMode === 'immersive'
          ? s.environmentMode
          : current.environmentMode,
      setupCompleted:
        typeof s.setupCompleted === 'boolean' ? s.setupCompleted : current.setupCompleted,
      unitSystem:
        s.unitSystem === 'metric' || s.unitSystem === 'imperial'
          ? s.unitSystem
          : current.unitSystem,
      autoSave: typeof s.autoSave === 'boolean' ? s.autoSave : current.autoSave,
      editorWrap: typeof s.editorWrap === 'boolean' ? s.editorWrap : current.editorWrap,
      keepToolWork: typeof s.keepToolWork === 'boolean' ? s.keepToolWork : current.keepToolWork,
      usageLearning:
        typeof s.usageLearning === 'boolean' ? s.usageLearning : current.usageLearning,
      swipeGestures:
        typeof s.swipeGestures === 'boolean' ? s.swipeGestures : current.swipeGestures,
      notificationsEnabled:
        typeof s.notificationsEnabled === 'boolean'
          ? s.notificationsEnabled
          : current.notificationsEnabled,
      assistantAutoSpeak:
        typeof s.assistantAutoSpeak === 'boolean'
          ? s.assistantAutoSpeak
          : current.assistantAutoSpeak,
    });
    kernel.settings.setTheme(theme);
    kernel.settings.setTypography(typography);
    kernel.settings.setReduceMotion(Boolean(s.reduceMotion));
  }

  // 6. Restore virtual workspaces
  if (obj.workspaces && typeof obj.workspaces === 'object') {
    const wsObj = obj.workspaces as Record<string, unknown>;
    if (Array.isArray(wsObj.workspaces) && wsObj.workspaces.length > 0) {
      const nextWorkspaces: Workspace[] = [];
      for (const item of wsObj.workspaces) {
        if (!item || typeof item !== 'object') continue;
        const w = item as Record<string, unknown>;
        if (typeof w.id === 'string' && w.id && typeof w.name === 'string' && w.name) {
          nextWorkspaces.push({
            id: w.id,
            name: w.name.slice(0, 32),
            createdAt: typeof w.createdAt === 'number' ? w.createdAt : Date.now(),
            desktopPositions:
              w.desktopPositions && typeof w.desktopPositions === 'object'
                ? (w.desktopPositions as Record<string, DesktopPosition>)
                : {},
          });
        }
      }
      if (nextWorkspaces.length > 0) {
        const activeId =
          typeof wsObj.activeWorkspaceId === 'string' &&
          nextWorkspaces.some((w) => w.id === wsObj.activeWorkspaceId)
            ? wsObj.activeWorkspaceId
            : nextWorkspaces[0]!.id;
        kernel.workspaces.store.setState({
          workspaces: nextWorkspaces,
          activeWorkspaceId: activeId,
        });
      }
    }
  }

  return { importedFiles, importedPackages };
}
