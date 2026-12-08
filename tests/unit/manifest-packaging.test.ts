import { describe, expect, it } from 'vitest';
import {
  MAX_SOURCE_BYTES,
  ManifestValidationError,
  sanitizeAppSvg,
  validateAppManifest,
  validateAppSource,
} from '@runtime/manifest';
import {
  PACKAGE_FORMAT,
  computePackageIntegrity,
  parseAppPackage,
  serializeAppPackage,
} from '@runtime/packaging';

function makeValidCommunityManifest(overrides: Record<string, unknown> = {}) {
  return {
    schemaVersion: 1,
    id: 'dev.acme.notes',
    name: 'Acme Notes',
    shortName: 'Notes',
    version: '1.2.3',
    description: 'Clean scratchpad application for isolated workspace notes.',
    class: 'community',
    category: 'productivity',
    developer: { id: 'acme', name: 'Acme Studio' },
    icon: { kind: 'builtin', name: 'text' },
    runtime: { mode: 'sandbox-iframe', entry: 'index.html', minSdkVersion: '1.0.0' },
    window: { defaultWidth: 640, defaultHeight: 440, minWidth: 320, minHeight: 220 },
    permissions: ['storage', 'notifications'],
    ...overrides,
  };
}

const VALID_SOURCE = {
  html: '<main id="app">Ready</main>',
  css: 'body { font-family: var(--tb-font-sans); }',
  js: 'Toolbox.lifecycle.ready();',
};

describe('App Manifest Validation & .tbapp Packaging', () => {
  it('validates a well-formed community manifest and enforces defaults', () => {
    const manifest = validateAppManifest(makeValidCommunityManifest());
    expect(manifest.schemaVersion).toBe(1);
    expect(manifest.id).toBe('dev.acme.notes');
    expect(manifest.class).toBe('community');
    expect(manifest.runtime.mode).toBe('sandbox-iframe');
    expect(manifest.window.resizable).toBe(true);
    expect(manifest.window.maximizable).toBe(true);
  });

  it('rejects malformed app IDs and non-SemVer versions', () => {
    expect(() =>
      validateAppManifest(makeValidCommunityManifest({ id: 'Invalid ID!' })),
    ).toThrow(ManifestValidationError);
    expect(() =>
      validateAppManifest(makeValidCommunityManifest({ id: 'ab' })),
    ).toThrow(ManifestValidationError);
    expect(() =>
      validateAppManifest(makeValidCommunityManifest({ version: '1.0' })),
    ).toThrow(ManifestValidationError);
    expect(() =>
      validateAppManifest(makeValidCommunityManifest({ version: 'v2.0.0' })),
    ).toThrow(ManifestValidationError);
  });

  it('rejects emojis across name, shortName, description, developer name, and SVG icon', () => {
    expect(() =>
      validateAppManifest(makeValidCommunityManifest({ name: 'Notes 🚀' })),
    ).toThrow(ManifestValidationError);
    expect(() =>
      validateAppManifest(makeValidCommunityManifest({ shortName: 'Note 📝' })),
    ).toThrow(ManifestValidationError);
    expect(() =>
      validateAppManifest(
        makeValidCommunityManifest({ description: 'Simple note pad with sparkles ✨' }),
      ),
    ).toThrow(ManifestValidationError);
    expect(() =>
      validateAppManifest(
        makeValidCommunityManifest({ developer: { id: 'acme', name: 'Acme 🔥' } }),
      ),
    ).toThrow(ManifestValidationError);
    expect(() =>
      validateAppManifest(
        makeValidCommunityManifest({
          icon: { kind: 'svg', svg: '<svg viewBox="0 0 24 24"><text>😀</text></svg>' },
        }),
      ),
    ).toThrow(ManifestValidationError);
  });

  it('strips scripts, iframes, event handlers, and javascript: URIs from SVG icons', () => {
    const dirty =
      '<svg viewBox="0 0 24 24" onclick="alert(1)"><script>steal()</script><iframe src="https://evil.test"></iframe><a href="javascript:alert(2)"><rect x="2" y="2" width="20" height="20"/></a></svg>';
    const clean = sanitizeAppSvg(dirty);
    expect(clean).not.toContain('<script');
    expect(clean).not.toContain('<iframe');
    expect(clean).not.toContain('onclick');
    expect(clean).not.toContain('javascript:');
    expect(clean).toContain('<rect');
  });

  it('blocks privilege escalation when allowSystem is false', () => {
    expect(() =>
      validateAppManifest(makeValidCommunityManifest({ class: 'system' })),
    ).toThrow(/class "system"/i);

    expect(() =>
      validateAppManifest(
        makeValidCommunityManifest({
          runtime: { mode: 'native', entry: '@apps/evil', minSdkVersion: '1.0.0' },
        }),
      ),
    ).toThrow(/sandbox-iframe/i);

    for (const privPerm of ['system:processes', 'system:apps', 'system:settings'] as const) {
      expect(() =>
        validateAppManifest(
          makeValidCommunityManifest({ permissions: ['storage', privPerm] }),
        ),
      ).toThrow(/restricted to built-in System applications/i);
    }

    // Only trusted internal bootstrap with allowSystem: true can register system native apps
    const sys = validateAppManifest(
      makeValidCommunityManifest({
        id: 'com.toolbox.test',
        class: 'system',
        runtime: { mode: 'native', entry: '@apps/test', minSdkVersion: '1.0.0' },
        permissions: ['system:processes'],
      }),
      { allowSystem: true },
    );
    expect(sys.class).toBe('system');
    expect(sys.runtime.mode).toBe('native');
  });

  it('requires exact HTTPS origins when network permission is declared', () => {
    expect(() =>
      validateAppManifest(makeValidCommunityManifest({ permissions: ['network'] })),
    ).toThrow(/networkAllowlist/i);

    expect(() =>
      validateAppManifest(
        makeValidCommunityManifest({
          permissions: ['network'],
          networkAllowlist: ['http://api.example.com'],
        }),
      ),
    ).toThrow(/HTTPS/i);

    expect(() =>
      validateAppManifest(
        makeValidCommunityManifest({
          permissions: ['network'],
          networkAllowlist: ['https://api.example.com/v1'],
        }),
      ),
    ).toThrow(/exact HTTPS origins/i);

    const valid = validateAppManifest(
      makeValidCommunityManifest({
        permissions: ['network'],
        networkAllowlist: ['https://api.example.com/'],
      }),
    );
    expect(valid.networkAllowlist).toEqual(['https://api.example.com']);
  });

  it('enforces MAX_SOURCE_BYTES bundle size cap', () => {
    expect(() =>
      validateAppSource({
        html: '',
        css: '',
        js: 'x'.repeat(MAX_SOURCE_BYTES + 1),
      }),
    ).toThrow(/byte limit/i);
  });

  it('serializes, parses, and detects SHA-256 tampering on .tbapp packages', async () => {
    const manifest = validateAppManifest(makeValidCommunityManifest());
    const serialized = await serializeAppPackage(manifest, VALID_SOURCE);
    const parsedEnvelope = JSON.parse(serialized) as {
      format: string;
      integrity: string;
      manifest: Record<string, unknown>;
      source: { html: string; css: string; js: string };
    };
    expect(parsedEnvelope.format).toBe(PACKAGE_FORMAT);

    const parsed = await parseAppPackage(serialized);
    expect(parsed.manifest.id).toBe('dev.acme.notes');
    expect(parsed.integrity).toBe(parsedEnvelope.integrity);
    expect(parsed.manifest.distribution?.packageHash).toBe(parsedEnvelope.integrity);
    expect(parsed.source.js).toBe(VALID_SOURCE.js);

    // Mutate source code without updating hash -> must reject
    const tamperedCode = JSON.stringify({
      ...parsedEnvelope,
      source: { ...parsedEnvelope.source, js: 'alert("pwned")' },
    });
    await expect(parseAppPackage(tamperedCode)).rejects.toThrow(/SHA-256 mismatch/i);

    // Mutate manifest permissions -> must reject
    const tamperedPerm = JSON.stringify({
      ...parsedEnvelope,
      manifest: { ...parsedEnvelope.manifest, permissions: ['storage', 'fs:write'] },
    });
    await expect(parseAppPackage(tamperedPerm)).rejects.toThrow(/SHA-256 mismatch/i);

    // Forged package with valid SHA-256 attempting privilege escalation -> must reject
    const forgedManifest = {
      ...makeValidCommunityManifest({ class: 'system' }),
    } as unknown as typeof manifest;
    const forgedHash = await computePackageIntegrity(forgedManifest, VALID_SOURCE);
    const forgedPkg = JSON.stringify({
      format: PACKAGE_FORMAT,
      exportedAt: new Date().toISOString(),
      integrity: forgedHash,
      manifest: forgedManifest,
      source: VALID_SOURCE,
    });
    await expect(parseAppPackage(forgedPkg)).rejects.toThrow(/class "system"/i);
  });
});
