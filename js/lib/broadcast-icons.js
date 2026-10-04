/* ============================================================
   TOOLBOX — Newsletter icons

   The owner picks one when writing a newsletter (Toolbox Admin →
   Newsletter); it shows beside it in everyone's notifications. The
   database accepts only these ids (supabase/admin.sql).
   ============================================================ */

export const BROADCAST_ICONS = {
  megaphone: { label: 'Announcement', path: '<path d="M4 10v4a1 1 0 0 0 1 1h2l5 4V5L7 9H5a1 1 0 0 0-1 1z"/><path d="M16 9a4 4 0 0 1 0 6M18.5 6.5a7.5 7.5 0 0 1 0 11"/>' },
  sparkle: { label: 'New feature', path: '<path d="M12 3l1.8 5.2L19 10l-5.2 1.8L12 17l-1.8-5.2L5 10l5.2-1.8z"/><path d="M19 15l.8 2.2L22 18l-2.2.8L19 21l-.8-2.2L16 18l2.2-.8z"/>' },
  rocket: { label: 'Launch', path: '<path d="M5 15c-1.5 1.5-2 5-2 5s3.5-.5 5-2"/><path d="M14.5 4.5C17 2 21 3 21 3s1 4-1.5 6.5L13 16l-5-5z"/><path d="M8 11l-3-1 3-3h4M13 16l1 3 3-3v-4"/><circle cx="16" cy="8" r="1.4"/>' },
  gift: { label: 'Gift', path: '<rect x="3" y="8" width="18" height="4" rx="1"/><path d="M5 12v8h14v-8M12 8v12"/><path d="M12 8C10 4 6.5 4.5 7 7c.3 1 2 1 5 1zM12 8c2-4 5.5-3.5 5-1-.3 1-2 1-5 1z"/>' },
  wrench: { label: 'Fix', path: '<path d="M14.7 6.3a4 4 0 0 0-5.4 5.2L3.5 17.3a1.8 1.8 0 0 0 2.5 2.5l5.8-5.8a4 4 0 0 0 5.2-5.4l-2.4 2.4-2.2-.5-.5-2.2z"/>' },
  star: { label: 'Highlight', path: '<path d="M12 3.5l2.6 5.3 5.9.9-4.3 4.1 1 5.8-5.2-2.7-5.2 2.7 1-5.8-4.3-4.1 5.9-.9z"/>' },
  heart: { label: 'Thanks', path: '<path d="M12 20s-7-4.4-7-10a4 4 0 0 1 7-2.6A4 4 0 0 1 19 10c0 5.6-7 10-7 10z"/>' },
  info: { label: 'Info', path: '<circle cx="12" cy="12" r="9"/><path d="M12 11v5M12 7.5v.5"/>' },
  alert: { label: 'Important', path: '<path d="M12 4l9 16H3z"/><path d="M12 10v4M12 17v.5"/>' },
  calendar: { label: 'Event', path: '<rect x="3.5" y="5" width="17" height="15" rx="2"/><path d="M3.5 10h17M8 3v4M16 3v4"/>' },
  book: { label: 'Guide', path: '<path d="M4 5.5A2.5 2.5 0 0 1 6.5 3H20v15H6.5A2.5 2.5 0 0 0 4 20.5z"/><path d="M4 20.5A2.5 2.5 0 0 0 6.5 21H20"/>' },
  shield: { label: 'Security', path: '<path d="M12 3l7 3v6c0 4.5-3 7.7-7 9-4-1.3-7-4.5-7-9V6z"/><path d="M9 12l2 2 4-4"/>' },
  bolt: { label: 'Faster', path: '<path d="M13 2L4 14h7l-1 8 9-12h-7z"/>' },
  music: { label: 'Music', path: '<path d="M9 18V5l11-2v13"/><circle cx="6.5" cy="18" r="2.5"/><circle cx="17.5" cy="16" r="2.5"/>' },
  party: { label: 'Celebrate', path: '<path d="M4 20l5-14 9 9z"/><path d="M14 4v2M19 9h2M16.5 6.5L18 5M12 9c1-2 3-2 3-2"/>' },
  coffee: { label: 'Casual note', path: '<path d="M4 9h13v5a5 5 0 0 1-5 5H9a5 5 0 0 1-5-5z"/><path d="M17 10h1.5a2.5 2.5 0 0 1 0 5H17M8 3v3M12 3v3"/>' },
};

export const iconId = (id) => (Object.prototype.hasOwnProperty.call(BROADCAST_ICONS, id) ? id : 'megaphone');

export function broadcastIconSvg(id, size = 18) {
  return `<svg viewBox="0 0 24 24" width="${size}" height="${size}" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${BROADCAST_ICONS[iconId(id)].path}</svg>`;
}
