import { LEGACY_TOOL_DEFINITIONS } from '@apps/store-tools/legacy-tool-catalog';
import { validateAppManifest, validateAppSource } from './manifest';
import type { MarketplaceListing } from './marketplace';

const MADSELKIE_DEV = {
  id: 'madselkie',
  name: 'madselkie',
  verified: true,
} as const;

const REBIRTH_NETWORK_ALLOWLIST = [
  'https://ssoruyruzbvgyondxlgj.supabase.co',
  'https://toolbox-signaling.onrender.com',
];

export function createMadselkieStoreListings(): MarketplaceListing[] {
  const ts = Date.UTC(2026, 3, 1);
  const dateStr = '2026-04-01';

  return LEGACY_TOOL_DEFINITIONS.map((def) => {
    const manifest = validateAppManifest(
      {
        schemaVersion: 1,
        id: def.appId,
        name: def.name,
        shortName: def.shortName,
        version: '2.0.0',
        description: def.description,
        class: 'community',
        category: def.category,
        developer: MADSELKIE_DEV,
        icon: { kind: 'svg', svg: def.svgIcon },
        runtime: {
          mode: 'sandbox-iframe',
          entry: `rebirth-store:${def.legacyId}`,
          minSdkVersion: '1.0.0',
        },
        window: {
          ...def.window,
          resizable: true,
          maximizable: true,
        },
        permissions: def.permissions,
        ...(def.permissions.includes('network')
          ? { networkAllowlist: REBIRTH_NETWORK_ALLOWLIST }
          : {}),
        ...(def.fileAssociations ? { fileAssociations: def.fileAssociations } : {}),
      },
      { allowSystem: false },
    );

    const source = validateAppSource({ html: '', css: '', js: '' });

    return {
      appId: manifest.id,
      manifest,
      source,
      pricing: { model: 'free' },
      downloads: 0,
      publishedAt: ts,
      updatedAt: ts,
      reviews: [],
      reports: [],
      changelog: [
        {
          version: '2.0.0',
          date: dateStr,
          summary: `Built natively into Toolbox Rebirth from legacy ${def.legacyId}.`,
        },
      ],
    };
  });
}
