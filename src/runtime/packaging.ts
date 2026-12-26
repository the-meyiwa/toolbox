import {
  ManifestValidationError,
  validateAppManifest,
  validateAppSource,
  type AppManifest,
  type AppSourceBundle,
} from './manifest';

export const PACKAGE_FORMAT = 'toolbox.app.v1' as const;
export const MAX_PACKAGE_BYTES = 2 * 1024 * 1024; // 2 MiB safety limit

export interface ToolboxAppPackage {
  format: typeof PACKAGE_FORMAT;
  exportedAt: string;
  integrity: string;
  manifest: AppManifest;
  source: AppSourceBundle;
}

async function sha256Hex(text: string): Promise<string> {
  const bytes = new TextEncoder().encode(text);
  const digest = await globalThis.crypto.subtle.digest('SHA-256', bytes);
  return [...new Uint8Array(digest)]
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

export async function computePackageIntegrity(
  manifest: AppManifest,
  source: AppSourceBundle,
): Promise<string> {
  const canonicalPayload = JSON.stringify({ manifest, source });
  return sha256Hex(canonicalPayload);
}

export async function serializeAppPackage(
  rawManifest: AppManifest,
  rawSource: AppSourceBundle,
): Promise<string> {
  const manifest = validateAppManifest(rawManifest, { allowSystem: false });
  const source = validateAppSource(rawSource);
  const integrity = await computePackageIntegrity(manifest, source);

  const pkg: ToolboxAppPackage = {
    format: PACKAGE_FORMAT,
    exportedAt: new Date().toISOString(),
    integrity,
    manifest: {
      ...manifest,
      distribution: {
        ...(manifest.distribution || {}),
        packageHash: integrity,
      },
    },
    source,
  };
  return JSON.stringify(pkg, null, 2);
}

export async function parseAppPackage(rawText: string): Promise<{
  manifest: AppManifest;
  source: AppSourceBundle;
  integrity: string;
}> {
  if (typeof rawText !== 'string' || rawText.trim().length === 0) {
    throw new ManifestValidationError('Package file is empty.');
  }
  const byteLength = new TextEncoder().encode(rawText).byteLength;
  if (byteLength > MAX_PACKAGE_BYTES) {
    throw new ManifestValidationError(
      `Package exceeds maximum allowed size (${Math.round(MAX_PACKAGE_BYTES / (1024 * 1024))} MB).`,
    );
  }
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new ManifestValidationError('Package file is not valid JSON.');
  }
  if (!parsed || typeof parsed !== 'object') {
    throw new ManifestValidationError('Invalid application package envelope.');
  }
  const pkg = parsed as Record<string, unknown>;
  if (pkg.format !== PACKAGE_FORMAT) {
    throw new ManifestValidationError(`Unsupported package format "${String(pkg.format)}".`);
  }

  const rawManifest = pkg.manifest as Record<string, unknown> | undefined;
  const manifestWithoutHash: Record<string, unknown> = { ...(rawManifest || {}) };
  if (
    manifestWithoutHash.distribution &&
    typeof manifestWithoutHash.distribution === 'object'
  ) {
    const dist = { ...(manifestWithoutHash.distribution as Record<string, unknown>) };
    delete dist.packageHash;
    manifestWithoutHash.distribution = Object.keys(dist).length ? dist : undefined;
  }

  const manifest = validateAppManifest(manifestWithoutHash, { allowSystem: false });
  const source = validateAppSource(pkg.source);
  const expectedIntegrity = await computePackageIntegrity(manifest, source);

  if (typeof pkg.integrity !== 'string' || pkg.integrity !== expectedIntegrity) {
    throw new ManifestValidationError(
      'Application package integrity verification failed (SHA-256 mismatch).',
    );
  }

  return {
    manifest: {
      ...manifest,
      distribution: {
        ...(manifest.distribution || {}),
        packageHash: expectedIntegrity,
      },
    },
    source,
    integrity: expectedIntegrity,
  };
}
