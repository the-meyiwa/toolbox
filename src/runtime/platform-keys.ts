import type { PinnedPublicKey } from './app-signing';

/**
 * Trusted build-time pinned platform public keys used to verify server-signed
 * 24-hour Private App Offline Authorization Leases (`toolbox.private-lease.v1`).
 *
 * Keys are pinned exclusively through trusted build/platform configuration
 * (`VITE_TOOLBOX_LEASE_PUBLIC_KEYS`) — never fetched from an untrusted network
 * endpoint at runtime. Multiple active keys may be pinned simultaneously to
 * support zero-downtime key rotation across offline devices during the 24h overlap window.
 */
const FINGERPRINT_RE = /^ed25519:[a-f0-9]{64}$/;

export function parsePinnedPlatformLeaseKeys(raw: unknown): PinnedPublicKey[] {
  if (!raw) return [];
  let parsed: unknown = raw;
  if (typeof raw === 'string') {
    const trimmed = raw.trim();
    if (!trimmed) return [];
    try {
      parsed = JSON.parse(trimmed);
    } catch {
      return [];
    }
  }
  if (!Array.isArray(parsed)) return [];
  const out: PinnedPublicKey[] = [];
  for (const item of parsed) {
    if (!item || typeof item !== 'object') continue;
    const obj = item as Record<string, unknown>;
    const fingerprint = typeof obj.fingerprint === 'string' ? obj.fingerprint.trim() : '';
    const publicKeySpkiBase64 =
      typeof obj.publicKeySpkiBase64 === 'string' ? obj.publicKeySpkiBase64.trim() : '';
    if (!FINGERPRINT_RE.test(fingerprint) || publicKeySpkiBase64.length < 32) continue;
    out.push({
      fingerprint,
      publicKeySpkiBase64,
      revokedAt: typeof obj.revokedAt === 'string' ? obj.revokedAt : null,
      revocationType:
        obj.revocationType === 'rotation' || obj.revocationType === 'compromise'
          ? obj.revocationType
          : null,
      revocationReason: typeof obj.revocationReason === 'string' ? obj.revocationReason : null,
    });
  }
  return out;
}

export function getDefaultPinnedPlatformLeaseKeys(): PinnedPublicKey[] {
  const env = typeof import.meta !== 'undefined' ? (import.meta.env as Record<string, unknown> | undefined) : undefined;
  return parsePinnedPlatformLeaseKeys(env?.VITE_TOOLBOX_LEASE_PUBLIC_KEYS);
}
