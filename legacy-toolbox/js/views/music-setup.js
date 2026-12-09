/* ============================================================
   TOOLBOX — Settings → Music
   Connect or disconnect YouTube Music and Spotify, and
   see what the Assistant may do. Playback preferences live in
   Preferences → Tools → Music.
   ============================================================ */

import { music, musicConfig, SERVICES, SERVICE_LABEL } from '../lib/music/service.js';
import { esc } from '../lib/music/util.js';
import { getCurrentUser } from '../lib/supabase.js';
import { getToolSettings, setToolSetting } from '../lib/tool-settings.js';

export function createMusicSetupUI() {
  const root = document.createElement('div');
  root.className = 'stg-music';
  let busy = '', message = '';

  async function paint() {
    const svc = music();
    const [config, statuses] = await Promise.all([musicConfig(), svc.statuses()]);
    const prefs = getToolSettings('music');
    const rows = SERVICES.map(id => {
      const s = statuses[id] || {};
      const ready = id === 'youtube' ? config.youtube?.connect : !!config.spotify?.clientId;
      const needsSignIn = id === 'youtube' && !getCurrentUser();
      const detail = s.connected ? `Connected${s.account ? ` as ${s.account}` : ''}${id === 'spotify' && s.premium === false ? ' · playing needs Premium' : ''}`
        : !ready ? 'Not set up on this Toolbox yet'
          : needsSignIn ? 'Sign in to Toolbox to connect'
            : id === 'youtube' && s.googleEmail ? `Ready for ${s.googleEmail}` : 'Not connected';
      const button = s.connected
        ? `<button type="button" class="btn btn-secondary btn-sm" data-disconnect="${id}" ${busy ? 'disabled' : ''}>Disconnect</button>`
        : `<button type="button" class="btn btn-primary btn-sm" data-connect="${id}" ${!ready || needsSignIn || busy ? 'disabled' : ''}>${busy === id ? 'Connecting…' : id === 'youtube' && s.googleEmail ? 'Continue' : 'Connect'}</button>`;
      return `<div class="stg-row"><span class="stg-row-copy"><span class="stg-row-title">${SERVICE_LABEL[id]}</span><span class="stg-row-hint">${esc(detail)}</span></span><span class="stg-row-control">${button}</span></div>`;
    }).join('');
    root.innerHTML = `<div class="stg-card">${rows}</div>
      <div class="stg-card">
        <label class="stg-row" for="pref-music-placement"><span class="stg-row-copy"><span class="stg-row-title">Mini player position</span><span class="stg-row-hint">Floating stays at the bottom on phones and snaps to corners on desktop.</span></span><span class="stg-row-control"><select class="tool-input" id="pref-music-placement"><option value="header" ${prefs.playerPlacement !== 'floating' ? 'selected' : ''}>Top bar</option><option value="floating" ${prefs.playerPlacement === 'floating' ? 'selected' : ''}>Floating</option></select></span></label>
        <label class="stg-row" for="pref-music-library"><span class="stg-row-copy"><span class="stg-row-title">Let the Assistant use my library</span><span class="stg-row-hint">Your playlists, saved albums, liked songs and history, so it can play them and pick something when you say "play some music". Off: it only searches the catalogue.</span></span><span class="stg-row-control"><input type="checkbox" class="switch" id="pref-music-library" ${prefs.assistantLibrary ? 'checked' : ''}></span></label>
      </div>
      <p class="stg-row-hint" role="status">${esc(message)}</p>`;
  }

  root.addEventListener('click', async (e) => {
    const b = e.target.closest('button');
    if (!b) return;
    const svc = music();
    message = '';
    try {
      if (b.dataset.connect) { busy = b.dataset.connect; paint(); await svc.connect(b.dataset.connect); message = `${SERVICE_LABEL[b.dataset.connect]} connected.`; }
      if (b.dataset.disconnect) { busy = b.dataset.disconnect; await svc.disconnect(b.dataset.disconnect); message = `${SERVICE_LABEL[b.dataset.disconnect]} disconnected.`; }
    } catch (error) { message = error.message; }
    busy = '';
    paint();
  });
  root.addEventListener('change', (e) => {
    if (e.target.id === 'pref-music-library') setToolSetting('music', 'assistantLibrary', e.target.checked);
    if (e.target.id === 'pref-music-placement') setToolSetting('music', 'playerPlacement', e.target.value);
  });
  paint().catch(() => { root.textContent = 'Music settings are unavailable right now.'; });
  return root;
}
