/* ============================================================
   TOOLBOX — Assistant tools for Music

   The Assistant plays the person's music through the service they
   chose in Music (YouTube Music, Spotify or Apple Music), or
   30-second previews before they connect one:
     music_play         a song, album or playlist by name, or
                        "something" from their library
     music_control      pause, resume, next, previous, volume, seek
     music_now_playing  what is playing
     music_search       find without playing (to offer choices)
     music_my_library   list their playlists, albums, liked songs,
                        history (only after they allow it)

   Their library is private: the Assistant reads it only when
   Preferences → Tools → Music → "Let the Assistant use my library"
   is on. Playing from the catalogue needs no such permission.
   ============================================================ */

import { registerToolPack } from './tool-packs.js';

const service = async () => (await import('../music/service.js')).music();
const LABEL = { youtube: 'YouTube Music', spotify: 'Spotify', apple: 'Apple Music', preview: 'Previews' };
const KIND = { track: 'song', album: 'album', playlist: 'playlist' };

const compact = (i) => i && ({ provider: i.provider, kind: i.kind, id: i.id, uri: i.uri, title: i.title, artist: i.artist, album: i.album || undefined, artwork: i.artwork, count: i.count, library: i.library || undefined, preview: i.preview || undefined });
const describe = (i) => `${i.title}${i.artist ? ` by ${i.artist}` : ''}`;

export const MUSIC_DECLARATIONS = [
  {
    name: 'music_play',
    description: 'Plays music for the person through their connected service (YouTube Music, Spotify or Apple Music), or 30-second previews if none is connected. Give a query for a specific song, album, playlist or artist ("Danse Macabre Saint-Saëns", "Abbey Road", "my workout playlist"). Leave query empty for "play some music": it picks from their library (needs their library permission). Use kind when they name one (song, album, playlist), and source "library" for "my …" requests.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string', description: 'What to play: title and artist or composer; empty to pick something for them.' },
        kind: { type: 'string', enum: ['any', 'track', 'album', 'playlist'], description: 'track = a song. Default any.' },
        source: { type: 'string', enum: ['auto', 'catalog', 'library'], description: 'library = their own playlists/albums/liked songs ("my playlist …"); catalog = the whole service; auto (default) tries their library first when allowed.' },
        service: { type: 'string', enum: ['youtube', 'spotify', 'apple'], description: 'Only when they name a service ("on Spotify").' },
      },
    },
  },
  {
    name: 'music_control',
    description: 'Controls what is playing in Music: pause, resume, next, previous, volume (value 0–1) or seek (value in seconds).',
    parameters: {
      type: 'object',
      properties: {
        action: { type: 'string', enum: ['pause', 'resume', 'next', 'previous', 'volume', 'seek'] },
        value: { type: 'number', description: 'Volume 0–1, or seek position in seconds.' },
      },
      required: ['action'],
    },
  },
  {
    name: 'music_now_playing',
    description: 'Says what song is playing in Music, on which service, and whether it is paused.',
    parameters: { type: 'object', properties: {} },
  },
  {
    name: 'music_search',
    description: 'Searches the music service without playing, to offer the person choices (e.g. several recordings of a classical piece). Each result can then be played with music_play.',
    parameters: {
      type: 'object',
      properties: {
        query: { type: 'string' },
        kind: { type: 'string', enum: ['any', 'track', 'album', 'playlist'] },
        limit: { type: 'number', description: 'Up to 10 (default 6).' },
      },
      required: ['query'],
    },
  },
  {
    name: 'music_my_library',
    description: 'Lists the person\'s own playlists, saved albums, liked songs or recently played on their connected service. Needs their library permission.',
    parameters: {
      type: 'object',
      properties: { kind: { type: 'string', enum: ['playlists', 'albums', 'songs', 'recent'], description: 'songs = liked/saved songs.' } },
      required: ['kind'],
    },
  },
];

function failure(error) {
  const code = error?.code || '';
  const result = { status: 'error', success: false, code, message: error?.message || 'Music did not answer.' };
  if (code === 'library_consent') return { ...result, renderer: 'music-consent', type: 'music-consent', message: `${result.message} Ask them; the card has an Allow button.` };
  if (['no_service', 'not_connected', 'reauth', 'unconfigured', 'premium', 'no_device', 'signin'].includes(code)) return { ...result, renderer: 'music-connect', type: 'music-connect', link: '#music' };
  return result;
}

async function execute(name, args = {}) {
  const prefs = await import('../tool-settings.js').then(m => m.getToolSettings('music')).catch(() => ({}));
  if (prefs.assistantPlay === false && name !== 'music_now_playing') {
    return { status: 'error', success: false, code: 'disabled', message: 'They turned off "Let the Assistant play music" in Preferences → Tools → Music. Tell them where to turn it back on.' };
  }
  if (name === 'music_my_library' && prefs.assistantLibrary !== true) return failure(Object.assign(new Error('They have not allowed the Assistant to use their music library.'), { code: 'library_consent' }));
  let svc;
  try { svc = await service(); } catch { return { status: 'error', success: false, message: 'Music is not available here.' }; }
  try {
    if (name === 'music_play') {
      const kind = ['track', 'album', 'playlist'].includes(args.kind) ? args.kind : 'any';
      const source = ['catalog', 'library'].includes(args.source) ? args.source : 'auto';
      const r = await svc.request({ query: args.query || '', kind, source, service: ['youtube', 'spotify', 'apple'].includes(args.service) ? args.service : undefined });
      const label = LABEL[r.service];
      const what = r.queued ? `${r.queued} songs from their library, starting with ${describe(r.item)}` : `the ${KIND[r.item.kind]} ${describe(r.item)}`;
      return {
        status: 'success', type: 'music-player', renderer: 'music-player',
        service: r.service, from: r.from, item: compact(r.item), alternatives: (r.alternatives || []).map(compact),
        message: `Playing ${what} on ${label}${r.from === 'library' ? ' (from their library)' : ''}.${r.service === 'preview' ? ' This is a 30-second preview: no music service is connected, so suggest connecting one in Music for whole songs.' : ''}${r.instead ? ` ${LABEL[r.instead]} could not play, so ${label} was used.` : ''}${r.alternatives?.length ? ' Other matches are on the card if this is the wrong one.' : ''}`,
      };
    }
    if (name === 'music_control') {
      const action = String(args.action || 'pause');
      const now = await svc.control(action, args.value);
      const verb = { pause: 'Paused', resume: 'Resumed', next: 'Skipped to the next song', previous: 'Went back', volume: `Volume set to ${Math.round(Math.max(0, Math.min(1, Number(args.value) || 0)) * 100)}%`, seek: `Moved to ${Math.round(Number(args.value) || 0)}s` }[action] || 'Done';
      return { status: 'success', type: 'music-control', action, message: `${verb}${now.item ? ` (${describe(now.item)})` : ''}.` };
    }
    if (name === 'music_now_playing') {
      const now = svc.now();
      if (!now.provider || !now.item) return { status: 'success', type: 'music-now', playing: false, message: 'Nothing is playing in Music.' };
      return { status: 'success', type: 'music-player', renderer: 'music-player', service: now.provider, item: compact(now.item), playing: now.playing, message: `${now.playing ? 'Playing' : 'Paused'}: ${describe(now.item)} on ${LABEL[now.provider]}.` };
    }
    if (name === 'music_search') {
      const limit = Math.min(10, Math.max(1, Math.round(Number(args.limit) || 6)));
      const kind = ['track', 'album', 'playlist'].includes(args.kind) ? args.kind : 'any';
      const { service: id, items } = await svc.search(String(args.query || ''), { kind, limit });
      const list = items.slice(0, limit).map(compact);
      return { status: 'success', type: 'music-list', renderer: 'music-list', service: id, title: `"${args.query}"`, items: list, message: list.length ? `${list.length} results on ${LABEL[id]}: ${list.map((i, n) => `${n + 1}. ${KIND[i.kind]} ${describe(i)}`).join('; ')}.` : `Nothing on ${LABEL[id]} matched "${args.query}".` };
    }
    if (name === 'music_my_library') {
      const kind = ['playlists', 'albums', 'songs', 'recent'].includes(args.kind) ? args.kind : 'playlists';
      const { service: id, items } = await svc.library(kind);
      const list = items.slice(0, 30).map(compact);
      const noun = { playlists: 'playlists', albums: 'saved albums', songs: 'liked songs', recent: 'recently played songs' }[kind];
      return { status: 'success', type: 'music-list', renderer: 'music-list', service: id, title: `Your ${noun}`, items: list, message: list.length ? `${items.length} ${noun} on ${LABEL[id]}${items.length > 30 ? ' (first 30 listed)' : ''}: ${list.map(i => describe(i)).join('; ')}.` : `No ${noun} on ${LABEL[id]}${id === 'youtube' && kind === 'albums' ? ' (YouTube does not share saved albums)' : ''}.` };
    }
  } catch (error) {
    return failure(error);
  }
  return undefined;
}

registerToolPack({
  id: 'music-player',
  declarations: MUSIC_DECLARATIONS,
  execute,
  groups: {
    listening: {
      label: 'Listening: play songs, albums and playlists on their YouTube Music, Spotify or Apple Music; pause, skip, what is playing, their playlists',
      tools: MUSIC_DECLARATIONS.map(d => d.name),
      match: /\b(play|playing|put on|queue|listen(ing)? to|song|songs|track|album|albums|playlists?|music|pause|resume|skip|next (song|track)|previous (song|track)|what'?s playing|now playing|turn (it )?(up|down)|volume|spotify|apple music|youtube music|yt music|liked songs|artist|band|singer|composer|symphony|concerto|sonata)\b/i,
    },
  },
});

export { execute as executeMusicTool };
