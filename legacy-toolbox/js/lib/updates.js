/* ============================================================
   TOOLBOX — Release Notes & Update History
   Single source of truth for Vite's version.json manifest, the live
   "Update Toolbox" prompt, and Preferences → Update History.
   ============================================================ */

export const UPDATES = [
  {
    id: '2026-12-hubs-and-updates',
    version: '2026.12',
    date: '2026-12-05',
    title: 'Unified workspaces and update notes',
    summary: 'Overlapping tools are grouped into focused hubs, and updates now explain what changed.',
    highlights: [
      'Combined related tools into single hubs across Law, Music, Audio, Data, Security, Business, Design, and Networking.',
      'Introduced Legal Workbench for contract analysis, case digests, comparisons, research, and PDF bundles.',
      'Folded Beat Maker and Instruments into Composition Studio, and Chord Finder and Ear Training into Music Theory Library.',
      'Update prompts now show what’s new, with a full Update History inside Settings.',
    ],
  },
  {
    id: '2026-11-plans-and-widgets',
    version: '2026.11.2',
    date: '2026-11-29',
    title: 'Subscription plans and Home widgets',
    summary: 'Flexible plans for expanded Assistant usage and storage, plus customizable Home widgets.',
    highlights: [
      'Added Toolbox plans with monthly or yearly billing and account-backed storage and Assistant allowances.',
      'Replaced static Home shortcuts with resizable glass widgets for Notes, Coming up, Recent work, and Mind.',
      'Search now learns which tools you pick most often and ranks tools ahead of generic suggestions.',
      'Mind cleans up and confirms entries before saving them.',
    ],
  },
  {
    id: '2026-11-voice-and-study',
    version: '2026.11.1',
    date: '2026-11-21',
    title: 'Voice for Assistant and Study',
    summary: 'Natural spoken replies, voice input, and adaptive learning in Study.',
    highlights: [
      'Added natural British and American voices with Read aloud on Assistant and Study replies.',
      'Added voice input with automatic pause detection so you can speak naturally.',
      'Upgraded Study with adaptive learning profiles, diagnostic pacing, and multi-format practice questions.',
    ],
  },
  {
    id: '2026-10-viewer-and-music',
    version: '2026.10',
    date: '2026-10-16',
    title: 'In-place file editing, Music, and Passkeys',
    summary: 'Edit files directly in the viewer, listen while you work, and sign in with passkeys.',
    highlights: [
      'Edit photos, PDFs, audio, and video inside the full-screen File Viewer without extra downloads.',
      'Added desktop-style file management with Offline and Online storage, quick previews, and archive actions.',
      'Connected Spotify and YouTube Music with a persistent mini player across tools.',
      'Added passkey sign-in and floating glass menus that adapt contrast to what is behind them.',
    ],
  },
];

export const latestUpdate = () => UPDATES[0];

/** Validate an untrusted release payload from /version.json. */
export function normalizeRelease(raw) {
  if (!raw || typeof raw !== 'object') return null;
  const str = (v) => (typeof v === 'string' ? v.trim() : '');
  const id = str(raw.id);
  const version = str(raw.version);
  const date = str(raw.date);
  const title = str(raw.title);
  const summary = str(raw.summary);
  const highlights = Array.isArray(raw.highlights)
    ? raw.highlights.map(str).filter(Boolean).slice(0, 8)
    : [];
  if (!title && !highlights.length) return null;
  return { id, version, date, title, summary, highlights };
}

const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Format YYYY-MM-DD in UTC as e.g. "5 Dec 2026", falling back safely if malformed. */
export function formatUpdateDate(isoDate) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(isoDate || '').trim());
  if (!m) return String(isoDate || '');
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  const dt = new Date(Date.UTC(y, mo - 1, d));
  if (dt.getUTCFullYear() !== y || dt.getUTCMonth() !== mo - 1 || dt.getUTCDate() !== d) {
    return String(isoDate || '');
  }
  return `${d} ${MONTHS[mo - 1]} ${y}`;
}
