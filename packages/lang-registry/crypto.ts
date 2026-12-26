/**
 * Ed25519 Publisher Signing & Verification for Loom Packages.
 *
 * Uses standard Web Crypto API (`crypto.subtle` Ed25519), portable across Node.js 22+,
 * Cloudflare Workers, and modern browsers with zero external crypto dependencies.
 *
 * Security Invariants:
 * - Private keys (`privateKeyPkcs8Base64`) stay strictly local and are NEVER sent to the registry.
 * - Signatures cover the canonical `loom.sig.v1` JSON payload binding package identity, version,
 *   publisher handle, signing key fingerprint, archive SHA-256 digest, timestamp, and dependencies.
 * - Revoked keys and missing/invalid signatures are explicitly rejected under `strict` trust policy.
 */

import { decodeBase64, encodeBase64, sha256Hex } from './archive';

export const SIGNATURE_SCHEMA = 'loom.sig.v1' as const;

export interface PublisherKeyPair {
  /** `ed25519:<sha256-hex-of-spki>` */
  fingerprint: string;
  /** Base64-encoded SubjectPublicKeyInfo (DER) — safe to register publicly */
  publicKeySpkiBase64: string;
  /** Base64-encoded PKCS#8 private key (DER) — MUST remain strictly local & private */
  privateKeyPkcs8Base64: string;
  createdAt: string;
  label?: string;
}

export interface RegisteredPublicKey {
  fingerprint: string;
  publicKeySpkiBase64: string;
  label?: string;
  createdAt: string;
  revokedAt?: string | null;
  revocationReason?: string | null;
}

export interface PublicationSigningPayload {
  schema: typeof SIGNATURE_SCHEMA;
  package: string;
  version: string;
  publisher: string;
  keyFingerprint: string;
  integrity: string; // "sha256-<hex>"
  publishedAt: string; // ISO-8601 UTC timestamp
  dependencies: Record<string, string>;
}

export interface PackageSignatureRecord {
  schema: typeof SIGNATURE_SCHEMA;
  publisher: string;
  keyFingerprint: string;
  publishedAt: string;
  /** Base64-encoded 64-byte raw Ed25519 signature over canonical JSON of `PublicationSigningPayload` */
  signatureBase64: string;
}

export type SignatureTrustPolicy = 'strict' | 'warn-unsigned';

export interface SignatureVerificationResult {
  ok: boolean;
  verified: boolean;
  publisher?: string;
  keyFingerprint?: string;
  warning?: string;
  error?: string;
}

function toArrayBuffer(bytes: Uint8Array): ArrayBuffer {
  const copy = new Uint8Array(bytes.byteLength);
  copy.set(bytes);
  return copy.buffer;
}

/**
 * Produces deterministic canonical JSON bytes for signing/verification.
 */
export function canonicalizeSigningPayload(payload: PublicationSigningPayload): Uint8Array {
  const sortedDeps: Record<string, string> = {};
  for (const key of Object.keys(payload.dependencies).sort((a, b) => (a < b ? -1 : a > b ? 1 : 0))) {
    sortedDeps[key] = payload.dependencies[key]!;
  }
  const canonical: PublicationSigningPayload = {
    schema: SIGNATURE_SCHEMA,
    package: payload.package,
    version: payload.version,
    publisher: payload.publisher,
    keyFingerprint: payload.keyFingerprint,
    integrity: payload.integrity,
    publishedAt: payload.publishedAt,
    dependencies: sortedDeps,
  };
  return new TextEncoder().encode(JSON.stringify(canonical));
}

export async function computePublicKeyFingerprint(publicKeySpkiBase64: string): Promise<string> {
  const spkiBytes = decodeBase64(publicKeySpkiBase64);
  const digest = await sha256Hex(spkiBytes);
  return `ed25519:${digest}`;
}

/**
 * Cryptographically verifies that a base64 SPKI string is a valid importable Ed25519 public key
 * and computes its canonical SHA-256 fingerprint.
 */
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
    const fingerprint = await computePublicKeyFingerprint(publicKeySpkiBase64);
    return { ok: true, fingerprint };
  } catch {
    return { ok: false, error: 'Public key is not a valid Ed25519 SPKI key.' };
  }
}

/**
 * Generates a fresh Ed25519 key pair for publisher package signing.
 */
export async function generatePublisherKeyPair(label?: string): Promise<PublisherKeyPair> {
  const pair = (await globalThis.crypto.subtle.generateKey(
    { name: 'Ed25519' },
    true,
    ['sign', 'verify'],
  )) as CryptoKeyPair;

  const spki = new Uint8Array(await globalThis.crypto.subtle.exportKey('spki', pair.publicKey));
  const pkcs8 = new Uint8Array(await globalThis.crypto.subtle.exportKey('pkcs8', pair.privateKey));

  const publicKeySpkiBase64 = encodeBase64(spki);
  const privateKeyPkcs8Base64 = encodeBase64(pkcs8);
  const fingerprint = await computePublicKeyFingerprint(publicKeySpkiBase64);

  return {
    fingerprint,
    publicKeySpkiBase64,
    privateKeyPkcs8Base64,
    createdAt: new Date().toISOString(),
    ...(label ? { label } : {}),
  };
}

/**
 * Signs a canonical package publication statement using a local Ed25519 private key.
 */
export async function signPackagePublication(
  params: {
    packageName: string;
    version: string;
    publisher: string;
    integrity: string;
    dependencies: Record<string, string>;
    publishedAt?: string;
  },
  keyPair: Pick<PublisherKeyPair, 'fingerprint' | 'privateKeyPkcs8Base64'>,
): Promise<PackageSignatureRecord> {
  const publishedAt = params.publishedAt ?? new Date().toISOString();
  const payload: PublicationSigningPayload = {
    schema: SIGNATURE_SCHEMA,
    package: params.packageName,
    version: params.version,
    publisher: params.publisher,
    keyFingerprint: keyPair.fingerprint,
    integrity: params.integrity,
    publishedAt,
    dependencies: params.dependencies,
  };

  const privateKey = await globalThis.crypto.subtle.importKey(
    'pkcs8',
    toArrayBuffer(decodeBase64(keyPair.privateKeyPkcs8Base64)),
    { name: 'Ed25519' },
    false,
    ['sign'],
  );

  const messageBytes = canonicalizeSigningPayload(payload);
  const sigBuf = await globalThis.crypto.subtle.sign('Ed25519', privateKey, toArrayBuffer(messageBytes));

  return {
    schema: SIGNATURE_SCHEMA,
    publisher: params.publisher,
    keyFingerprint: keyPair.fingerprint,
    publishedAt,
    signatureBase64: encodeBase64(new Uint8Array(sigBuf)),
  };
}

/**
 * Verifies an Ed25519 package publication signature against a publisher's registered public keys.
 * Enforces:
 * - Publisher identity match
 * - Public key existence & fingerprint match
 * - Key revocation status (`revokedAt` rejects installation!)
 * - Cryptographic Ed25519 signature validity over canonical payload (package, version, integrity, dependencies)
 */
export async function verifyPackageSignature(params: {
  packageName: string;
  version: string;
  expectedPublisher: string;
  integrity: string;
  dependencies: Record<string, string>;
  signature: PackageSignatureRecord | null | undefined;
  publisherKeys: RegisteredPublicKey[];
  trustPolicy?: SignatureTrustPolicy;
}): Promise<SignatureVerificationResult> {
  const policy = params.trustPolicy ?? 'strict';

  if (!params.signature) {
    if (policy === 'warn-unsigned') {
      return {
        ok: true,
        verified: false,
        warning: `Package "${params.packageName}@${params.version}" is unsigned (unverified under warn-unsigned policy).`,
      };
    }
    return {
      ok: false,
      verified: false,
      error: `Package "${params.packageName}@${params.version}" is missing a required Ed25519 publisher signature.`,
    };
  }

  const sig = params.signature;
  if (sig.schema !== SIGNATURE_SCHEMA) {
    return {
      ok: false,
      verified: false,
      error: `Unsupported signature schema "${String(sig.schema)}".`,
    };
  }

  if (sig.publisher !== params.expectedPublisher) {
    return {
      ok: false,
      verified: false,
      error: `Signature publisher mismatch: expected "${params.expectedPublisher}", signature claims "${sig.publisher}".`,
    };
  }

  const keyRecord = params.publisherKeys.find((k) => k.fingerprint === sig.keyFingerprint);
  if (!keyRecord) {
    return {
      ok: false,
      verified: false,
      error: `Signing key "${sig.keyFingerprint}" is not registered under publisher "${params.expectedPublisher}".`,
    };
  }

  if (keyRecord.revokedAt) {
    return {
      ok: false,
      verified: false,
      error: `Signing key "${sig.keyFingerprint}" for publisher "${params.expectedPublisher}" was revoked on ${keyRecord.revokedAt}${keyRecord.revocationReason ? ` (${keyRecord.revocationReason})` : ''}.`,
    };
  }

  const computedFp = await computePublicKeyFingerprint(keyRecord.publicKeySpkiBase64);
  if (computedFp !== keyRecord.fingerprint) {
    return {
      ok: false,
      verified: false,
      error: `Public key fingerprint mismatch for "${sig.keyFingerprint}".`,
    };
  }

  try {
    const publicKey = await globalThis.crypto.subtle.importKey(
      'spki',
      toArrayBuffer(decodeBase64(keyRecord.publicKeySpkiBase64)),
      { name: 'Ed25519' },
      false,
      ['verify'],
    );

    const payload: PublicationSigningPayload = {
      schema: SIGNATURE_SCHEMA,
      package: params.packageName,
      version: params.version,
      publisher: sig.publisher,
      keyFingerprint: sig.keyFingerprint,
      integrity: params.integrity,
      publishedAt: sig.publishedAt,
      dependencies: params.dependencies,
    };

    const valid = await globalThis.crypto.subtle.verify(
      'Ed25519',
      publicKey,
      toArrayBuffer(decodeBase64(sig.signatureBase64)),
      toArrayBuffer(canonicalizeSigningPayload(payload)),
    );

    if (!valid) {
      return {
        ok: false,
        verified: false,
        error: `Invalid Ed25519 signature for "${params.packageName}@${params.version}" (archive or metadata may have been tampered with).`,
      };
    }

    return {
      ok: true,
      verified: true,
      publisher: sig.publisher,
      keyFingerprint: sig.keyFingerprint,
    };
  } catch (err) {
    return {
      ok: false,
      verified: false,
      error: `Signature verification failed: ${err instanceof Error ? err.message : String(err)}`,
    };
  }
}
