/* ============================================================
   Toolbox Music API — /api/music/*

   Spotify signs in inside the browser (PKCE); the server keeps no
   tokens for it and only says whether it is set up:
     GET  config                 which services this deployment offers

   YouTube Music has no public API, so it runs on the YouTube Data
   API: the person's own playlists and liked songs with their consent
   (youtube.force-ssl for library editing), and the official embedded player. Tokens are
   encrypted like Mail's and kept in public.music_accounts:
     GET  youtube/status         connected account, and the Google
                                 address the Toolbox account signed in with
     GET  youtube/oauth/init     consent URL for the popup
     GET  youtube/oauth/callback Google redirect → postMessage to opener
     POST youtube/disconnect     revoke and forget
     GET  youtube/search         q, type (track|album|playlist), limit
                                 (signed out too, through the API key)
     GET  youtube/library        kind (playlists|liked), pageToken
     GET  youtube/playlist       id: the tracks of a playlist or album
   ============================================================ */

import crypto from 'node:crypto';
import fs from 'node:fs';
import path from 'node:path';
import { encryptTokens, decryptTokens, encodeMailState, decodeMailState } from './server-mail.js';
import { isAllowedRequestOrigin, isLocalDevelopmentRequest, sessionCacheKey } from './server-security.js';
import { isTestAccountEmail } from './server-lib/account-policy.js';

const YT = 'https://www.googleapis.com/youtube/v3';
const GOOGLE_TOKEN_URL = 'https://oauth2.googleapis.com/token';
export const YOUTUBE_SCOPE = 'https://www.googleapis.com/auth/youtube.force-ssl openid email';
const CALLBACK_PATH = '/api/music/youtube/oauth/callback';
const NONCE_COOKIE = 'toolbox_music_nonce';

class MusicError extends Error {
  constructor(message, status = 500, code = '') { super(message); this.status = status; this.code = code; }
}

const clean = (s, max = 300) => String(s ?? '').replace(/[\u0000-\u001f]/g, ' ').trim().slice(0, max);
/** "Camille Saint-Saëns - Topic" is YouTube Music's channel for an artist's catalogue. */
const artistOf = (channel) => clean(channel).replace(/\s+-\s+Topic$/i, '');
const thumb = (t = {}) => t.medium?.url || t.high?.url || t.default?.url || '';
/** YouTube Music albums are playlists whose ids start OLAK5uy_. */
export const isAlbumId = (id) => /^OLAK5uy_/.test(String(id || ''));

export function mapVideo(v) {
  // playlistItems.id identifies the playlist entry, not the video it contains.
  const id = v.snippet?.resourceId?.videoId || v.contentDetails?.videoId || (typeof v.id === 'string' ? v.id : v.id?.videoId);
  if (!id || !/^[\w-]{6,20}$/.test(id)) return null;
  const s = v.snippet || {};
  return {
    provider: 'youtube', kind: 'track', id, uri: `youtube:video:${id}`,
    title: clean(s.title), artist: artistOf(s.videoOwnerChannelTitle || s.channelTitle), album: '',
    artwork: thumb(s.thumbnails), topic: /\s-\sTopic$/i.test(s.videoOwnerChannelTitle || s.channelTitle || ''),
  };
}

export function mapPlaylist(p) {
  const id = typeof p.id === 'string' ? p.id : p.id?.playlistId;
  if (!id || !/^[\w-]{10,64}$/.test(id)) return null;
  const s = p.snippet || {};
  const album = isAlbumId(id);
  return {
    provider: 'youtube', kind: album ? 'album' : 'playlist', id, uri: `youtube:playlist:${id}`,
    title: clean(s.title).replace(/^Album\s+-\s+/i, ''), artist: artistOf(s.channelTitle), artwork: thumb(s.thumbnails),
    count: Number(p.contentDetails?.itemCount) || undefined,
  };
}

/** Songs from the artist's own YouTube Music channel come before covers and lyric videos. */
export function rankTracks(items) {
  return items.map((item, i) => ({ item, i })).sort((a, b) => (b.item.topic - a.item.topic) || (a.i - b.i)).map(x => x.item);
}

/* ---------------- account store ---------------- */

const aadFor = (userId) => `music:${userId}:youtube`;

function makeStore(env, fetcher) {
  const rest = () => {
    const url = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
    return url && env.SUPABASE_SERVICE_ROLE_KEY ? { url, key: env.SUPABASE_SERVICE_ROLE_KEY } : null;
  };
  const file = () => path.join(process.cwd(), '.toolbox-music-accounts.json');
  const readFile = () => { try { return JSON.parse(fs.readFileSync(file(), 'utf8')); } catch { return {}; } };
  const writeFile = (data) => fs.writeFileSync(file(), JSON.stringify(data, null, 2), { mode: 0o600 });
  async function sb(query, { method = 'GET', body, prefer } = {}) {
    const { url, key } = rest();
    const res = await fetcher(`${url}/rest/v1/${query}`, {
      method, headers: { apikey: key, Authorization: `Bearer ${key}`, 'Content-Type': 'application/json', ...(prefer ? { Prefer: prefer } : {}) },
      ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(15000),
    });
    if (!res.ok) throw new MusicError('Music account storage is unavailable. Run supabase/music_accounts.sql.', 503);
    return res.status === 204 ? null : res.json().catch(() => null);
  }
  const fileAllowed = () => env.NODE_ENV !== 'production';
  const unseal = (userId, row) => {
    try { return { email: row.email, tokens: decryptTokens(row.token_blob, aadFor(userId)) }; }
    catch { return null; }   // unreadable after a secret change: treated as not connected
  };
  return {
    async get(userId) {
      if (rest()) { const rows = await sb(`music_accounts?user_id=eq.${encodeURIComponent(userId)}&provider=eq.youtube&select=email,token_blob`); return rows?.[0] ? unseal(userId, rows[0]) : null; }
      if (!fileAllowed()) throw new MusicError('Music account storage is not configured.', 503);
      const row = readFile()[userId];
      return row ? unseal(userId, row) : null;
    },
    async put(userId, account) {
      const row = { email: account.email, token_blob: encryptTokens(account.tokens, aadFor(userId)) };
      if (rest()) { await sb('music_accounts?on_conflict=user_id,provider', { method: 'POST', prefer: 'resolution=merge-duplicates,return=minimal', body: [{ user_id: userId, provider: 'youtube', ...row, updated_at: new Date().toISOString() }] }); return; }
      if (!fileAllowed()) throw new MusicError('Music account storage is not configured.', 503);
      const all = readFile(); all[userId] = row; writeFile(all);
    },
    async remove(userId) {
      if (rest()) { await sb(`music_accounts?user_id=eq.${encodeURIComponent(userId)}&provider=eq.youtube`, { method: 'DELETE', prefer: 'return=minimal' }); return; }
      if (!fileAllowed()) return;
      const all = readFile(); delete all[userId]; writeFile(all);
    },
  };
}

/* ---------------- service ---------------- */

export function createMusicService({ env = process.env, fetcher = (...a) => fetch(...a), store, now = Date.now } = {}) {
  store ||= makeStore(env, fetcher);
  const googleReady = () => Boolean(env.GOOGLE_CLIENT_ID && env.GOOGLE_CLIENT_SECRET);
  const stateSecret = () => env.MUSIC_OAUTH_STATE_SECRET || env.MAIL_OAUTH_STATE_SECRET || env.GOOGLE_CLIENT_SECRET || '';

  /* Signed-in Toolbox user, with the Google address they signed in with (if any). */
  const authCache = new Map();
  async function userOf(request) {
    const url = (env.SUPABASE_URL || env.VITE_SUPABASE_URL || '').replace(/\/$/, '');
    const key = env.SUPABASE_ANON_KEY || env.VITE_SUPABASE_ANON_KEY || env.SUPABASE_SERVICE_ROLE_KEY;
    const authorization = String(request.headers.authorization || '');
    if (!url || !key || !/^Bearer [\w.-]+$/.test(authorization)) return null;
    const cacheKey = sessionCacheKey(authorization);
    const hit = authCache.get(cacheKey);
    if (hit && hit.until > now()) return hit.user;
    const res = await fetcher(`${url}/auth/v1/user`, { headers: { apikey: key, Authorization: authorization }, signal: AbortSignal.timeout(12000) });
    if (!res.ok) return null;
    const who = await res.json().catch(() => null);
    if (!who?.id || isTestAccountEmail(who.email)) return null;
    const google = (who.identities || []).find(i => i.provider === 'google');
    const user = {
      id: String(who.id), email: String(who.email || '').toLowerCase(),
      googleEmail: String(google?.identity_data?.email || (who.app_metadata?.provider === 'google' ? who.email : '') || '').toLowerCase() || null,
    };
    if (authCache.size > 500) authCache.clear();
    authCache.set(cacheKey, { user, until: now() + 60_000 });
    return user;
  }

  /* -------- YouTube tokens -------- */
  const refreshing = new Map();
  async function refresh(userId, account) {
    if (refreshing.has(userId)) return refreshing.get(userId);
    const job = (async () => {
      if (!account.tokens.refresh_token) throw new MusicError('YouTube Music access expired. Connect it again.', 401, 'reauth');
      const res = await fetcher(GOOGLE_TOKEN_URL, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, refresh_token: account.tokens.refresh_token, grant_type: 'refresh_token' }),
        signal: AbortSignal.timeout(15000),
      });
      const data = await res.json().catch(() => ({}));
      if (!res.ok || !data.access_token) throw new MusicError('YouTube Music access was revoked or expired. Connect it again.', 401, 'reauth');
      account.tokens = { ...account.tokens, access_token: data.access_token, refresh_token: data.refresh_token || account.tokens.refresh_token, expires_at: now() + Number(data.expires_in || 3600) * 1000 };
      await store.put(userId, account);
      return account;
    })();
    refreshing.set(userId, job);
    try { return await job; } finally { refreshing.delete(userId); }
  }

  async function youtube(pathAndQuery, { userId, account } = {}, { method = 'GET', body } = {}) {
    const call = async (retried) => {
      const url = new URL(`${YT}/${pathAndQuery}`);
      const headers = {};
      if (account) {
        if (!account.tokens.access_token || account.tokens.expires_at < now() + 60_000) await refresh(userId, account);
        headers.Authorization = `Bearer ${account.tokens.access_token}`;
      } else if (env.YOUTUBE_API_KEY) url.searchParams.set('key', env.YOUTUBE_API_KEY);
      else throw new MusicError('YouTube Music search is not set up on this deployment.', 503, 'unconfigured');
      if (body) headers['Content-Type'] = 'application/json';
      const res = await fetcher(url.href, { method, headers, ...(body ? { body: JSON.stringify(body) } : {}), signal: AbortSignal.timeout(15000), redirect: 'error' });
      if (res.status === 401 && account && !retried) { account.tokens.expires_at = 0; return call(true); }
      const data = await res.json().catch(() => ({}));
      if (!res.ok) {
        const reason = data.error?.errors?.[0]?.reason || '';
        if (res.status === 403 && /quota/i.test(reason)) throw new MusicError('YouTube Music has reached today\'s search limit. Try again tomorrow.', 429, 'quota');
        if (res.status === 401) throw new MusicError('YouTube Music access expired. Connect it again.', 401, 'reauth');
        if (res.status === 403 && method !== 'GET') throw new MusicError('YouTube did not allow this library change. Reconnect in Settings → Music and allow library editing.', 403, 'scope');
        throw new MusicError('YouTube did not answer. Try again in a moment.', 502);
      }
      return data;
    };
    return call(false);
  }

  /* Searches cost 100 of the project's 10,000 daily quota units, so answers are shared for a while. */
  const searchCache = new Map();
  const SEARCH_TTL = 6 * 3600_000;
  async function search({ q, type = 'track', limit = 10 }, auth = {}) {
    q = clean(q, 200);
    if (!q) throw new MusicError('Say what to search for.', 400);
    limit = Math.min(25, Math.max(1, Math.round(Number(limit) || 10)));
    type = ['track', 'album', 'playlist'].includes(type) ? type : 'track';
    const key = `${type}\n${q.toLowerCase()}\n${limit}`;
    const hit = searchCache.get(key);
    if (hit && hit.until > now()) return hit.items;
    const params = new URLSearchParams({ part: 'snippet', q: type === 'album' ? `${q} album` : q, maxResults: String(type === 'track' ? limit : 25), safeSearch: 'none' });
    if (type === 'track') { params.set('type', 'video'); params.set('videoCategoryId', '10'); }
    else params.set('type', 'playlist');
    const data = await youtube(`search?${params}`, auth);
    let items;
    if (type === 'track') items = rankTracks((data.items || []).map(mapVideo).filter(Boolean)).slice(0, limit);
    else {
      const lists = (data.items || []).map(mapPlaylist).filter(Boolean);
      items = (type === 'album' ? [...lists.filter(p => p.kind === 'album'), ...lists.filter(p => p.kind !== 'album')] : lists).slice(0, limit);
    }
    if (searchCache.size > 500) searchCache.delete(searchCache.keys().next().value);
    searchCache.set(key, { items, until: now() + SEARCH_TTL });
    return items;
  }

  async function library(userId, account, { kind = 'playlists', pageToken = '' } = {}) {
    const page = /^[\w-]{0,200}$/.test(pageToken) && pageToken ? { pageToken } : {};
    if (kind === 'liked') {
      const data = await youtube(`videos?${new URLSearchParams({ part: 'snippet', myRating: 'like', maxResults: '50', ...page })}`, { userId, account });
      // Likes from YouTube Music and YouTube share one list; only music is kept.
      const items = (data.items || []).filter(v => !v.snippet?.categoryId || v.snippet.categoryId === '10').map(mapVideo).filter(Boolean);
      return { items, nextPageToken: data.nextPageToken || null };
    }
    const data = await youtube(`playlists?${new URLSearchParams({ part: 'snippet,contentDetails', mine: 'true', maxResults: '50', ...page })}`, { userId, account });
    return { items: (data.items || []).map(mapPlaylist).filter(Boolean).map(item => ({ ...item, owned: true })), nextPageToken: data.nextPageToken || null };
  }

  async function addToPlaylist(userId, account, { id, videoId }) {
    if (!/^[\w-]{10,64}$/.test(String(id || '')) || !/^[\w-]{11}$/.test(String(videoId || ''))) throw new MusicError('Choose a valid playlist and song.', 400);
    if (!String(account.tokens.scope || '').split(' ').includes('https://www.googleapis.com/auth/youtube.force-ssl')) throw new MusicError('Reconnect YouTube Music in Settings → Music to allow playlist changes.', 403, 'scope');
    await youtube('playlistItems?part=snippet', { userId, account }, { method: 'POST', body: { snippet: { playlistId: id, resourceId: { kind: 'youtube#video', videoId } } } });
    return { provider: 'youtube', kind: 'playlist', id };
  }

  async function setLibrary(userId, account, { id, kind, title, saved }) {
    if (!['track', 'album', 'playlist'].includes(kind) || typeof saved !== 'boolean' || !/^[\w-]{6,64}$/.test(String(id || ''))) throw new MusicError('That library change is not valid.', 400);
    if (!String(account.tokens.scope || '').split(' ').includes('https://www.googleapis.com/auth/youtube.force-ssl')) throw new MusicError('Reconnect YouTube Music in Settings → Music to allow library changes.', 403, 'scope');
    const auth = { userId, account };
    if (kind === 'track') {
      await youtube(`videos/rate?${new URLSearchParams({ id, rating: saved ? 'like' : 'none' })}`, auth, { method: 'POST' });
      return { provider: 'youtube', kind, id, library: saved };
    }
    if (!saved) {
      // YouTube enforces ownership; this removes the person's playlist, never a video.
      await youtube(`playlists?${new URLSearchParams({ id })}`, auth, { method: 'DELETE' });
      return { provider: 'youtube', kind, id, library: false };
    }
    // YouTube has no saved-album/follow-playlist endpoint. Copy its songs to a private playlist.
    const tracks = [], pages = new Set();
    let page = '';
    do {
      pages.add(page);
      const batch = await playlist(id, auth, page);
      tracks.push(...batch.items); page = batch.nextPageToken;
      if (tracks.length > 200) throw new MusicError('This list is too large to copy here. Open it in YouTube Music.', 400);
    } while (page && !pages.has(page));
    if (!tracks.length) throw new MusicError('This list has no songs to copy.', 400);
    const created = await youtube('playlists?part=snippet,status', auth, { method: 'POST', body: { snippet: { title: clean(title, 150) || 'Music from Toolbox' }, status: { privacyStatus: 'private' } } });
    try {
      for (const track of tracks) await youtube('playlistItems?part=snippet', auth, { method: 'POST', body: { snippet: { playlistId: created.id, resourceId: { kind: 'youtube#video', videoId: track.id } } } });
    } catch (error) {
      try { await youtube(`playlists?${new URLSearchParams({ id: created.id })}`, auth, { method: 'DELETE' }); }
      catch { throw new MusicError('Some songs were copied, but YouTube could not finish or remove the partial playlist. Check your playlists in YouTube Music before trying again.', 502, 'partial_copy'); }
      throw error;
    }
    return { ...mapPlaylist(created), library: true, owned: true };
  }

  async function playlist(id, auth = {}, pageToken = '') {
    if (!/^[\w-]{10,64}$/.test(String(id || ''))) throw new MusicError('That playlist address is not valid.', 400);
    const page = /^[\w-]{1,200}$/.test(pageToken) ? { pageToken } : {};
    const data = await youtube(`playlistItems?${new URLSearchParams({ part: 'snippet,contentDetails', playlistId: id, maxResults: '50', ...page })}`, auth);
    return { items: (data.items || []).map(mapVideo).filter(Boolean).filter(t => t.title !== 'Private video' && t.title !== 'Deleted video'), nextPageToken: data.nextPageToken || null };
  }

  /* -------- OAuth -------- */
  function callbackUrl(request) {
    if (env.YOUTUBE_REDIRECT_URI) return env.YOUTUBE_REDIRECT_URI;
    if (!isLocalDevelopmentRequest(request)) throw new MusicError('Set YOUTUBE_REDIRECT_URI for this deployment.', 503);
    return `http://${request.headers.host}${CALLBACK_PATH}`;
  }

  async function oauthInit(request, response, url, user) {
    if (!googleReady() || !stateSecret()) throw new MusicError('YouTube Music sign-in is not set up on this deployment.', 503, 'unconfigured');
    const origin = url.searchParams.get('origin') || request.headers.origin || '';
    if (!isAllowedRequestOrigin(origin, request)) throw new MusicError('Connect YouTube Music from Toolbox itself.', 403);
    const nonce = crypto.randomUUID();
    response.setHeader('Set-Cookie', `${NONCE_COOKIE}=${nonce}; HttpOnly; SameSite=Lax; Path=${CALLBACK_PATH}; Max-Age=600${origin.startsWith('https:') ? '; Secure' : ''}`);
    const state = encodeMailState({ userId: user.id, provider: 'youtube', nonce, expiresAt: now() + 600_000, appOrigin: origin }, stateSecret());
    // Someone who signed in to Toolbox with Google is offered that same account, and Google skips
    // its consent screen when they already agreed. A refresh token comes only with consent, so the
    // screen is shown again when none is stored.
    const existing = await store.get(user.id).catch(() => null);
    const params = new URLSearchParams({
      client_id: env.GOOGLE_CLIENT_ID, redirect_uri: callbackUrl(request), response_type: 'code', scope: YOUTUBE_SCOPE,
      access_type: 'offline', include_granted_scopes: 'true', state,
    });
    if (!existing?.tokens?.refresh_token) params.set('prompt', 'consent');
    const hint = clean(url.searchParams.get('hint') || user.googleEmail || '', 200);
    if (hint) params.set('login_hint', hint);
    return { url: `https://accounts.google.com/o/oauth2/v2/auth?${params}` };
  }

  async function oauthCallback(request, response, url) {
    const page = (status, title, message, payload = null, origin = '') => {
      response.writeHead(status, { 'Content-Type': 'text/html; charset=utf-8', 'Cache-Control': 'no-store', 'Set-Cookie': `${NONCE_COOKIE}=; HttpOnly; SameSite=Lax; Path=${CALLBACK_PATH}; Max-Age=0` });
      const safe = (s) => String(s).replace(/[&<>"]/g, ch => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;' }[ch]));
      const json = (v) => JSON.stringify(v).replace(/</g, '\\u003c');
      const script = payload && origin ? `<script>window.opener?.postMessage(${json(payload)}, ${json(origin)}); window.close();</script>` : '';
      response.end(`<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${safe(title)}</title><body style="font:15px/1.5 -apple-system,system-ui,sans-serif;margin:0;display:grid;place-items:center;min-height:100vh;background:#f7f7f6;color:#0a0a0a"><div style="max-width:360px;padding:24px;text-align:center"><h1 style="font-size:18px;margin:0 0 8px">${safe(title)}</h1><p style="margin:0;color:#525252">${safe(message)}</p></div>${script}</body>`);
    };
    let state = null;
    try { state = stateSecret() ? decodeMailState(url.searchParams.get('state') || '', stateSecret()) : null; } catch { state = null; }
    const origin = state?.appOrigin || '';
    if (url.searchParams.get('error')) return page(400, 'YouTube Music not connected', 'Permission was not given. You can close this window.', { type: 'toolbox:music-oauth', ok: false }, origin);
    const code = url.searchParams.get('code');
    if (!code || state?.provider !== 'youtube') return page(400, 'Link expired', 'Close this window and connect again from Music.');
    const cookie = String(request.headers.cookie || '').split(';').map(p => p.trim()).find(p => p.startsWith(`${NONCE_COOKIE}=`))?.slice(NONCE_COOKIE.length + 1);
    if (!cookie || cookie !== state.nonce) return page(400, 'Link expired', 'Finish connecting in the browser where you started.');
    try {
      const tokenRes = await fetcher(GOOGLE_TOKEN_URL, {
        method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' },
        body: new URLSearchParams({ code, client_id: env.GOOGLE_CLIENT_ID, client_secret: env.GOOGLE_CLIENT_SECRET, redirect_uri: callbackUrl(request), grant_type: 'authorization_code' }),
        signal: AbortSignal.timeout(15000),
      });
      const tokens = await tokenRes.json().catch(() => ({}));
      if (!tokenRes.ok || !tokens.access_token) throw new Error('token exchange failed');
      if (!String(tokens.scope || '').includes('youtube')) {
        return page(400, 'YouTube Music not connected', 'Tick the YouTube permission to let Toolbox read your music. You can close this window.', { type: 'toolbox:music-oauth', ok: false, code: 'scope' }, origin);
      }
      const who = await fetcher('https://openidconnect.googleapis.com/v1/userinfo', { headers: { Authorization: `Bearer ${tokens.access_token}` }, signal: AbortSignal.timeout(15000) }).then(r => r.json()).catch(() => ({}));
      const previous = await store.get(state.userId).catch(() => null);
      await store.put(state.userId, {
        email: String(who.email || previous?.email || 'YouTube account'),
        tokens: { access_token: tokens.access_token, refresh_token: tokens.refresh_token || previous?.tokens?.refresh_token || '', scope: tokens.scope || '', expires_at: now() + Number(tokens.expires_in || 3600) * 1000 },
      });
      return page(200, 'YouTube Music connected', 'You can close this window.', { type: 'toolbox:music-oauth', ok: true, provider: 'youtube' }, origin);
    } catch {
      return page(500, 'YouTube Music not connected', 'Google did not finish the connection. Close this window and try again.', { type: 'toolbox:music-oauth', ok: false }, origin);
    }
  }

  async function disconnect(userId) {
    const account = await store.get(userId).catch(() => null);
    const token = account?.tokens?.refresh_token || account?.tokens?.access_token;
    if (token) fetcher(`https://oauth2.googleapis.com/revoke?token=${encodeURIComponent(token)}`, { method: 'POST', headers: { 'Content-Type': 'application/x-www-form-urlencoded' }, signal: AbortSignal.timeout(8000) }).catch(() => {});
    await store.remove(userId);
  }

  const config = () => ({
    spotify: { clientId: /^[a-f0-9]{32}$/i.test(env.SPOTIFY_CLIENT_ID || '') ? env.SPOTIFY_CLIENT_ID : null },
    youtube: { search: Boolean(env.YOUTUBE_API_KEY || googleReady()), connect: googleReady() },
  });

  return { config, userOf, search, library, setLibrary, addToPlaylist, playlist, oauthInit, oauthCallback, disconnect, store };
}

/* ---------------- HTTP ---------------- */

function sendJson(response, status, data) {
  response.writeHead(status, { 'Content-Type': 'application/json', 'Cache-Control': 'private, no-store' });
  response.end(JSON.stringify(data));
}

let shared = null;
export async function handleMusic(request, response, url, service = (shared ||= createMusicService())) {
  if (!url.pathname.startsWith('/api/music/')) return false;
  const route = url.pathname.slice('/api/music/'.length).replace(/\/$/, '');
  const method = request.method;
  try {
    if (route === 'config' && method === 'GET') { sendJson(response, 200, { success: true, ...service.config() }); return true; }
    if (route === 'youtube/oauth/callback' && method === 'GET') { await service.oauthCallback(request, response, url); return true; }

    const user = await service.userOf(request).catch(() => null);
    const q = url.searchParams;
    if ((route === 'youtube/search' || route === 'youtube/playlist') && method === 'GET') {
      // Signed in and connected: the person's own token (private playlists too). Otherwise the deployment's API key.
      const account = user ? await service.store.get(user.id).catch(() => null) : null;
      const auth = account ? { userId: user.id, account } : {};
      if (route === 'youtube/playlist') sendJson(response, 200, { success: true, ...(await service.playlist(q.get('id'), auth, q.get('pageToken') || '')) });
      else sendJson(response, 200, { success: true, items: await service.search({ q: q.get('q'), type: q.get('type'), limit: q.get('limit') }, auth) });
      return true;
    }
    if (!user) throw new MusicError('Sign in to Toolbox to connect YouTube Music.', 401, 'signin');
    if (route === 'youtube/status' && method === 'GET') {
      const account = await service.store.get(user.id).catch(() => null);
      sendJson(response, 200, { success: true, connected: Boolean(account), email: account?.email || null, googleEmail: user.googleEmail, ready: service.config().youtube });
      return true;
    }
    if (route === 'youtube/oauth/init' && method === 'GET') { sendJson(response, 200, { success: true, ...(await service.oauthInit(request, response, url, user)) }); return true; }
    if (route === 'youtube/disconnect' && method === 'POST') { await service.disconnect(user.id); sendJson(response, 200, { success: true }); return true; }
    const account = await service.store.get(user.id);
    if (!account) throw new MusicError('YouTube Music is not connected. Connect it in Music.', 409, 'not_connected');
    if (route === 'youtube/playlist/add' && method === 'POST') {
      if (!isAllowedRequestOrigin(request.headers.origin || '', request)) throw new MusicError('Change your playlists from Toolbox itself.', 403);
      const item = await service.addToPlaylist(user.id, account, { id: q.get('id'), videoId: q.get('videoId') });
      sendJson(response, 200, { success: true, item }); return true;
    }
    if (route === 'youtube/library' && (method === 'PUT' || method === 'DELETE')) {
      if (!isAllowedRequestOrigin(request.headers.origin || '', request)) throw new MusicError('Change your library from Toolbox itself.', 403);
      const item = await service.setLibrary(user.id, account, { id: q.get('id'), kind: q.get('kind'), title: q.get('title'), saved: method === 'PUT' });
      sendJson(response, 200, { success: true, item }); return true;
    }
    if (route === 'youtube/library' && method === 'GET') {
      sendJson(response, 200, { success: true, ...(await service.library(user.id, account, { kind: q.get('kind') === 'liked' ? 'liked' : 'playlists', pageToken: q.get('pageToken') || '' })) });
      return true;
    }
    sendJson(response, 404, { success: false, error: 'Unknown music request.' });
    return true;
  } catch (error) {
    const status = error instanceof MusicError ? error.status : 500;
    sendJson(response, status, { success: false, error: error instanceof MusicError ? error.message : 'Music is unavailable right now.', code: error.code || '' });
    return true;
  }
}
