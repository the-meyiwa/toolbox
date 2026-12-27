import { createPersistedStore, createStore, type Store } from '@kernel/store';
import type { AppManifest, AppPermission } from './manifest';

export type PermissionDecision = 'granted' | 'denied';

export interface PermissionMetadata {
  label: string;
  description: string;
  risk: 'low' | 'medium' | 'high';
  systemOnly?: boolean;
}

export const PERMISSION_META: Record<AppPermission, PermissionMetadata> = {
  storage: {
    label: 'Isolated App Storage',
    description: 'Store private application data partitioned strictly to this application.',
    risk: 'low',
  },
  notifications: {
    label: 'Notifications',
    description: 'Send alerts and status notifications to the desktop shell.',
    risk: 'low',
  },
  'window:manage': {
    label: 'Window Controls',
    description: 'Update its own window title, badge, and attention indicator.',
    risk: 'low',
  },
  'intents:send': {
    label: 'Send App Requests',
    description: 'Launch or pass approved actions to compatible installed applications.',
    risk: 'low',
  },
  'intents:receive': {
    label: 'Handle App Requests',
    description: 'Respond when other applications send actions or files to it.',
    risk: 'low',
  },
  'clipboard:write': {
    label: 'Write Clipboard',
    description: 'Copy text onto the system clipboard.',
    risk: 'medium',
  },
  'clipboard:read': {
    label: 'Read Clipboard',
    description: 'Read text currently copied in the system clipboard.',
    risk: 'high',
  },
  'fs:read': {
    label: 'Read User Files',
    description: 'Browse and read files stored under /home and /tmp.',
    risk: 'medium',
  },
  'fs:write': {
    label: 'Modify User Files',
    description: 'Create, overwrite, rename, and delete files under /home and /tmp.',
    risk: 'high',
  },
  network: {
    label: 'Approved Network Access',
    description: 'Make web requests solely to HTTPS domains listed in its manifest.',
    risk: 'high',
  },
  'system:processes': {
    label: 'System Process Control',
    description: 'Inspect and terminate running application instances.',
    risk: 'high',
    systemOnly: true,
  },
  'system:apps': {
    label: 'Application Management',
    description: 'Install, update, disable, uninstall, and manage application permissions.',
    risk: 'high',
    systemOnly: true,
  },
  'system:settings': {
    label: 'Environment Settings',
    description: 'Read and modify desktop shell settings, workspaces, and accounts.',
    risk: 'high',
    systemOnly: true,
  },
};

export interface PendingPermissionPrompt {
  id: string;
  appId: string;
  appName: string;
  permission: AppPermission;
  reason?: string;
}

export class PermissionDeniedError extends Error {
  readonly permission: AppPermission;

  constructor(appId: string, permission: AppPermission, reason?: string) {
    super(
      reason ||
        `Permission "${permission}" was denied or not declared by application "${appId}".`,
    );
    this.name = 'PermissionDeniedError';
    this.permission = permission;
  }
}

type GrantMap = Record<string, Partial<Record<AppPermission, PermissionDecision>>>;
const STORAGE_KEY = 'toolbox.v2.permissions';

function sanitizeGrants(raw: unknown): GrantMap | null {
  if (!raw || typeof raw !== 'object') return null;
  return raw as GrantMap;
}

export class PermissionService {
  readonly store: Store<GrantMap>;
  readonly pendingRequestStore: Store<PendingPermissionPrompt | null>;
  private pendingResolver: ((granted: boolean) => void) | null = null;
  private promptQueue: Array<{
    prompt: PendingPermissionPrompt;
    resolve: (granted: boolean) => void;
  }> = [];
  private nextPromptId = 1;

  constructor() {
    this.store = createPersistedStore<GrantMap>(STORAGE_KEY, {}, sanitizeGrants);
    this.pendingRequestStore = createStore<PendingPermissionPrompt | null>(null);
  }

  getDecision(appId: string, permission: AppPermission): PermissionDecision | undefined {
    return this.store.getState()[appId]?.[permission];
  }

  isGranted(manifest: AppManifest, permission: AppPermission): boolean {
    if (!manifest.permissions.includes(permission)) return false;
    const decision = this.getDecision(manifest.id, permission);
    if (decision === 'denied') return false;
    if (manifest.class === 'system') return true;
    return decision === 'granted';
  }

  setGrant(appId: string, permission: AppPermission, decision: PermissionDecision): void {
    this.store.setState((prev) => ({
      ...prev,
      [appId]: {
        ...(prev[appId] || {}),
        [permission]: decision,
      },
    }));
  }

  revokePermission(appId: string, permission: AppPermission): void {
    this.store.setState((prev) => {
      const appGrants = { ...(prev[appId] || {}) };
      delete appGrants[permission];
      return { ...prev, [appId]: appGrants };
    });
  }

  revokeAll(appId: string): void {
    this.store.setState((prev) => {
      if (!(appId in prev)) return prev;
      const { [appId]: _removed, ...rest } = prev;
      return rest;
    });
  }

  getAppPermissions(
    manifest: AppManifest,
  ): Array<{ permission: AppPermission; meta: PermissionMetadata; status: PermissionDecision | 'prompt' }> {
    return manifest.permissions.map((permission) => {
      const decision = this.getDecision(manifest.id, permission);
      return {
        permission,
        meta: PERMISSION_META[permission],
        status: decision ?? (manifest.class === 'system' ? 'granted' : 'prompt'),
      };
    });
  }

  async ensure(
    manifest: AppManifest,
    permission: AppPermission,
    reason?: string,
  ): Promise<true> {
    if (!manifest.permissions.includes(permission)) {
      throw new PermissionDeniedError(
        manifest.id,
        permission,
        `Application "${manifest.name}" did not declare "${permission}" in its manifest.`,
      );
    }

    const existing = this.getDecision(manifest.id, permission);
    if (existing === 'granted') return true;
    if (existing === 'denied') {
      throw new PermissionDeniedError(
        manifest.id,
        permission,
        `Access to "${permission}" is denied for "${manifest.name}". You can grant it in Settings or Tools Manager.`,
      );
    }

    if (manifest.class === 'system') return true;

    const granted = await this.enqueuePrompt({
      id: `perm-${this.nextPromptId++}`,
      appId: manifest.id,
      appName: manifest.name,
      permission,
      reason: reason || PERMISSION_META[permission].description,
    });

    if (!granted) {
      throw new PermissionDeniedError(
        manifest.id,
        permission,
        `User denied "${permission}" for "${manifest.name}".`,
      );
    }
    return true;
  }

  resolvePending = (granted: boolean, remember = true): void => {
    const active = this.pendingRequestStore.getState();
    const resolve = this.pendingResolver;
    this.pendingResolver = null;
    this.pendingRequestStore.setState(null);

    if (active && remember) {
      this.setGrant(active.appId, active.permission, granted ? 'granted' : 'denied');
    }
    resolve?.(granted);
    this.pumpQueue();
  };

  cancelPendingForApp(appId: string): number {
    let cancelled = 0;
    const remaining: typeof this.promptQueue = [];
    for (const item of this.promptQueue) {
      if (item.prompt.appId === appId) {
        cancelled++;
        try {
          item.resolve(false);
        } catch {
          /* ignore */
        }
      } else {
        remaining.push(item);
      }
    }
    this.promptQueue = remaining;

    const active = this.pendingRequestStore.getState();
    if (active && active.appId === appId) {
      cancelled++;
      this.resolvePending(false, false);
    }
    return cancelled;
  }

  private enqueuePrompt(prompt: PendingPermissionPrompt): Promise<boolean> {
    return new Promise<boolean>((resolve) => {
      this.promptQueue.push({ prompt, resolve });
      this.pumpQueue();
    });
  }

  private pumpQueue(): void {
    if (this.pendingRequestStore.getState() || this.promptQueue.length === 0) return;
    const next = this.promptQueue.shift();
    if (!next) return;
    this.pendingResolver = next.resolve;
    this.pendingRequestStore.setState(next.prompt);
  }
}
