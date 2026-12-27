/**
 * Ed25519 Cryptographic Signing & Verification for Toolbox Applications and
 * Tamper-Evident Private Offline Authorization Leases.
 *
 * Uses standard Web Crypto API (`crypto.subtle` Ed25519) — portable across
 * modern browsers, Cloudflare Workers, and Node.js 22+ with zero external dependencies.
 *
 * Security Invariants:
 * - Strict domain separation across three disjoint schemas:
 *     1. `loom.sig.v1`             (Loom libraries — NEVER accepted here)
 *     2. `toolbox.app.sig.v1`      (Toolbox Store app publications, scope: `toolbox-app`)
 *     3. `toolbox.private-lease.v1`(Server-signed private app offline leases, scope: `toolbox-private-lease`)
 * - Private keys (PKCS#8) NEVER leave the signing environment and are NEVER stored in plaintext client storage.
 * - Signature validity, publisher identity, and effective trust level are kept strictly decoupled.
 */

export const APP_SIGNATURE_SCHEMA = 'toolbox.app.sig.v1' as const;
export const APP_SIGNATURE_SCOPE = 'toolbox-app' as const;

export const PRIVATE_LEASE_SCHEMA = 'toolbox.private-lease.v1' as const;
export const PRIVATE_LEASE_SCOPE = 'toolbox-private-lease' as const;
export const PRIVATE_LEASE_MAX_TTL_MS = 24 * 60 * 60 * 1000; // 24 hours
const CLOCK_SKEW_TOLERANCE_MS = 60_000; // 1 minute tolerance for minor client/server clock drift

export interface Ed25519KeyPair {
  /** `ed25519:<sha256-hex-of-spki>` */
  fingerprint: string;
  /** Base64-encoded SubjectPublicKeyInfo (DER) — safe to distribute publicly */
  publicKeySpkiBase64: string;
  /** Base64-encoded PKCS#8 private key (DER) — strictly private */
  privateKeyPkcs8Base64: string;
  createdAt: string;
  label?: string;
}

export interface PinnedPublicKey {
  fingerprint: string;
  publicKeySpkiBase64: string;
  revokedAt?: string | null;
  revocationType?: 'rotation' | 'compromise' | null;
  revocationReason?: string | null;
}

export interface ToolboxAppSigningPayload {
  schema: typeof APP_SIGNATURE_SCHEMA;
  scope: typeof APP_SIGNATURE_SCOPE;
  appId: string;
  version: string;
  publisher: string;
  keyFingerprint: string;
  packageSha256: string; // "sha256-<hex>"
  manifestSha256: string; // "sha256-<hex>"
  minSdkVersion: string;
  visibility: 'public' | 'private';
  signedAt: string; // ISO-8601 UTC
}

export interface ToolboxAppSignatureRecord {
  schema: typeof APP_SIGNATURE_SCHEMA;
  scope: typeof APP_SIGNATURE_SCOPE;
  publisher: string;
  keyFingerprint: string;
  signedAt: string;
  signatureBase64: string;
}

export type AppSignatureStatus =
  | 'valid'
  | 'invalid'
  | 'revoked-key'
  | 'missing'
  | 'unknown-key';

export interface AppSignatureVerificationResult {
  status: AppSignatureStatus;
  ok: boolean;
  publisher?: string;
  keyFingerprint?: string;
  error?: string;
}

export interface PrivateAuthLeasePayload {
  schema: typeof PRIVATE_LEASE_SCHEMA;
  scope: typeof PRIVATE_LEASE_SCOPE;
  leaseId: string;
  accountId: string;
  appId: string;
  authorizedAt: number;
  expiresAt: number;
  aclVersion: number;
}

export interface SignedPrivateAuthLease {
  payload: PrivateAuthLeasePayload;
  keyFingerprint: string;
  signatureBase64: string;
  /** Local immediate revocation tombstone (can only restrict, never grant access). */
  revoked?: boolean;
}

export type PrivateLeaseVerificationStatus =
  | 'valid'
  | 'revoked'
  | 'expired'
  | 'scope-mismatch'
  | 'invalid-signature'
  | 'unknown-key'
  | 'missing';

export interface PrivateLeaseVerificationResult {
  status: PrivateLeaseVerificationStatus;
  ok: boolean;
  error?: string;
}

export function encodeBase64(bytes: Uint8Array): string {
  if (typeof Buffer !== 'undefined') {
    return Buffer.from(bytes).toString('base64');
  }
  let bin = '';
  for (let i = 0; i < bytes.byteLength; i++) {
    bin += String.fromCharCode(bytes[i]!);
  }
  return btoa(bin);
}

export function decodeBase64(b64: string): Uint8Array {
  if (typeof Buffer !== 'undefined') {
    return new Uint8Array(Buffer.from(b64, 'base64'));
  }
  const bin = atob(b64);
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    out[i] = bin.charCodeAt(i);
  }
  return out;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

export async function sha256HexBytes(bytes: Uint8Array): Promise<string> {
  const digest = await globalThis.crypto.subtle.digest('SHA-256', toArrayBuffer(bytes));
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function sha256Integrity(data: string | Uint8Array): Promise<string> {
  const bytes = typeof data === 'string' ? new TextEncoder().encode(data) : data;
  return `sha256-${await sha256HexBytes(bytes)}`;
}

export async function computeEd25519Fingerprint(publicKeySpkiBase64: string): Promise<string> {
  const spkiBytes = decodeBase64(publicKeySpkiBase64);
  return `ed25519:${await sha256HexBytes(spkiBytes)}`;
}

export async function validateEd25519PublicKeySpki(
  publicKeySpkiBase64: string,
): Promise<{ ok: true; fingerprint: string } | { ok: false; error: string }> {
  try {
    const spkiBytes = decodeBase64(publicKeySpkiBase64);
    if (spkiBytes.byteLength < 32 || spkiBytes.byteLength > 256) {
      return { ok: false, error: 'Invalid Ed25519 SPKI public key length.' };
    }
    await globalThis.crypto.subtle.importKey(
      'spki',
      toArrayBuffer(spkiBytes),
      { name: 'Ed25519' },
      false,
      ['verify'],
    );
    const fingerprint = await computeEd25519Fingerprint(publicKeySpkiBase64);
    return { ok: true, fingerprint };
  } catch {
    return { ok: false, error: 'Public key is not a valid Ed25519 SPKI key.' };
  }
}

export async function generateEd25519KeyPair(label?: string): Promise<Ed25519KeyPair> {
  const pair = (await globalThis.crypto.subtle.generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;

  const spki = new Uint8Array(await globalThis.crypto.subtle.exportKey('spki', pair.publicKey));
  const pkcs8 = new Uint8Array(await globalThis.crypto.subtle.exportKey('pkcs8', pair.privateKey));
  const publicKeySpkiBase64 = encodeBase64(spki);
  const privateKeyPkcs8Base64 = encodeBase64(pkcs8);
  const fingerprint = await computeEd25519Fingerprint(publicKeySpkiBase64);

  return {
    fingerprint,
    publicKeySpkiBase64,
    privateKeyPkcs8Base64,
    createdAt: new Date().toISOString(),
    ...(label ? { label } : {}),
  };
}

export function canonicalizeAppSigningPayload(payload: ToolboxAppSigningPayload): Uint8Array {
  const canonical: ToolboxAppSigningPayload = {
    schema: APP_SIGNATURE_SCHEMA,
    scope: APP_SIGNATURE_SCOPE,
    appId: payload.appId,
    version: payload.version,
    publisher: payload.publisher,
    keyFingerprint: payload.keyFingerprint,
    packageSha256: payload.packageSha256,
    manifestSha256: payload.manifestSha256,
    minSdkVersion: payload.minSdkVersion,
    visibility: payload.visibility,
    signedAt: payload.signedAt,
  };
  return new TextEncoder().encode(JSON.stringify(canonical));
}

export async function signToolboxAppPublication(
  params: {
    appId: string;
    version: string;
    publisher: string;
    packageSha256: string;
    manifestSha256: string;
    minSdkVersion: string;
    visibility: 'public' | 'private';
    signedAt?: string;
  },
  keyPair: Pick<Ed25519KeyPair, 'fingerprint' | 'privateKeyPkcs8Base64'>,
): Promise<ToolboxAppSignatureRecord> {
  const signedAt = params.signedAt ?? new Date().toISOString();
  const payload: ToolboxAppSigningPayload = {
    schema: APP_SIGNATURE_SCHEMA,
    scope: APP_SIGNATURE_SCOPE,
    appId: params.appId,
    version: params.version,
    publisher: params.publisher,
    keyFingerprint: keyPair.fingerprint,
    packageSha256: params.packageSha256,
    manifestSha256: params.manifestSha256,
    minSdkVersion: params.minSdkVersion,
    visibility: params.visibility,
    signedAt,
  };

  const privateKey = await globalThis.crypto.subtle.importKey(
    'pkcs8',
    toArrayBuffer(decodeBase64(keyPair.privateKeyPkcs8Base64)),
    { name: 'Ed25519' },
    false,
    ['sign'],
  );
  const sigBuf = await globalThis.crypto.subtle.sign(
    { name: 'Ed25519' },
    privateKey,
    toArrayBuffer(canonicalizeAppSigningPayload(payload)),
  );

  return {
    schema: APP_SIGNATURE_SCHEMA,
    scope: APP_SIGNATURE_SCOPE,
    publisher: params.publisher,
    keyFingerprint: keyPair.fingerprint,
    signedAt,
    signatureBase64: encodeBase64(new Uint8Array(sigBuf)),
  };
}

export async function verifyToolboxAppSignature(params: {
  appId: string;
  version: string;
  publisher: string;
  packageSha256: string;
  manifestSha256: string;
  minSdkVersion: string;
  visibility: 'public' | 'private';
  signature: ToolboxAppSignatureRecord | null | undefined;
  publisherKeys: PinnedPublicKey[];
  /** Reject ANY revoked key when true (used on publish); allow pre-revocation 'rotation' keys when false (used on install). */
  rejectRotatedKeys?: boolean;
}): Promise<AppSignatureVerificationResult> {
  const sig = params.signature;
  if (!sig) {
    return { status: 'missing', ok: false, error: 'Missing required Toolbox application signature.' };
  }
  if (sig.schema !== APP_SIGNATURE_SCHEMA || sig.scope !== APP_SIGNATURE_SCOPE) {
    return {
      status: 'invalid',
      ok: false,
      error: `Invalid signature domain (${String(sig.schema)} / ${String(sig.scope)}); expected ${APP_SIGNATURE_SCHEMA} (${APP_SIGNATURE_SCOPE}).`,
    };
  }
  if (sig.publisher !== params.publisher) {
    return {
      status: 'invalid',
      ok: false,
      error: `Signature publisher "${sig.publisher}" does not match expected publisher "${params.publisher}".`,
    };
  }
  if (typeof sig.signedAt !== 'string' || !Number.isFinite(Date.parse(sig.signedAt))) {
    return {
      status: 'invalid',
      ok: false,
      error: 'Signature contains an invalid signedAt timestamp.',
    };
  }

  const keyRec = params.publisherKeys.find((k) => k.fingerprint === sig.keyFingerprint);
  if (!keyRec) {
    return {
      status: 'unknown-key',
      ok: false,
      error: `Signing key "${sig.keyFingerprint}" is not registered for publisher "${params.publisher}".`,
    };
  }

  // Verify fingerprint matches actual SPKI bytes (prevents key-fingerprint spoofing)
  const actualFp = await computeEd25519Fingerprint(keyRec.publicKeySpkiBase64).catch(() => '');
  if (actualFp !== keyRec.fingerprint) {
    return {
      status: 'invalid',
      ok: false,
      error: 'Signing key fingerprint does not match its SPKI public key material.',
    };
  }

  if (keyRec.revokedAt) {
    const revType = keyRec.revocationType ?? 'compromise'; // fail closed
    if (params.rejectRotatedKeys || revType === 'compromise') {
      return {
        status: 'revoked-key',
        ok: false,
        publisher: sig.publisher,
        keyFingerprint: sig.keyFingerprint,
        error: `Signing key "${sig.keyFingerprint}" was revoked (${revType}).`,
      };
    }
    const signedMs = Date.parse(sig.signedAt);
    const revokedMs = Date.parse(keyRec.revokedAt);
    if (!Number.isFinite(signedMs) || !Number.isFinite(revokedMs) || signedMs >= revokedMs) {
      return {
        status: 'revoked-key',
        ok: false,
        publisher: sig.publisher,
        keyFingerprint: sig.keyFingerprint,
        error: `Signing key "${sig.keyFingerprint}" was rotated before this signature timestamp.`,
      };
    }
  }

  try {
    const publicKey = await globalThis.crypto.subtle.importKey(
      'spki',
      toArrayBuffer(decodeBase64(keyRec.publicKeySpkiBase64)),
      { name: 'Ed25519' },
      false,
      ['verify'],
    );
    const payload: ToolboxAppSigningPayload = {
      schema: APP_SIGNATURE_SCHEMA,
      scope: APP_SIGNATURE_SCOPE,
      appId: params.appId,
      version: params.version,
      publisher: params.publisher,
      keyFingerprint: sig.keyFingerprint,
      packageSha256: params.packageSha256,
      manifestSha256: params.manifestSha256,
      minSdkVersion: params.minSdkVersion,
      visibility: params.visibility,
      signedAt: sig.signedAt,
    };
    const verified = await globalThis.crypto.subtle.verify(
      { name: 'Ed25519' },
      publicKey,
      toArrayBuffer(decodeBase64(sig.signatureBase64)),
      toArrayBuffer(canonicalizeAppSigningPayload(payload)),
    );
    if (!verified) {
      return {
        status: 'invalid',
        ok: false,
        publisher: sig.publisher,
        keyFingerprint: sig.keyFingerprint,
        error: 'Ed25519 application signature verification failed.',
      };
    }
    return {
      status: 'valid',
      ok: true,
      publisher: sig.publisher,
      keyFingerprint: sig.keyFingerprint,
    };
  } catch {
    return {
      status: 'invalid',
      ok: false,
      error: 'Malformed Ed25519 application signature.',
    };
  }
}

export function canonicalizePrivateLeasePayload(payload: PrivateAuthLeasePayload): Uint8Array {
  const canonical: PrivateAuthLeasePayload = {
    schema: PRIVATE_LEASE_SCHEMA,
    scope: PRIVATE_LEASE_SCOPE,
    leaseId: payload.leaseId,
    accountId: payload.accountId,
    appId: payload.appId,
    authorizedAt: payload.authorizedAt,
    expiresAt: payload.expiresAt,
    aclVersion: payload.aclVersion,
  };
  return new TextEncoder().encode(JSON.stringify(canonical));
}

/**
 * Server-side issuance of a tamper-evident 24-hour Private App Offline Authorization Lease.
 */
export async function signPrivateAuthLease(
  params: {
    leaseId: string;
    accountId: string;
    appId: string;
    aclVersion: number;
    authorizedAt?: number;
    ttlMs?: number;
  },
  platformSigningKey: Pick<Ed25519KeyPair, 'fingerprint' | 'privateKeyPkcs8Base64'>,
): Promise<SignedPrivateAuthLease> {
  const authorizedAt = params.authorizedAt ?? Date.now();
  const boundedTtl = Math.min(
    PRIVATE_LEASE_MAX_TTL_MS,
    Math.max(1000, params.ttlMs ?? PRIVATE_LEASE_MAX_TTL_MS),
  );
  const payload: PrivateAuthLeasePayload = {
    schema: PRIVATE_LEASE_SCHEMA,
    scope: PRIVATE_LEASE_SCOPE,
    leaseId: params.leaseId.trim(),
    accountId: params.accountId.trim(),
    appId: params.appId.trim(),
    authorizedAt,
    expiresAt: authorizedAt + boundedTtl,
    aclVersion: Math.max(1, Math.floor(params.aclVersion)),
  };

  const privateKey = await globalThis.crypto.subtle.importKey(
    'pkcs8',
    toArrayBuffer(decodeBase64(platformSigningKey.privateKeyPkcs8Base64)),
    { name: 'Ed25519' },
    false,
    ['sign'],
  );
  const sigBuf = await globalThis.crypto.subtle.sign(
    { name: 'Ed25519' },
    privateKey,
    toArrayBuffer(canonicalizePrivateLeasePayload(payload)),
  );

  return {
    payload,
    keyFingerprint: platformSigningKey.fingerprint,
    signatureBase64: encodeBase64(new Uint8Array(sigBuf)),
  };
}

/**
 * Client-side cryptographic verification of a server-issued Private App Offline Lease.
 * Rejects any tampered, expired, revoked, wrongly scoped, or unsigned lease.
 */
export async function verifyPrivateAuthLease(params: {
  lease: SignedPrivateAuthLease | null | undefined;
  expectedAccountId: string;
  expectedAppId: string;
  pinnedPlatformKeys: PinnedPublicKey[];
  now?: number;
}): Promise<PrivateLeaseVerificationResult> {
  const lease = params.lease;
  if (!lease || !lease.payload) {
    return {
      status: 'missing',
      ok: false,
      error: 'Private application requires a valid signed authorization lease.',
    };
  }
  if (lease.revoked) {
    return {
      status: 'revoked',
      ok: false,
      error: 'Access to this private application has been revoked.',
    };
  }

  const p = lease.payload;
  if (
    p.schema !== PRIVATE_LEASE_SCHEMA ||
    p.scope !== PRIVATE_LEASE_SCOPE ||
    typeof p.leaseId !== 'string' ||
    p.leaseId.trim().length < 4 ||
    typeof p.accountId !== 'string' ||
    typeof p.appId !== 'string' ||
    typeof p.authorizedAt !== 'number' ||
    typeof p.expiresAt !== 'number' ||
    typeof p.aclVersion !== 'number' ||
    !Number.isFinite(p.authorizedAt) ||
    !Number.isFinite(p.expiresAt)
  ) {
    return {
      status: 'invalid-signature',
      ok: false,
      error: 'Malformed private authorization lease payload.',
    };
  }

  if (p.accountId !== params.expectedAccountId || p.appId !== params.expectedAppId) {
    return {
      status: 'scope-mismatch',
      ok: false,
      error: 'Private authorization lease does not match the active account or application.',
    };
  }

  // Enforce hard 24-hour lease ceiling even if server/payload attempted longer expiry
  if (p.expiresAt <= p.authorizedAt || p.expiresAt - p.authorizedAt > PRIVATE_LEASE_MAX_TTL_MS) {
    return {
      status: 'invalid-signature',
      ok: false,
      error: 'Private authorization lease exceeds maximum 24-hour validity window.',
    };
  }

  const now = params.now ?? Date.now();
  if (now > p.expiresAt) {
    return {
      status: 'expired',
      ok: false,
      error: 'Offline authorization lease (24 hours) has expired. Reconnect online to reauthorize.',
    };
  }
  if (now + CLOCK_SKEW_TOLERANCE_MS < p.authorizedAt) {
    return {
      status: 'invalid-signature',
      ok: false,
      error: 'Private authorization lease timestamp is invalid.',
    };
  }

  const keyRec = params.pinnedPlatformKeys.find((k) => k.fingerprint === lease.keyFingerprint);
  if (!keyRec) {
    return {
      status: 'unknown-key',
      ok: false,
      error: 'Private authorization lease was signed by an untrusted platform key.',
    };
  }
  if (keyRec.revokedAt) {
    return {
      status: 'revoked',
      ok: false,
      error: 'Platform lease signing key has been revoked.',
    };
  }

  const actualFp = await computeEd25519Fingerprint(keyRec.publicKeySpkiBase64).catch(() => '');
  if (actualFp !== keyRec.fingerprint) {
    return {
      status: 'invalid-signature',
      ok: false,
      error: 'Pinned platform key fingerprint mismatch.',
    };
  }

  try {
    const publicKey = await globalThis.crypto.subtle.importKey(
      'spki',
      toArrayBuffer(decodeBase64(keyRec.publicKeySpkiBase64)),
      { name: 'Ed25519' },
      false,
      ['verify'],
    );
    const verified = await globalThis.crypto.subtle.verify(
      { name: 'Ed25519' },
      publicKey,
      toArrayBuffer(decodeBase64(lease.signatureBase64)),
      toArrayBuffer(canonicalizePrivateLeasePayload(p)),
    );
    if (!verified) {
      return {
        status: 'invalid-signature',
        ok: false,
        error: 'Private authorization lease signature is invalid or has been modified.',
      };
    }
    return { status: 'valid', ok: true };
  } catch {
    return {
      status: 'invalid-signature',
      ok: false,
      error: 'Unable to verify private authorization lease signature.',
    };
  }
}
