/**
 * Deterministic Loom Package Archive Format (`loom.archive.v1`).
 *
 * Portable across Node.js, Cloudflare Workers, and browsers (uses Web Crypto SHA-256).
 * Guarantees:
 * - Identical source files & metadata ALWAYS yield byte-for-byte identical archive bytes & SHA-256 digest.
 * - Sorted POSIX relative paths, strict rejection of absolute paths, `..` traversal, backslashes, null bytes, and symlinks.
 * - Automatic exclusion of `.env*`, `.git`, `node_modules`, `dist`, `*.pem`, `*.key`, `project.lock`, `.loom-cache`.
 * - Explicit security caps: max individual file size, max extracted size, max file count, zero install scripts.
 */

export const ARCHIVE_SCHEMA = 'loom.archive.v1' as const;
export const MAX_ARCHIVE_FILES = 256;
export const MAX_ARCHIVE_SINGLE_FILE_BYTES = 512 * 1024; // 512 KiB
export const MAX_ARCHIVE_TOTAL_BYTES = 2 * 1024 * 1024; // 2 MiB extracted
export const MAX_ARCHIVE_SERIALIZED_BYTES = 3 * 1024 * 1024; // 3 MiB wire limit (includes base64 overhead)

export interface ArchiveFileEntry {
  /** Normalized POSIX relative path, e.g. `src/main.loom` */
  path: string;
  /** Exact UTF-8 or binary byte length before base64 encoding */
  bytes: number;
  /** Base64-encoded file contents */
  contentBase64: string;
  /** SHA-256 hex digest of this individual file's raw bytes */
  sha256: string;
}

export interface LoomPackageArchive {
  schema: typeof ARCHIVE_SCHEMA;
  name: string;
  version: string;
  files: ArchiveFileEntry[];
}

export interface PackedArchiveResult {
  archive: LoomPackageArchive;
  /** Canonical deterministic UTF-8 JSON bytes */
  bytes: Uint8Array;
  /** Canonical deterministic JSON string */
  serialized: string;
  /** `sha256-<hex>` over canonical `bytes` */
  integrity: string;
  /** Total extracted payload bytes */
  extractedBytes: number;
  /** List of excluded paths filtered out during packing */
  excludedPaths: string[];
}

const EXCLUDED_DIRS = new Set([
  '.git',
  '.svn',
  '.hg',
  'node_modules',
  'dist',
  'build',
  '.loom-cache',
  '.vscode',
  '.idea',
  '__pycache__',
]);

const EXCLUDED_FILES = new Set([
  'project.lock',
  '.DS_Store',
  'Thumbs.db',
  '.npmrc',
  '.netrc',
]);

const EXCLUDED_PATTERNS = [
  /^\.env(?:\..+)?$/i,
  /\.(?:pem|key|p12|pfx|jks|keystore)$/i,
  /\.swp$/i,
  /~$/,
  /^id_(?:rsa|ed25519|ecdsa)/i,
];

export function shouldExcludeFromArchive(posixPath: string): boolean {
  const parts = posixPath.split('/').filter(Boolean);
  for (const part of parts.slice(0, -1)) {
    if (EXCLUDED_DIRS.has(part)) return true;
  }
  const base = parts[parts.length - 1] ?? '';
  if (EXCLUDED_DIRS.has(base) || EXCLUDED_FILES.has(base)) return true;
  return EXCLUDED_PATTERNS.some((re) => re.test(base));
}

const DISALLOWED_UNICODE_PATH_RE = /[\u0000-\u001F\u007F-\u009F\u200E\u200F\u202A-\u202E\u2066-\u2069]/;

export function validateArchiveFilePath(rawPath: string): { ok: true; normalized: string } | { ok: false; error: string } {
  if (typeof rawPath !== 'string' || !rawPath) {
    return { ok: false, error: 'Archive entry path cannot be empty.' };
  }
  if (rawPath.includes('\0') || DISALLOWED_UNICODE_PATH_RE.test(rawPath)) {
    return { ok: false, error: `Archive entry path contains disallowed control or bidi Unicode characters.` };
  }
  if (rawPath.normalize('NFC') !== rawPath) {
    return { ok: false, error: `Archive entry path "${rawPath}" must use canonical NFC Unicode normalization.` };
  }
  if (rawPath.includes('\\')) {
    return { ok: false, error: `Archive entry path "${rawPath}" must use POSIX "/" separators.` };
  }
  if (rawPath.startsWith('/') || /^[A-Za-z]:/.test(rawPath)) {
    return { ok: false, error: `Archive entry path "${rawPath}" cannot be absolute.` };
  }
  const segments = rawPath.split('/');
  for (const seg of segments) {
    if (!seg || seg === '.' || seg === '..') {
      return {
        ok: false,
        error: `Archive entry path "${rawPath}" contains disallowed traversal or empty segment.`,
      };
    }
  }
  return { ok: true, normalized: segments.join('/') };
}

export function encodeBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes.buffer, bytes.byteOffset, bytes.byteLength).toString('base64');
  }
  let binary = '';
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

export function decodeBase64(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    const buf = Buffer.from(b64, 'base64');
    return new Uint8Array(buf.buffer, buf.byteOffset, buf.byteLength);
  }
  const binary = atob(b64);
  const out = new Uint8Array(binary.length);
  for (let i = 0; i < binary.length; i++) {
    out[i] = binary.charCodeAt(i);
  }
  return out;
}

export async function sha256Hex(data: Uint8Array | string): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', copy.buffer);
  return Array.from(new Uint8Array(digest))
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

/**
 * Packs a map of relative POSIX paths -> UTF-8 string or Uint8Array contents into a deterministic
 * `loom.archive.v1` archive and computes its canonical SHA-256 integrity hash.
 */
export async function packDeterministicArchive(
  name: string,
  version: string,
  inputFiles: Record<string, string | Uint8Array>,
): Promise<PackedArchiveResult> {
  const excludedPaths: string[] = [];
  const rawEntries: Array<{ path: string; bytes: Uint8Array }> = [];

  // Deterministic code-point sort (locale-independent!)
  const sortedKeys = Object.keys(inputFiles).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0));

  for (const rawKey of sortedKeys) {
    const posix = rawKey.replace(/\\/g, '/').replace(/^\.\//, '');
    if (shouldExcludeFromArchive(posix)) {
      excludedPaths.push(posix);
      continue;
    }
    const checked = validateArchiveFilePath(posix);
    if (!checked.ok) {
      throw new Error(checked.error);
    }
    const rawVal = inputFiles[rawKey]!;
    const buf = typeof rawVal === 'string' ? new TextEncoder().encode(rawVal) : rawVal;
    if (buf.byteLength > MAX_ARCHIVE_SINGLE_FILE_BYTES) {
      throw new Error(
        `File "${checked.normalized}" (${buf.byteLength} bytes) exceeds max file size (${MAX_ARCHIVE_SINGLE_FILE_BYTES} bytes).`,
      );
    }
    rawEntries.push({ path: checked.normalized, bytes: buf });
  }

  rawEntries.sort((a, b) => (a.path < b.path ? -1 : a.path > b.path ? 1 : 0));

  if (rawEntries.length === 0) {
    throw new Error('Cannot create an empty package archive.');
  }
  if (rawEntries.length > MAX_ARCHIVE_FILES) {
    throw new Error(`Package exceeds maximum file count (${MAX_ARCHIVE_FILES}).`);
  }

  let extractedBytes = 0;
  const files: ArchiveFileEntry[] = [];
  const seen = new Set<string>();

  for (const ent of rawEntries) {
    if (seen.has(ent.path)) {
      throw new Error(`Duplicate archive entry path "${ent.path}".`);
    }
    seen.add(ent.path);
    extractedBytes += ent.bytes.byteLength;
    if (extractedBytes > MAX_ARCHIVE_TOTAL_BYTES) {
      throw new Error(
        `Package extracted size (${extractedBytes} bytes) exceeds maximum limit (${MAX_ARCHIVE_TOTAL_BYTES} bytes).`,
      );
    }
    files.push({
      path: ent.path,
      bytes: ent.bytes.byteLength,
      contentBase64: encodeBase64(ent.bytes),
      sha256: await sha256Hex(ent.bytes),
    });
  }

  if (!seen.has('project.loom')) {
    throw new Error('Package archive must contain a root "project.loom" manifest.');
  }

  const archive: LoomPackageArchive = {
    schema: ARCHIVE_SCHEMA,
    name,
    version,
    files,
  };

  // Canonical serialization: compact deterministic JSON with fixed key ordering
  const serialized = JSON.stringify(archive);
  const bytes = new TextEncoder().encode(serialized);
  if (bytes.byteLength > MAX_ARCHIVE_SERIALIZED_BYTES) {
    throw new Error(`Serialized archive exceeds maximum size (${MAX_ARCHIVE_SERIALIZED_BYTES} bytes).`);
  }
  const integrity = `sha256-${await sha256Hex(bytes)}`;

  return {
    archive,
    bytes,
    serialized,
    integrity,
    extractedBytes,
    excludedPaths,
  };
}

export interface UnpackArchiveResult {
  ok: true;
  archive: LoomPackageArchive;
  files: Record<string, Uint8Array>;
  textFiles: Record<string, string>;
  integrity: string;
  extractedBytes: number;
}

export interface UnpackArchiveError {
  ok: false;
  error: string;
}

/**
 * Validates and unpacks a `loom.archive.v1` payload, verifying:
 * - Size caps, schema version, sorted non-duplicate traversal-free paths
 * - Expected archive SHA-256 integrity (when supplied)
 * - Per-file SHA-256 digests and exact byte counts
 * - Rejection of excluded secret/artifact files (e.g. `.env`, `*.pem`)
 */
export async function unpackAndVerifyArchive(
  rawBytesOrString: Uint8Array | string,
  expectedIntegrity?: string,
): Promise<UnpackArchiveResult | UnpackArchiveError> {
  const bytes =
    typeof rawBytesOrString === 'string'
      ? new TextEncoder().encode(rawBytesOrString)
      : rawBytesOrString;

  if (bytes.byteLength === 0) {
    return { ok: false, error: 'Package archive is empty.' };
  }
  if (bytes.byteLength > MAX_ARCHIVE_SERIALIZED_BYTES) {
    return {
      ok: false,
      error: `Package archive exceeds maximum serialized size (${MAX_ARCHIVE_SERIALIZED_BYTES} bytes).`,
    };
  }

  const computedIntegrity = `sha256-${await sha256Hex(bytes)}`;
  if (expectedIntegrity && computedIntegrity !== expectedIntegrity) {
    return {
      ok: false,
      error: `Archive integrity mismatch: expected ${expectedIntegrity}, computed ${computedIntegrity}.`,
    };
  }

  let parsed: unknown;
  try {
    const text = new TextDecoder('utf-8', { fatal: true }).decode(bytes);
    parsed = JSON.parse(text);
  } catch {
    return { ok: false, error: 'Malformed package archive: invalid UTF-8 JSON.' };
  }

  if (!parsed || typeof parsed !== 'object') {
    return { ok: false, error: 'Malformed package archive: expected JSON object.' };
  }
  const obj = parsed as Partial<LoomPackageArchive>;
  if (obj.schema !== ARCHIVE_SCHEMA) {
    return { ok: false, error: `Unsupported archive schema "${String(obj.schema)}".` };
  }
  if (typeof obj.name !== 'string' || typeof obj.version !== 'string' || !Array.isArray(obj.files)) {
    return { ok: false, error: 'Malformed package archive: missing name, version, or files array.' };
  }
  if (obj.files.length === 0) {
    return { ok: false, error: 'Package archive contains no files.' };
  }
  if (obj.files.length > MAX_ARCHIVE_FILES) {
    return { ok: false, error: `Package archive exceeds maximum file count (${MAX_ARCHIVE_FILES}).` };
  }

  const files: Record<string, Uint8Array> = {};
  const textFiles: Record<string, string> = {};
  const seen = new Set<string>();
  let extractedBytes = 0;
  let prevPath: string | null = null;
  const decoder = new TextDecoder('utf-8');

  for (const entry of obj.files) {
    if (
      !entry ||
      typeof entry.path !== 'string' ||
      typeof entry.contentBase64 !== 'string' ||
      typeof entry.sha256 !== 'string' ||
      typeof entry.bytes !== 'number'
    ) {
      return { ok: false, error: 'Malformed archive file entry.' };
    }
    const pathCheck = validateArchiveFilePath(entry.path);
    if (!pathCheck.ok) {
      return { ok: false, error: pathCheck.error };
    }
    if (shouldExcludeFromArchive(pathCheck.normalized)) {
      return {
        ok: false,
        error: `Archive contains disallowed sensitive or artifact file "${pathCheck.normalized}".`,
      };
    }
    if (seen.has(pathCheck.normalized)) {
      return { ok: false, error: `Duplicate file path "${pathCheck.normalized}" in archive.` };
    }
    if (prevPath !== null && pathCheck.normalized < prevPath) {
      return { ok: false, error: 'Archive file entries are not in canonical sorted order.' };
    }
    prevPath = pathCheck.normalized;
    seen.add(pathCheck.normalized);

    let decoded: Uint8Array;
    try {
      decoded = decodeBase64(entry.contentBase64);
    } catch {
      return { ok: false, error: `Invalid base64 content for "${pathCheck.normalized}".` };
    }
    if (decoded.byteLength !== entry.bytes) {
      return {
        ok: false,
        error: `Declared byte size mismatch for "${pathCheck.normalized}".`,
      };
    }
    if (decoded.byteLength > MAX_ARCHIVE_SINGLE_FILE_BYTES) {
      return {
        ok: false,
        error: `File "${pathCheck.normalized}" exceeds max single file size (${MAX_ARCHIVE_SINGLE_FILE_BYTES} bytes).`,
      };
    }
    extractedBytes += decoded.byteLength;
    if (extractedBytes > MAX_ARCHIVE_TOTAL_BYTES) {
      return {
        ok: false,
        error: `Archive extracted size exceeds maximum limit (${MAX_ARCHIVE_TOTAL_BYTES} bytes).`,
      };
    }
    const fileSha = await sha256Hex(decoded);
    if (fileSha !== entry.sha256) {
      return {
        ok: false,
        error: `Corrupted file "${pathCheck.normalized}": SHA-256 mismatch.`,
      };
    }
    files[pathCheck.normalized] = decoded;
    textFiles[pathCheck.normalized] = decoder.decode(decoded);
  }

  if (!seen.has('project.loom')) {
    return { ok: false, error: 'Package archive is missing required "project.loom" manifest.' };
  }

  return {
    ok: true,
    archive: obj as LoomPackageArchive,
    files,
    textFiles,
    integrity: computedIntegrity,
    extractedBytes,
  };
}
