import {
  getRebirthAppIdForLegacyTool,
  isLegacyToolListedInDirectory,
} from '@apps/store-tools/legacy-tool-catalog';
import type { MarketplaceListing, MarketplaceService } from './marketplace';

export interface OnboardingProfileDef {
  id: string;
  title: string;
  description: string;
  /** Canonical legacy tool IDs mapped dynamically to real Store listings. */
  legacyToolIds: readonly string[];
}

/**
 * Nine grounded, outcome-oriented focus profiles backed strictly by real built-in Store tools.
 * Desktop-only authoring tools are filtered out automatically on mobile viewports.
 */
export const ONBOARDING_PROFILES: readonly OnboardingProfileDef[] = [
  {
    id: 'writing',
    title: 'Writing & Documents',
    description: 'Notes, long-form documents, Markdown, and text editing',
    legacyToolIds: ['scribe', 'notes', 'word-counter', 'markdown-preview', 'books-library'],
  },
  {
    id: 'development',
    title: 'Software Development',
    description: 'JSON, regex, JWT, Base64, SQL, hashes, and code playground',
    legacyToolIds: [
      'json-tools',
      'regex-tester',
      'jwt-decoder',
      'base64-codec',
      'sql-formatter',
      'hash-generator',
      'code-playground',
    ],
  },
  {
    id: 'design-media',
    title: 'Design & Media',
    description: 'Palettes, contrast checks, QR codes, video and audio tools',
    legacyToolIds: [
      'color-palette-generator',
      'contrast-checker',
      'aspect-ratio',
      'qr-generator',
      'video-editor',
      'video-player',
      'audio-tag-editor',
    ],
  },
  {
    id: 'business',
    title: 'Business & Finance',
    description: 'Invoices, budgets, spreadsheets, currencies, and slides',
    legacyToolIds: [
      'invoice-generator',
      'financial-analyzer',
      'currency-exchange',
      'timesheet',
      'margin-markup',
      'ledger',
      'podium',
    ],
  },
  {
    id: 'research',
    title: 'Research & Study',
    description: 'Knowledge notes, math, references, chemistry, and units',
    legacyToolIds: ['mind', 'math-utility', 'wiki', 'dictionary', 'periodic-table'],
  },
  {
    id: 'music',
    title: 'Music & Audio',
    description: 'Player, metronome, tuner, chords, beats, and composition',
    legacyToolIds: [
      'music',
      'metronome',
      'tuner',
      'chord-finder',
      'composition-studio',
      'beat-maker',
    ],
  },
  {
    id: 'security-network',
    title: 'Networking & Security',
    description: 'Passwords, SSL certificates, DNS, subnets, and IP lookup',
    legacyToolIds: [
      'password-generator',
      'net-ssl-viewer',
      'net-dns-lookup',
      'net-subnet',
      'ip-lookup',
      'cert-decoder',
    ],
  },
  {
    id: 'legal',
    title: 'Law & Compliance',
    description: 'Case digests, document analysis, research, and PDF bundles',
    legacyToolIds: [
      'legal-document-analyzer',
      'case-digest',
      'case-comparator',
      'legal-research',
      'legal-pdf',
    ],
  },
  {
    id: 'everyday',
    title: 'Everyday Utilities',
    description: 'Calendar, timers, maps, weather, automations, and file drop',
    legacyToolIds: [
      'calendar',
      'timer',
      'interactive-map',
      'weather-forecast',
      'automations',
      'file-drop',
    ],
  },
] as const;

export interface ResolvedProfileRecommendation {
  profile: OnboardingProfileDef;
  listings: MarketplaceListing[];
}

export function resolveOnboardingRecommendations(
  profileIds: readonly string[],
  marketplace: MarketplaceService,
  opts: { mobile?: boolean; signedIn?: boolean } = {},
): {
  grouped: ResolvedProfileRecommendation[];
  uniqueListings: MarketplaceListing[];
} {
  const selectedSet = new Set(profileIds);
  const seenAppIds = new Set<string>();
  const grouped: ResolvedProfileRecommendation[] = [];
  const uniqueListings: MarketplaceListing[] = [];

  for (const profile of ONBOARDING_PROFILES) {
    if (!selectedSet.has(profile.id)) continue;
    const listings: MarketplaceListing[] = [];
    for (const legacyId of profile.legacyToolIds) {
      const appId = getRebirthAppIdForLegacyTool(legacyId);
      if (
        !isLegacyToolListedInDirectory(legacyId, {
          mobile: opts.mobile,
          signedIn: opts.signedIn,
        })
      ) {
        continue;
      }
      const listing = marketplace.get(appId);
      if (!listing) continue;
      listings.push(listing);
      if (!seenAppIds.has(appId)) {
        seenAppIds.add(appId);
        uniqueListings.push(listing);
      }
    }
    if (listings.length > 0) {
      grouped.push({ profile, listings });
    }
  }

  return { grouped, uniqueListings };
}
