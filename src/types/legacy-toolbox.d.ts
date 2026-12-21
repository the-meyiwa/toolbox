/* Type declarations for legacy-toolbox/js/lib/* modules wired directly into Rebirth. */

declare module '*legacy-toolbox/js/lib/supabase.js' {
  export interface LegacySupabaseUser {
    id: string;
    email: string;
    token: string;
    refreshToken?: string;
    expiresAt?: number;
    username?: string;
    displayName?: string;
    avatarUrl?: string;
    profilePicture?: string;
    createdAt?: string;
    user_metadata?: Record<string, unknown>;
  }
  export const MADSELKIE_EMAILS: readonly string[];
  export function getSupabaseConfig(): { url: string; anonKey: string };
  export function saveSupabaseConfig(url: string, anonKey: string): void;
  export function testSupabaseConnection(): Promise<{ connected: boolean; message: string }>;
  export function getStorageMode(): 'local' | 'supabase';
  export function setStorageMode(mode: 'local' | 'supabase'): void;
  export function getCurrentUser(): LegacySupabaseUser | null;
  export function isUsernameAvailable(
    username: string,
    currentEmail?: string | null,
  ): { available: boolean; username?: string; error?: string };
  export function claimUsername(
    newUsername: string,
  ): { success: boolean; user?: LegacySupabaseUser | null; error?: string; message?: string };
  export function updateUserProfile(
    patch?: {
      username?: string;
      displayName?: string;
      avatarUrl?: string;
      profilePicture?: string;
      username_changed_at?: string;
    },
    opts?: { remote?: boolean },
  ): LegacySupabaseUser | null;
  export function syncProfileFromCloud(opts?: {
    force?: boolean;
  }): Promise<LegacySupabaseUser | null>;
  export function persistUserProfile(patch?: {
    username?: string;
    displayName?: string;
    avatarUrl?: string;
    profilePicture?: string;
  }): Promise<LegacySupabaseUser | null>;
  export function signInWithOAuth(provider: 'google' | 'github'): string;
  export function signInWithEmail(
    email: string,
    password: string,
  ): Promise<{ success: boolean; user?: LegacySupabaseUser; error?: string }>;
  export function signUpWithEmail(
    email: string,
    password: string,
  ): Promise<{
    success: boolean;
    user?: LegacySupabaseUser;
    requiresConfirmation?: boolean;
    error?: string;
  }>;
  export function refreshUserSession(): Promise<LegacySupabaseUser | null>;
  export function validateSession(): Promise<LegacySupabaseUser | null>;
  export function parseAuthRedirect(): LegacySupabaseUser | null;
  export function signOut(): void;
  export function onAuthChange(cb: (user: LegacySupabaseUser | null) => void): () => void;
  export function saveAssistantConversationToCloud(payload: unknown): Promise<boolean>;
  export function fetchAssistantConversationsFromCloud(): Promise<{
    version?: number;
    updatedAt?: number;
    conversations?: unknown[];
    deleted?: string[];
  } | null>;
  export interface RegisteredPasskey {
    id: string;
    name?: string;
    deviceName?: string;
    createdAt?: string | number;
    lastUsedAt?: string | number;
  }
  export function isPasskeySupported(): boolean;
  export function getRegisteredPasskeys(user?: LegacySupabaseUser | null): RegisteredPasskey[];
  export function registerPasskey(
    user?: LegacySupabaseUser | null,
    deviceName?: string | null,
  ): Promise<{ success?: boolean; error?: string; passkey?: RegisteredPasskey }>;
  export function removeRegisteredPasskey(
    user: LegacySupabaseUser | null,
    passkeyId: string,
    password?: string | null,
  ): Promise<{ success?: boolean; error?: string }>;
  export function authenticateWithPasskey(
    emailHint?: string | null,
  ): Promise<{ success?: boolean; user?: LegacySupabaseUser; error?: string }>;
}

declare module '*legacy-toolbox/js/views/mail-setup.js' {
  export function createMailSetupUI(opts?: {
    onboarding?: boolean;
    onComplete?: (() => void) | null;
    variant?: 'panel' | 'page';
  }): HTMLElement;
}

declare module '*legacy-toolbox/js/views/music-setup.js' {
  export function createMusicSetupUI(): HTMLElement;
}

declare module '*legacy-toolbox/js/lib/tool-settings-ui.js' {
  export function renderToolPreferences(container: HTMLElement, focusId?: string | null): void;
}

declare module '*legacy-toolbox/js/lib/upgrade-plans.js' {
  export function renderUpgradePage(
    container: HTMLElement,
    opts?: { onSignIn?: () => void },
  ): void;
  export function mountUpgradePlans(
    container: HTMLElement,
    opts?: { onSignIn?: () => void },
  ): void;
}

declare module '*legacy-toolbox/js/lib/updates.js' {
  export interface ToolboxUpdateEntry {
    id: string;
    version: string;
    date: string;
    title: string;
    summary: string;
    highlights: string[];
  }
  export const UPDATES: ToolboxUpdateEntry[];
  export function formatUpdateDate(isoDate: string): string;
}

declare module '*legacy-toolbox/js/lib/install-app.js' {
  export function openInstallGuide(opts?: { family?: string; flow?: string }): unknown;
  export function mountInstallBanner(wrap: HTMLElement): () => void;
}

declare module '*legacy-toolbox/js/lib/web-app.js' {
  export function installWebAppMode(): void;
  export function isWebApp(): boolean;
  export function canPromptInstall(): boolean;
  export function promptInstall(): Promise<string>;
}

declare module '*legacy-toolbox/js/lib/session-keeper.js' {
  export function installSessionKeeper(): void;
  export function ensureFreshSession(opts?: { force?: boolean }): Promise<unknown>;
  export function currentToken(): string;
}

declare module '*legacy-toolbox/js/lib/settings.js' {
  export const DEFAULT_SETTINGS: Record<string, unknown>;
  export function getSettings(): Record<string, unknown>;
  export function getSetting(key: string): unknown;
  export function updateSettings(partial: Record<string, unknown>): Record<string, unknown>;
  export function resetSettings(): Record<string, unknown>;
  export function onSettingsChange(
    fn: (current: Record<string, unknown>, previous: Record<string, unknown>) => void,
  ): () => void;
}

declare module '*legacy-toolbox/js/lib/filesystem.js' {
  export interface LegacyFsEntry {
    id?: string;
    path: string;
    name: string;
    parentPath?: string;
    isDirectory?: boolean;
    type?: string;
    size?: number;
    bytes?: number;
    mimeType?: string;
    createdAt?: number;
    updatedAt?: number;
    modifiedAt?: number;
    storage?: 'offline' | 'online';
    storageUrl?: string;
  }
  export interface LegacyToolboxFilesystem {
    init(): Promise<void>;
    onChange(fn: () => void): () => void;
    refresh(opts?: { storage?: 'offline' | 'online' }): Promise<unknown>;
    list(dirPath?: string, opts?: { storage?: 'offline' | 'online' }): Promise<LegacyFsEntry[]>;
    listAllMeta(opts?: { strict?: boolean }): Promise<LegacyFsEntry[]>;
    stat(
      filePath: string,
      opts?: { storage?: 'offline' | 'online' },
    ): Promise<LegacyFsEntry | null>;
    readFile(
      filePath: string,
      opts?: {
        encoding?: 'utf-8' | 'binary' | 'blob' | 'dataurl' | 'arraybuffer';
        storage?: 'offline' | 'online';
      },
    ): Promise<string | Uint8Array | ArrayBuffer | Blob>;
    writeFile(
      filePath: string,
      content: string | Uint8Array | ArrayBuffer | Blob,
      opts?: { mimeType?: string; storage?: 'offline' | 'online' },
    ): Promise<LegacyFsEntry>;
    mkdir(dirPath: string, opts?: { storage?: 'offline' | 'online' }): Promise<unknown>;
    rename(oldPath: string, newPath: string, opts?: { storage?: 'offline' | 'online' }): Promise<unknown>;
    delete(targetPath: string, opts?: { storage?: 'offline' | 'online' }): Promise<unknown>;
    compress?(paths: string[], archivePath: string, opts?: { storage?: 'offline' | 'online' }): Promise<unknown>;
    extract?(archivePath: string, targetDir: string, opts?: { storage?: 'offline' | 'online' }): Promise<unknown>;
  }
  export const fs: LegacyToolboxFilesystem;
  export function normalizePath(p?: string): string;
}

declare module '*legacy-toolbox/js/lib/archive-engine.js' {
  export function createZip(
    entries: Array<{ name: string; data: Uint8Array | string }>,
  ): Promise<Uint8Array>;
  export function extractZip(
    bytes: Uint8Array | ArrayBuffer,
  ): Promise<Array<{ name: string; data: Uint8Array; isDirectory?: boolean }>>;
}

declare module '*legacy-toolbox/js/lib/file-viewer.js' {
  export interface FileViewerRef {
    name: string;
    path?: string;
    storage?: 'offline' | 'online';
    blob?: Blob;
    text?: string;
    type?: string;
    size?: number;
    load?: () => Promise<Blob>;
  }
  export function openFileViewer(
    ref: FileViewerRef,
    opts?: {
      list?: FileViewerRef[] | null;
      index?: number;
      onClose?: (() => void) | null;
      tool?: string | null;
    },
  ): Promise<unknown>;
  export function closeFileViewer(): void;
  export function isViewerOpen(): boolean;
}

declare module '*legacy-toolbox/js/lib/file-surface.js' {
  export function installFileSurface(): void;
  export function registerFile(ref: Record<string, unknown>): string;
  export function markFile(el: HTMLElement, ref: Record<string, unknown>): HTMLElement;
}

declare module '*legacy-toolbox/js/lib/interop.js' {
  export function kindOf(name?: string, type?: string): string;
  export function toItem(x: unknown, opts?: { from?: string | null }): Promise<Record<string, unknown> | null>;
  export function giveToTool(
    instance: Record<string, unknown> | null,
    host: HTMLElement,
    item: Record<string, unknown>,
  ): Promise<boolean>;
  export function deliverToFileInput(
    host: HTMLElement,
    item: Record<string, unknown>,
  ): Promise<boolean>;
  export function targetsFor(
    kind: string,
    opts?: { exclude?: string | null },
  ): Array<{ id: string; name: string; accepts?: string[] }>;
}

declare module '*legacy-toolbox/js/lib/artifacts.js' {
  export function list(): Array<Record<string, unknown>>;
  export function get(id: string): Record<string, unknown> | null;
  export function takeHandoff(toolId: string): Record<string, unknown> | null;
  export function acknowledgeHandoff(incoming: unknown, error?: unknown): void;
  export function transferHandoff(toolId: string, item: Record<string, unknown>): unknown;
}

declare module '*legacy-toolbox/js/lib/tool-state.js' {
  export function keepToolWork(
    toolId: string,
    container: HTMLElement,
    instance?: Record<string, unknown> | null,
  ): { restored?: Promise<boolean>; detach?: () => Promise<void> | void; flush?: () => Promise<void> | void } | null;
  export function clearToolState(everyone?: boolean): Promise<void>;
}

declare module '*legacy-toolbox/js/lib/admin-access.js' {
  export function installAdminAccess(): Promise<unknown>;
  export function refreshAdminAccess(): Promise<unknown>;
}

declare module '*legacy-toolbox/js/lib/supporter.js' {
  export function initSupporterProfile(): void;
  export function refreshSupporterState(): Promise<void>;
  export function getSupporterState(): { supporter: boolean; profileStyle?: string; tier?: string };
}

declare module '*legacy-toolbox/js/lib/reminders.js' {
  export function startReminderClock(): void;
  export function upcomingReminders(now?: number): Array<Record<string, unknown>>;
  export function loadReminders(): Array<Record<string, unknown>>;
}

declare module '*legacy-toolbox/js/lib/automations.js' {
  export function startAutomationClock(): void;
}

declare module '*legacy-toolbox/js/lib/message-notifications.js' {
  export function initMessageNotifications(): void;
}

declare module '*legacy-toolbox/js/lib/personalization.js' {
  export function installPlaceholderLearning(): void;
  export function recordUsage(toolId: string): void;
}

declare module '*legacy-toolbox/js/lib/assistant-context.js' {
  export function setContextSource(source: (() => Record<string, unknown> | null) | null): void;
}

declare module '*legacy-toolbox/js/lib/notes-store.js' {
  export interface LegacyNote {
    id: string;
    title?: string;
    content?: string;
    folder?: string;
    trashed?: boolean;
    pinned?: boolean;
    updatedAt?: number;
    createdAt?: number;
  }
  export function readNotes(): LegacyNote[];
  export function writeNotes(notes: LegacyNote[]): void;
}

declare module '*legacy-toolbox/js/lib/calendar-store.js' {
  export interface LegacyCalendarEvent {
    id: string;
    title: string;
    date: string;
    startTime?: string;
    endTime?: string;
    isAllDay?: boolean;
    location?: string;
    description?: string;
  }
  export function loadEvents(): LegacyCalendarEvent[];
}

declare module '*legacy-toolbox/js/lib/quota-manager.js' {
  export const QuotaManager: {
    isUserUnlimited?: () => boolean;
    recordMessage?: () => void;
    getStatus?: () => {
      used?: number;
      limit?: number;
      remaining?: number;
      unlimited?: boolean;
      tier?: string;
    };
  };
}

declare module '*legacy-toolbox/js/lib/ai-provider.js' {
  export function getAssistantMemory(): Array<{ id?: string; text: string; at?: number }>;
  export function clearAssistantMemory(): void;
  export function compactForModel(value: unknown, depth?: number): unknown;
}

declare module '*legacy-toolbox/js/lib/assistant-tools.js' {
  export const ASSISTANT_TOOL_DECLARATIONS: Array<{
    name: string;
    description: string;
    parameters: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
  }>;
  export function executeAssistantTool(
    name: string,
    args: Record<string, unknown>,
    ctx?: Record<string, unknown>,
  ): Promise<Record<string, unknown>>;
}

declare module '*legacy-toolbox/js/lib/assistant/extra-tools.js' {
  export const EXTRA_TOOL_DECLARATIONS: Array<{
    name: string;
    description: string;
    parameters: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
  }>;
  export const EXTRA_TOOL_NAMES: Set<string>;
  export function executeExtraTool(
    name: string,
    args: Record<string, unknown>,
    ctx?: Record<string, unknown>,
  ): Promise<Record<string, unknown>>;
  export function runTool(
    args: Record<string, unknown>,
    opts?: { headlessOnly?: boolean },
  ): Promise<Record<string, unknown>>;
}

declare module '*legacy-toolbox/js/lib/assistant/knowledge-tools.js' {
  export const KNOWLEDGE_TOOL_DECLARATIONS: Array<{
    name: string;
    description: string;
    parameters: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
  }>;
  export const KNOWLEDGE_TOOL_NAMES: Set<string>;
  export function executeKnowledgeTool(
    name: string,
    args: Record<string, unknown>,
  ): Promise<Record<string, unknown>>;
}

declare module '*legacy-toolbox/js/lib/assistant/tool-packs.js' {
  export function packDeclarations(): Array<{
    name: string;
    description: string;
    parameters: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
  }>;
  export function isPackTool(name: string): boolean;
  export function executePackTool(
    name: string,
    args: Record<string, unknown>,
    ctx?: Record<string, unknown>,
  ): Promise<Record<string, unknown>>;
}

declare module '*legacy-toolbox/js/lib/assistant/tool-groups.js' {
  export const CORE_TOOLS: string[];
  export const TOOL_GROUPS: Record<
    string,
    { label: string; tools: string[]; match: RegExp; private?: string }
  >;
  export const LOAD_TOOLS_DECLARATION: {
    name: string;
    description: string;
    parameters: { type: 'object'; properties: Record<string, unknown>; required?: string[] };
  };
  export function selectGroups(opts?: {
    history?: Array<{ role: string; content?: unknown; toolResults?: Array<{ toolName?: string }> }>;
    hasFile?: boolean;
    fileType?: string;
  }): Set<string>;
  export function groupOfTool(name: string): string | null;
  export function groupAllowed(id: string): boolean;
  export function setGroupGate(fn: (toolId: string) => boolean): void;
}

declare module '*legacy-toolbox/js/lib/assistant/instant.js' {
  export function instantAnswer(
    text: string,
    opts?: { now?: Date },
  ): {
    kind: string;
    text: string;
    localTool?: Record<string, unknown>;
    example?: Record<string, unknown>;
  } | null;
}

declare module '*legacy-toolbox/js/lib/assistant/life-context.js' {
  export function gatherLifeContext(opts?: { now?: Date }): Promise<{
    topics: string[];
    fileCount: number;
    next: Array<{ title: string; date: string; startTime?: string; isAllDay?: boolean }>;
    reminderCount: number;
    place: string | null;
    memoryCount: number;
    now: Date;
  }>;
  export function contextBlock(ctx: Record<string, unknown>): string;
  export function shortIntro(ctx?: Record<string, unknown>): string;
}

declare module '*legacy-toolbox/js/lib/mind-store.js' {
  export function mindProfile(query?: string): string;
  export function readMind(): {
    revision: number;
    entities: Array<Record<string, unknown>>;
  };
}

declare module '*legacy-toolbox/js/lib/assistant/conversations.js' {
  export class ConversationStore {
    conversations: Array<Record<string, unknown>>;
    activeId: string | null;
    syncState: string;
    onChange(fn: (store: ConversationStore) => void): () => void;
    load(): Promise<ConversationStore>;
    pullCloud(): Promise<boolean>;
    pushCloud(): Promise<void>;
    put(conv: Record<string, unknown>, messages: Array<Record<string, unknown>>): void;
    remove(id: string): void;
    rename(id: string, title: string): void;
    setPinned(id: string, pinned: boolean): void;
    save(opts?: { sync?: boolean }): void;
  }
}

declare module '*legacy-toolbox/js/lib/assistant-result-renderer.js' {
  export function renderToolResult(
    result: Record<string, unknown>,
    container: HTMLElement,
  ): Promise<HTMLElement | null> | HTMLElement | null;
  export function cleanupToolResult(
    result: Record<string, unknown>,
    container: HTMLElement,
  ): Promise<void>;
  export function isPlainTextResult(result: Record<string, unknown>): boolean;
}

declare module '*legacy-toolbox/js/lib/assistant/renderers.js' {
  export {};
}

declare module '*legacy-toolbox/js/lib/assistant/personas.js' {
  export function personaInstruction(persona: string): string;
}

declare module '*legacy-toolbox/js/lib/actions/workspace.js' {
  export const actions: {
    execute(
      name: string,
      input: Record<string, unknown>,
      ctx?: Record<string, unknown>,
    ): Promise<unknown>;
  };
}

declare module '*legacy-toolbox/js/lib/assistant/markdown.js' {
  export function renderMarkdown(md: string): string;
}
