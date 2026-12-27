import type { IconName } from '@design/icons';
import type { SignedPrivateAuthLease } from './app-signing';

export type AppClass = 'system' | 'store' | 'developer' | 'private' | 'community';
export type AppEcosystemCategory = 'system' | 'store' | 'developer' | 'private';
export type AppInstallSource =
  | 'system-builtin'
  | 'store-builtin'
  | 'store-remote'
  | 'developer-studio'
  | 'package-file'
  | 'private-distribution'
  | 'snapshot';
export type AppTrustLevel =
  | 'platform'
  | 'verified-publisher'
  | 'signed-publisher'
  | 'local-developer'
  | 'self-declared';
export type AppSigningScope = 'toolbox-app';

export interface AppProvenance {
  category: AppEcosystemCategory;
  installSource: AppInstallSource;
  trustLevel: AppTrustLevel;
  publisherId: string;
  ownerAccountId?: string;
  packageHash?: string;
  signatureKeyId?: string;
  signingScope?: AppSigningScope;
  installedVersion: string;
  /** Server-signed tamper-evident 24h offline authorization lease (for private-distribution apps). */
  privateAuthLease?: SignedPrivateAuthLease;
}

export type AppRuntimeMode = 'native' | 'sandbox-iframe';
export type AppCategory =
  | 'system'
  | 'files'
  | 'development'
  | 'productivity'
  | 'utilities'
  | 'media'
  | 'communication'
  | 'assistant'
  | 'experiments';

export type AppPermission =
  | 'storage'
  | 'notifications'
  | 'clipboard:read'
  | 'clipboard:write'
  | 'fs:read'
  | 'fs:write'
  | 'network'
  | 'intents:send'
  | 'intents:receive'
  | 'window:manage'
  | 'system:processes'
  | 'system:apps'
  | 'system:settings';

export const SYSTEM_ONLY_PERMISSIONS = new Set<AppPermission>([
  'system:processes',
  'system:apps',
  'system:settings',
]);

export const ALL_PERMISSIONS = new Set<AppPermission>([
  'storage',
  'notifications',
  'clipboard:read',
  'clipboard:write',
  'fs:read',
  'fs:write',
  'network',
  'intents:send',
  'intents:receive',
  'window:manage',
  'system:processes',
  'system:apps',
  'system:settings',
]);

export type AppIcon =
  | { kind: 'builtin'; name: IconName }
  | { kind: 'svg'; svg: string };

export interface AppSourceBundle {
  html: string;
  css: string;
  js: string;
  workerJs?: string;
  files?: Record<string, string>;
}

export interface FileAssociation {
  extensions: string[];
  mimeTypes?: string[];
  role: 'viewer' | 'editor';
}

export interface IntentHandleSpec {
  action: string;
  description: string;
  inputMimeTypes?: string[];
}

export interface AppCapabilitySpec {
  id: string;
  name: string;
  description: string;
  inputTypes?: string[];
  outputTypes?: string[];
  requiredPermissions?: AppPermission[];
}

export interface AppCommandSpec {
  id: string;
  label: string;
  description?: string;
  intentAction?: string;
  shortcut?: string;
}

export interface AppManifest {
  schemaVersion: 1;
  id: string;
  name: string;
  shortName: string;
  version: string;
  description: string;
  class: AppClass;
  category: AppCategory;
  developer: {
    id: string;
    name: string;
    website?: string;
    verified?: boolean;
  };
  icon: AppIcon;
  runtime: {
    mode: AppRuntimeMode;
    entry: string;
    workerEntry?: string;
    minSdkVersion: string;
  };
  window: {
    defaultWidth: number;
    defaultHeight: number;
    minWidth: number;
    minHeight: number;
    resizable: boolean;
    maximizable: boolean;
    singleton: boolean;
  };
  permissions: AppPermission[];
  aliases?: string[];
  capabilities?: AppCapabilitySpec[];
  commands?: AppCommandSpec[];
  networkAllowlist?: string[];
  dependencies?: Record<string, string>;
  fileAssociations?: FileAssociation[];
  intents?: {
    handles?: IntentHandleSpec[];
  };
  lifecycle?: {
    supportsSuspend?: boolean;
    backgroundKeepAlive?: boolean;
  };
  distribution?: {
    packageHash?: string;
    changelog?: string;
    screenshots?: string[];
    pricing?: { model: 'free' | 'paid' | 'subscription'; sku?: string };
  };
}

export interface AppVersionSnapshot {
  snapshotId?: string;
  version: string;
  updatedAt: number;
  manifest: AppManifest;
  source?: AppSourceBundle;
}

export interface InstalledAppRecord {
  manifest: AppManifest;
  source?: AppSourceBundle;
  installedAt: number;
  updatedAt: number;
  enabled: boolean;
  versionHistory: AppVersionSnapshot[];
  provenance?: AppProvenance;
}

export const PLATFORM_SDK_VERSION = '1.0.0';
export const MAX_SOURCE_BYTES = 1024 * 1024; // 1 MiB per sandbox source package
const APP_ID_RE = /^[a-z0-9][a-z0-9._-]{2,63}$/;
const SEMVER_RE = /^(\d+)\.(\d+)\.(\d+)(?:-([0-9A-Za-z.-]+))?(?:\+[0-9A-Za-z.-]+)?$/;
const EMOJI_RE = /\p{Extended_Pictographic}/u;

export function compareSemver(a: string, b: string): number {
  const ma = SEMVER_RE.exec(a.trim());
  const mb = SEMVER_RE.exec(b.trim());
  if (!ma || !mb) {
    throw new ManifestValidationError(`Cannot compare invalid SemVer values "${a}" and "${b}".`);
  }
  for (let i = 1; i <= 3; i++) {
    const diff = Number(ma[i]) - Number(mb[i]);
    if (diff !== 0) return diff > 0 ? 1 : -1;
  }
  const preA = ma[4];
  const preB = mb[4];
  if (!preA && !preB) return 0;
  if (!preA) return 1; // release > prerelease
  if (!preB) return -1;
  const partsA = preA.split('.');
  const partsB = preB.split('.');
  const len = Math.max(partsA.length, partsB.length);
  for (let i = 0; i < len; i++) {
    const pa = partsA[i];
    const pb = partsB[i];
    if (pa === undefined) return -1;
    if (pb === undefined) return 1;
    const numA = /^\d+$/.test(pa);
    const numB = /^\d+$/.test(pb);
    if (numA && numB) {
      const diff = Number(pa) - Number(pb);
      if (diff !== 0) return diff > 0 ? 1 : -1;
    } else if (numA !== numB) {
      return numA ? -1 : 1;
    } else if (pa !== pb) {
      return pa < pb ? -1 : 1;
    }
  }
  return 0;
}

export function isSdkCompatible(
  minSdkVersion: string,
  currentSdkVersion: string = PLATFORM_SDK_VERSION,
): boolean {
  if (!SEMVER_RE.test(minSdkVersion.trim()) || !SEMVER_RE.test(currentSdkVersion.trim())) {
    return false;
  }
  return compareSemver(currentSdkVersion, minSdkVersion) >= 0;
}

export function isRestrictedNetworkHost(rawHostname: string): boolean {
  const host = rawHostname.trim().toLowerCase().replace(/^\[|\]$/g, '');
  if (!host) return true;
  if (
    host === 'localhost' ||
    host.endsWith('.localhost') ||
    host.endsWith('.local') ||
    host.endsWith('.internal')
  ) {
    return true;
  }
  // IPv4 literal check
  const ipv4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (ipv4) {
    const [a, b] = [Number(ipv4[1]), Number(ipv4[2])];
    if (a === 0 || a === 10 || a === 127) return true;
    if (a === 169 && b === 254) return true; // link-local / metadata
    if (a === 172 && b >= 16 && b <= 31) return true; // RFC1918
    if (a === 192 && b === 168) return true; // RFC1918
    if (a === 100 && b >= 64 && b <= 127) return true; // CGNAT
    return false;
  }
  // IPv6 loopback, unspecified, link-local, unique-local, IPv4-mapped
  if (host.includes(':')) {
    if (
      host === '::1' ||
      host === '::' ||
      host === '0:0:0:0:0:0:0:1' ||
      host === '0:0:0:0:0:0:0:0' ||
      host.startsWith('fe80:') ||
      host.startsWith('fc') ||
      host.startsWith('fd') ||
      host.startsWith('::ffff:')
    ) {
      return true;
    }
  }
  return false;
}

const CATEGORIES = new Set<AppCategory>([
  'system',
  'files',
  'development',
  'productivity',
  'utilities',
  'media',
  'communication',
  'assistant',
  'experiments',
]);

export class ManifestValidationError extends Error {
  constructor(message: string) {
    super(message);
    this.name = 'ManifestValidationError';
  }
}

export function sanitizeAppSvg(rawSvg: string): string {
  if (typeof rawSvg !== 'string') {
    throw new ManifestValidationError('SVG icon must be a string.');
  }
  const trimmed = rawSvg.trim();
  if (!trimmed.startsWith('<svg') || !trimmed.endsWith('</svg>')) {
    throw new ManifestValidationError('App SVG icon must be a single <svg>...</svg> element.');
  }
  if (EMOJI_RE.test(trimmed)) {
    throw new ManifestValidationError('App icons cannot contain emojis.');
  }
  const stripped = trimmed
    .replace(/<script\b[\s\S]*?<\/script\s*>/gi, '')
    .replace(/<iframe\b[\s\S]*?<\/iframe\s*>/gi, '')
    .replace(/<object\b[\s\S]*?<\/object\s*>/gi, '')
    .replace(/<embed\b[^>]*\/?>/gi, '')
    .replace(/<foreignObject\b[\s\S]*?<\/foreignObject\s*>/gi, '')
    .replace(/\s+on[a-z]+\s*=\s*(?:"[^"]*"|'[^']*'|[^\s>]+)/gi, '')
    .replace(/(?:href|xlink:href|src)\s*=\s*(?:"(?:javascript:|vbscript:|data:text\/html)[^"]*"|'(?:javascript:|vbscript:|data:text\/html)[^']*')/gi, '');

  if (!stripped.startsWith('<svg') || !stripped.endsWith('</svg>')) {
    throw new ManifestValidationError('Invalid SVG markup after sanitization.');
  }
  return stripped;
}

export function normalizeHttpsOrigin(origin: string): string {
  let url: URL;
  try {
    url = new URL(origin);
  } catch {
    throw new ManifestValidationError(`Invalid networkAllowlist origin: "${origin}"`);
  }
  if (url.protocol !== 'https:' || url.origin !== origin.replace(/\/$/, '')) {
    throw new ManifestValidationError(
      `networkAllowlist entries must be exact HTTPS origins (got "${origin}").`,
    );
  }
  if (isRestrictedNetworkHost(url.hostname)) {
    throw new ManifestValidationError(
      `networkAllowlist cannot target loopback, private, or link-local hosts (got "${origin}").`,
    );
  }
  return url.origin;
}

export function validateAppManifest(
  raw: unknown,
  opts: { allowSystem?: boolean; allowVerified?: boolean; skipSdkCompatibilityCheck?: boolean } = {},
): AppManifest {
  if (!raw || typeof raw !== 'object') {
    throw new ManifestValidationError('Manifest must be an object.');
  }
  const obj = raw as Record<string, unknown>;
  const allowSystem = Boolean(opts.allowSystem);
  const allowVerified = Boolean(opts.allowVerified || opts.allowSystem);

  if (obj.schemaVersion !== undefined && obj.schemaVersion !== 1) {
    throw new ManifestValidationError(`Unsupported manifest schemaVersion: ${String(obj.schemaVersion)}`);
  }

  const id = typeof obj.id === 'string' ? obj.id.trim() : '';
  if (!APP_ID_RE.test(id)) {
    throw new ManifestValidationError(
      `Invalid app id "${id}": use 3-64 lowercase alphanumeric, dot, dash, or underscore characters.`,
    );
  }
  if (id.startsWith('com.toolbox.') && !allowSystem) {
    throw new ManifestValidationError(
      `App id prefix "com.toolbox." is reserved for built-in System applications ("${id}").`,
    );
  }

  const name = typeof obj.name === 'string' ? obj.name.trim() : '';
  if (name.length < 2 || name.length > 48 || EMOJI_RE.test(name)) {
    throw new ManifestValidationError('App name must be 2-48 characters and contain no emojis.');
  }

  const shortName =
    typeof obj.shortName === 'string' && obj.shortName.trim()
      ? obj.shortName.trim().slice(0, 24)
      : name.slice(0, 24);
  if (EMOJI_RE.test(shortName)) {
    throw new ManifestValidationError('App shortName cannot contain emojis.');
  }

  const version = typeof obj.version === 'string' ? obj.version.trim() : '';
  if (!SEMVER_RE.test(version)) {
    throw new ManifestValidationError(`Invalid SemVer version "${version}".`);
  }

  const description = typeof obj.description === 'string' ? obj.description.trim() : '';
  if (description.length < 4 || description.length > 240 || EMOJI_RE.test(description)) {
    throw new ManifestValidationError(
      'App description must be 4-240 characters and contain no emojis.',
    );
  }

  const appClass = (typeof obj.class === 'string' ? obj.class : 'private') as AppClass;
  if (!['system', 'store', 'developer', 'private', 'community'].includes(appClass)) {
    throw new ManifestValidationError(`Invalid application class "${String(obj.class)}".`);
  }
  if (appClass === 'system' && !allowSystem) {
    throw new ManifestValidationError(
      'Non-system packages cannot declare class "system".',
    );
  }

  const category = (typeof obj.category === 'string' ? obj.category : 'utilities') as AppCategory;
  if (!CATEGORIES.has(category)) {
    throw new ManifestValidationError(`Unsupported app category "${category}".`);
  }

  const devObj = (obj.developer && typeof obj.developer === 'object' ? obj.developer : {}) as Record<
    string,
    unknown
  >;
  const devId = typeof devObj.id === 'string' && devObj.id.trim() ? devObj.id.trim() : 'local';
  const devName =
    typeof devObj.name === 'string' && devObj.name.trim() ? devObj.name.trim() : 'Local Developer';
  if (EMOJI_RE.test(devName)) {
    throw new ManifestValidationError('Developer name cannot contain emojis.');
  }

  const rawIcon = obj.icon as Record<string, unknown> | undefined;
  let icon: AppIcon;
  if (rawIcon && rawIcon.kind === 'builtin' && typeof rawIcon.name === 'string') {
    icon = { kind: 'builtin', name: rawIcon.name as IconName };
  } else if (rawIcon && rawIcon.kind === 'svg' && typeof rawIcon.svg === 'string') {
    icon = { kind: 'svg', svg: sanitizeAppSvg(rawIcon.svg) };
  } else {
    icon = {
      kind: 'svg',
      svg: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><rect x="4" y="4" width="16" height="16" rx="2"/><path d="M9 9h6v6H9z"/></svg>',
    };
  }

  const rtObj = (obj.runtime && typeof obj.runtime === 'object' ? obj.runtime : {}) as Record<
    string,
    unknown
  >;
  const mode = (typeof rtObj.mode === 'string' ? rtObj.mode : 'sandbox-iframe') as AppRuntimeMode;
  if (mode !== 'native' && mode !== 'sandbox-iframe') {
    throw new ManifestValidationError(`Invalid runtime mode "${String(mode)}".`);
  }
  if (mode === 'native' && (!allowSystem || appClass !== 'system')) {
    throw new ManifestValidationError(
      'Third-party and Private applications must execute in "sandbox-iframe" mode.',
    );
  }
  const entry = typeof rtObj.entry === 'string' && rtObj.entry.trim() ? rtObj.entry.trim() : 'index.html';
  let minSdkVersion = PLATFORM_SDK_VERSION;
  if (rtObj.minSdkVersion !== undefined) {
    if (typeof rtObj.minSdkVersion !== 'string' || !SEMVER_RE.test(rtObj.minSdkVersion.trim())) {
      throw new ManifestValidationError(
        `Invalid runtime.minSdkVersion "${String(rtObj.minSdkVersion)}".`,
      );
    }
    minSdkVersion = rtObj.minSdkVersion.trim();
    if (!opts.skipSdkCompatibilityCheck && !isSdkCompatible(minSdkVersion)) {
      throw new ManifestValidationError(
        `Application requires SDK v${minSdkVersion}, which is incompatible with Toolbox runtime SDK v${PLATFORM_SDK_VERSION}.`,
      );
    }
  }

  const winObj = (obj.window && typeof obj.window === 'object' ? obj.window : {}) as Record<
    string,
    unknown
  >;
  const minWidth = typeof winObj.minWidth === 'number' ? Math.max(240, winObj.minWidth) : 320;
  const minHeight = typeof winObj.minHeight === 'number' ? Math.max(180, winObj.minHeight) : 220;
  const defaultWidth =
    typeof winObj.defaultWidth === 'number'
      ? Math.max(minWidth, Math.min(1600, winObj.defaultWidth))
      : Math.max(minWidth, 680);
  const defaultHeight =
    typeof winObj.defaultHeight === 'number'
      ? Math.max(minHeight, Math.min(1200, winObj.defaultHeight))
      : Math.max(minHeight, 480);

  const rawPerms = Array.isArray(obj.permissions) ? obj.permissions : [];
  const permissions: AppPermission[] = [];
  for (const item of rawPerms) {
    if (typeof item !== 'string' || !ALL_PERMISSIONS.has(item as AppPermission)) {
      throw new ManifestValidationError(`Unknown permission "${String(item)}".`);
    }
    const perm = item as AppPermission;
    if (SYSTEM_ONLY_PERMISSIONS.has(perm) && (!allowSystem || appClass !== 'system')) {
      throw new ManifestValidationError(
        `Permission "${perm}" is restricted to built-in System applications.`,
      );
    }
    if (!permissions.includes(perm)) permissions.push(perm);
  }

  let networkAllowlist: string[] | undefined;
  if (permissions.includes('network')) {
    const rawList = Array.isArray(obj.networkAllowlist) ? obj.networkAllowlist : [];
    if (rawList.length === 0) {
      throw new ManifestValidationError(
        'Applications declaring "network" permission must provide a non-empty networkAllowlist of HTTPS origins.',
      );
    }
    networkAllowlist = rawList.map((origin) => {
      if (typeof origin !== 'string') {
        throw new ManifestValidationError('networkAllowlist entries must be HTTPS origin strings.');
      }
      return normalizeHttpsOrigin(origin);
    });
  }

  const fileAssociations = Array.isArray(obj.fileAssociations)
    ? obj.fileAssociations
        .filter((fa): fa is Record<string, unknown> => Boolean(fa && typeof fa === 'object'))
        .map((fa) => ({
          extensions: Array.isArray(fa.extensions)
            ? fa.extensions
                .filter((e): e is string => typeof e === 'string' && e.startsWith('.'))
                .map((e) => e.toLowerCase())
            : [],
          mimeTypes: Array.isArray(fa.mimeTypes)
            ? fa.mimeTypes.filter((m): m is string => typeof m === 'string')
            : undefined,
          role: (fa.role === 'editor' ? 'editor' : 'viewer') as 'viewer' | 'editor',
        }))
        .filter((fa) => fa.extensions.length > 0)
    : undefined;

  const intentsRaw =
    obj.intents && typeof obj.intents === 'object'
      ? (obj.intents as Record<string, unknown>)
      : undefined;
  const handles = Array.isArray(intentsRaw?.handles)
    ? intentsRaw.handles
        .filter((h): h is Record<string, unknown> => Boolean(h && typeof h === 'object'))
        .filter((h) => typeof h.action === 'string' && h.action.trim().length > 0)
        .map((h) => ({
          action: String(h.action).trim(),
          description: typeof h.description === 'string' ? h.description : '',
          inputMimeTypes: Array.isArray(h.inputMimeTypes)
            ? h.inputMimeTypes.filter((m): m is string => typeof m === 'string')
            : undefined,
        }))
    : undefined;

  const aliases = Array.isArray(obj.aliases)
    ? obj.aliases
        .filter((a): a is string => typeof a === 'string' && a.trim().length > 0 && !EMOJI_RE.test(a))
        .map((a) => a.trim().slice(0, 40))
        .slice(0, 12)
    : undefined;

  const capabilities = Array.isArray(obj.capabilities)
    ? obj.capabilities
        .filter((c): c is Record<string, unknown> => Boolean(c && typeof c === 'object'))
        .filter(
          (c) =>
            typeof c.id === 'string' &&
            c.id.trim().length > 0 &&
            typeof c.name === 'string' &&
            c.name.trim().length > 0,
        )
        .map((c) => ({
          id: String(c.id).trim().slice(0, 64),
          name: String(c.name).trim().slice(0, 64),
          description: typeof c.description === 'string' ? c.description.trim().slice(0, 180) : '',
          inputTypes: Array.isArray(c.inputTypes)
            ? c.inputTypes.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
            : undefined,
          outputTypes: Array.isArray(c.outputTypes)
            ? c.outputTypes.filter((t): t is string => typeof t === 'string' && t.trim().length > 0)
            : undefined,
          requiredPermissions: Array.isArray(c.requiredPermissions)
            ? c.requiredPermissions.filter(
                (p): p is AppPermission =>
                  typeof p === 'string' && ALL_PERMISSIONS.has(p as AppPermission),
              )
            : undefined,
        }))
        .slice(0, 16)
    : undefined;

  const commands = Array.isArray(obj.commands)
    ? obj.commands
        .filter((cmd): cmd is Record<string, unknown> => Boolean(cmd && typeof cmd === 'object'))
        .filter(
          (cmd) =>
            typeof cmd.id === 'string' &&
            cmd.id.trim().length > 0 &&
            typeof cmd.label === 'string' &&
            cmd.label.trim().length > 0 &&
            !EMOJI_RE.test(cmd.label),
        )
        .map((cmd) => ({
          id: String(cmd.id).trim().slice(0, 64),
          label: String(cmd.label).trim().slice(0, 64),
          description: typeof cmd.description === 'string' ? cmd.description.trim().slice(0, 160) : undefined,
          intentAction: typeof cmd.intentAction === 'string' ? cmd.intentAction.trim().slice(0, 64) : undefined,
          shortcut: typeof cmd.shortcut === 'string' ? cmd.shortcut.trim().slice(0, 24) : undefined,
        }))
        .slice(0, 16)
    : undefined;

  let dependencies: Record<string, string> | undefined;
  if (obj.dependencies !== undefined) {
    if (!obj.dependencies || typeof obj.dependencies !== 'object' || Array.isArray(obj.dependencies)) {
      throw new ManifestValidationError('Manifest dependencies must be an object mapping app IDs to version constraints.');
    }
    const cleanDeps: Record<string, string> = {};
    for (const [depId, constraint] of Object.entries(obj.dependencies as Record<string, unknown>)) {
      if (!APP_ID_RE.test(depId)) {
        throw new ManifestValidationError(`Invalid dependency app id "${depId}".`);
      }
      if (typeof constraint !== 'string' || !constraint.trim()) {
        throw new ManifestValidationError(`Invalid dependency version constraint for "${depId}".`);
      }
      cleanDeps[depId] = constraint.trim();
    }
    if (Object.keys(cleanDeps).length > 0) {
      dependencies = cleanDeps;
    }
  }

  return {
    schemaVersion: 1,
    id,
    name,
    shortName,
    version,
    description,
    class: appClass,
    category,
    developer: {
      id: devId,
      name: devName,
      website: typeof devObj.website === 'string' ? devObj.website : undefined,
      verified:
        allowVerified && typeof devObj.verified === 'boolean'
          ? devObj.verified
          : allowSystem && appClass === 'system',
    },
    icon,
    runtime: {
      mode,
      entry,
      workerEntry: typeof rtObj.workerEntry === 'string' ? rtObj.workerEntry : undefined,
      minSdkVersion,
    },
    window: {
      defaultWidth,
      defaultHeight,
      minWidth,
      minHeight,
      resizable: winObj.resizable !== false,
      maximizable: winObj.maximizable !== false,
      singleton: Boolean(winObj.singleton),
    },
    permissions,
    ...(aliases && aliases.length > 0 ? { aliases } : {}),
    ...(capabilities && capabilities.length > 0 ? { capabilities } : {}),
    ...(commands && commands.length > 0 ? { commands } : {}),
    networkAllowlist,
    dependencies,
    fileAssociations,
    intents: handles ? { handles } : undefined,
    lifecycle:
      obj.lifecycle && typeof obj.lifecycle === 'object'
        ? {
            supportsSuspend: Boolean((obj.lifecycle as Record<string, unknown>).supportsSuspend),
            backgroundKeepAlive: Boolean(
              (obj.lifecycle as Record<string, unknown>).backgroundKeepAlive,
            ),
          }
        : undefined,
    distribution:
      obj.distribution && typeof obj.distribution === 'object'
        ? (obj.distribution as AppManifest['distribution'])
        : undefined,
  };
}

export function validateAppSource(raw: unknown): AppSourceBundle {
  if (!raw || typeof raw !== 'object') {
    throw new ManifestValidationError('Application source bundle must be an object.');
  }
  const obj = raw as Record<string, unknown>;
  const html = typeof obj.html === 'string' ? obj.html : '';
  const css = typeof obj.css === 'string' ? obj.css : '';
  const js = typeof obj.js === 'string' ? obj.js : '';
  const workerJs = typeof obj.workerJs === 'string' ? obj.workerJs : undefined;

  let files: Record<string, string> | undefined;
  let extraBytes = 0;
  if (obj.files && typeof obj.files === 'object' && !Array.isArray(obj.files)) {
    const cleanFiles: Record<string, string> = {};
    const entries = Object.entries(obj.files as Record<string, unknown>);
    if (entries.length > 64) {
      throw new ManifestValidationError('Application bundle cannot contain more than 64 extra files.');
    }
    for (const [rawName, val] of entries) {
      const cleanName = rawName.replace(/^\/+/, '').replace(/\\/g, '/').trim();
      if (!cleanName || cleanName.includes('..') || cleanName.length > 120) {
        throw new ManifestValidationError(`Invalid bundle file path "${rawName}".`);
      }
      if (typeof val !== 'string') continue;
      cleanFiles[cleanName] = val;
      extraBytes += new TextEncoder().encode(val).byteLength;
    }
    if (Object.keys(cleanFiles).length > 0) {
      files = cleanFiles;
    }
  }

  const totalBytes =
    new TextEncoder().encode(`${html}${css}${js}${workerJs || ''}`).byteLength + extraBytes;
  if (totalBytes > MAX_SOURCE_BYTES) {
    throw new ManifestValidationError(
      `Application bundle exceeds ${MAX_SOURCE_BYTES} byte limit (${totalBytes} bytes).`,
    );
  }
  return { html, css, js, workerJs, ...(files ? { files } : {}) };
}
