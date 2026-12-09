import { music, SERVICE_LABEL } from './service.js';

const LABEL = { playlists: 'Playlist', albums: 'Saved album', songs: 'Liked song', recent: 'Recently played' };
const ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.6"><path d="M9 18V5l11-2v13"/><circle cx="6" cy="18" r="3"/><circle cx="17" cy="16" r="3"/></svg>';

export async function searchMusicLibraryRows(query, { service = music(), openItem = item => import('./popup.js').then(m => m.openMusicPopup({ item })) } = {}) {
  if (!query.trim()) return [];
  const items = await service.searchLibraries(query, { limit: 8 });
  return items.map(item => ({
    key: `music:${item.provider}:${item.kind}:${item.id}`,
    group: 'Music', title: item.title,
    hint: [item.artist, LABEL[item.section] || item.kind, SERVICE_LABEL[item.provider]].filter(Boolean).join(' · '),
    icon: ICON,
    go: () => openItem(item),
    play: item.kind === 'track' ? () => service.play(item) : null,
  }));
}
