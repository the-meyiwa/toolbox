/**
 * Loom Package Identity & Naming Rules.
 *
 * Guarantees:
 * - Strictly lowercase ASCII (blocks Unicode homoglyph/lookalike attacks and case-sensitive collisions).
 * - Supports both unscoped (`money-lib`) and scoped (`@madselkie/collections`) names.
 * - Blocks reserved system/platform namespaces so third-party publishers cannot impersonate core modules.
 */

export const RESERVED_NAMESPACES = new Set([
  'std',
  'toolbox',
  'loom',
  'core',
  'system',
  'admin',
  'official',
  'root',
  'internal',
  'pkg',
]);

export const RESERVED_PACKAGE_NAMES = new Set([
  'std',
  'toolbox',
  'loom',
  'core',
  'system',
  'runtime',
  'kernel',
  'prelude',
]);

const HANDLE_RE = /^[a-z][a-z0-9-]{1,30}[a-z0-9]$/;
const UNSCOPED_NAME_RE = /^[a-z][a-z0-9-]{0,62}[a-z0-9]$|^[a-z][a-z0-9]$/;
const SCOPED_NAME_RE = /^@([a-z][a-z0-9-]{1,30}[a-z0-9])\/([a-z][a-z0-9-]{0,62}[a-z0-9]|[a-z][a-z0-9])$/;

export interface ParsedPackageIdentity {
  /** Normalized canonical package identifier, e.g. `@madselkie/collections` or `money-lib` */
  canonical: string;
  /** Optional publisher scope without `@`, e.g. `madselkie` */
  scope: string | null;
  /** Package base name without scope, e.g. `collections` */
  name: string;
}

export interface IdentityValidationResult {
  ok: boolean;
  identity?: ParsedPackageIdentity;
  error?: string;
}

function hasNonAsciiOrControl(raw: string): boolean {
  for (let i = 0; i < raw.length; i++) {
    const code = raw.charCodeAt(i);
    if (code < 0x20 || code > 0x7e) return true;
  }
  return false;
}

/**
 * Validates a publisher handle (used as `@<handle>` scope and publisher profile slug).
 */
export function validatePublisherHandle(raw: string): { ok: true; handle: string } | { ok: false; error: string } {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { ok: false, error: 'Publisher handle is required.' };
  }
  if (hasNonAsciiOrControl(raw)) {
    return { ok: false, error: 'Publisher handle must contain only printable ASCII characters.' };
  }
  const trimmed = raw.trim();
  if (trimmed !== trimmed.toLowerCase()) {
    return { ok: false, error: `Publisher handle "${trimmed}" must be lowercase.` };
  }
  if (trimmed.includes('--')) {
    return { ok: false, error: 'Publisher handle cannot contain consecutive hyphens.' };
  }
  if (!HANDLE_RE.test(trimmed)) {
    return {
      ok: false,
      error:
        'Publisher handle must be 3-32 lowercase ASCII characters (a-z, 0-9, hyphen) starting with a letter and ending with a letter or digit.',
    };
  }
  if (RESERVED_NAMESPACES.has(trimmed)) {
    return { ok: false, error: `Publisher handle "${trimmed}" is a reserved namespace.` };
  }
  return { ok: true, handle: trimmed };
}

/**
 * Validates and parses a Loom package name (unscoped or `@scope/name`).
 */
export function validatePackageName(
  raw: string,
  opts: { allowReserved?: boolean } = {},
): IdentityValidationResult {
  if (typeof raw !== 'string' || !raw.trim()) {
    return { ok: false, error: 'Package name is required.' };
  }
  if (hasNonAsciiOrControl(raw)) {
    return {
      ok: false,
      error: `Package name "${raw}" contains non-ASCII or control characters (disallowed to prevent lookalike attacks).`,
    };
  }
  const trimmed = raw.trim();
  if (trimmed !== trimmed.toLowerCase()) {
    return {
      ok: false,
      error: `Package name "${trimmed}" must be strictly lowercase to prevent case-sensitive collisions.`,
    };
  }
  if (trimmed.includes('..') || trimmed.includes('\\') || trimmed.includes('--')) {
    return {
      ok: false,
      error: `Package name "${trimmed}" contains disallowed character sequences.`,
    };
  }

  if (trimmed.startsWith('@')) {
    const match = trimmed.match(SCOPED_NAME_RE);
    if (!match) {
      return {
        ok: false,
        error: `Invalid scoped package name "${trimmed}". Expected "@scope/name" using lowercase ASCII letters, digits, and single hyphens.`,
      };
    }
    const scope = match[1]!;
    const name = match[2]!;
    if (!opts.allowReserved && RESERVED_NAMESPACES.has(scope)) {
      return {
        ok: false,
        error: `Scope "@${scope}" is reserved and cannot be used by third-party packages.`,
      };
    }
    return {
      ok: true,
      identity: {
        canonical: `@${scope}/${name}`,
        scope,
        name,
      },
    };
  }

  if (!UNSCOPED_NAME_RE.test(trimmed)) {
    return {
      ok: false,
      error: `Invalid package name "${trimmed}". Use 2-64 lowercase ASCII characters (a-z, 0-9, hyphen) or a scoped "@publisher/name".`,
    };
  }
  if (!opts.allowReserved && RESERVED_PACKAGE_NAMES.has(trimmed)) {
    return {
      ok: false,
      error: `Package name "${trimmed}" is reserved.`,
    };
  }
  return {
    ok: true,
    identity: {
      canonical: trimmed,
      scope: null,
      name: trimmed,
    },
  };
}

/**
 * Normalizes a package name for safe URL path encoding (encodes `@scope/name` as `@scope%2Fname`).
 */
export function encodePackageNameForUrl(canonicalName: string): string {
  return encodeURIComponent(canonicalName);
}

/**
 * Checks whether a publisher handle is authorized to publish under a given package identity.
 * Scoped packages (`@scope/pkg`) require the publisher handle to match `scope` (or hold membership).
 */
export function isPublisherAuthorizedForScope(
  identity: ParsedPackageIdentity,
  publisherHandle: string,
): boolean {
  if (!identity.scope) return true;
  return identity.scope === publisherHandle;
}
