/* The mini player: what is playing, wherever the person is in Toolbox.
   It also holds YouTube's embedded player, which must stay visible while
   it plays, so it lives here rather than inside the Music tool. */

import { esc } from './util.js';

const ICON = {
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5h3v14H8zM13 5h3v14h-3z" fill="currentColor" stroke="none"/>',
  next: '<path d="M6 6l9 6-9 6zM17 6v12"/>',
  prev: '<path d="M18 6l-9 6 9 6zM7 6v12"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  video: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M10 9.5v5l4-2.5z"/>',
};
const icon = (n) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>`;

let mounted = false;
export function mountMusicDock(service) {
  if (mounted || typeof document === 'undefined') return;
  mounted = true;
  const dock = document.createElement('section');
  dock.className = 'music-dock';
  dock.hidden = true;
  dock.setAttribute('aria-label', 'Now playing');
  dock.innerHTML = `
    <div class="music-dock-video" data-video hidden></div>
    <div class="music-dock-bar">
      <a class="music-dock-info" href="#music" title="Open Music">
        <span class="music-dock-art" data-art></span>
        <span class="music-dock-text"><strong data-title></strong><small data-sub></small></span>
      </a>
      <div class="music-dock-controls">
        <button type="button" class="music-dock-btn" data-act="previous" aria-label="Previous">${icon('prev')}</button>
        <button type="button" class="music-dock-btn music-dock-main" data-act="toggle" aria-label="Play">${icon('play')}</button>
        <button type="button" class="music-dock-btn" data-act="next" aria-label="Next">${icon('next')}</button>
        <button type="button" class="music-dock-btn" data-act="close" aria-label="Stop and close">${icon('close')}</button>
      </div>
      <span class="music-dock-progress" aria-hidden="true"><i data-progress></i></span>
    </div>`;
  document.body.appendChild(dock);
  const video = dock.querySelector('[data-video]');
  service.setDockHost(() => { video.hidden = false; dock.hidden = false; return video; });

  let last = null;
  const paint = (now) => {
    last = now;
    const has = !!now.provider && (!!now.item || now.provider === 'youtube');
    dock.hidden = !has;
    document.body.classList.toggle('has-music-dock', has);
    // YouTube's player must be visible while it plays (its terms); other services play audio only.
    video.hidden = now.provider !== 'youtube';
    dock.dataset.provider = now.provider || '';
    if (!has) return;
    const item = now.item || {};
    dock.querySelector('[data-title]').textContent = item.title || now.context?.title || 'Loading…';
    dock.querySelector('[data-sub]').textContent = [item.artist, now.preview || item.preview ? 'Preview' : now.label, now.device ? `on ${now.device}` : ''].filter(Boolean).join(' · ');
    dock.querySelector('[data-art]').innerHTML = item.artwork ? `<img src="${esc(item.artwork)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : '';
    const main = dock.querySelector('[data-act="toggle"]');
    main.innerHTML = icon(now.playing ? 'pause' : 'play');
    main.setAttribute('aria-label', now.playing ? 'Pause' : 'Play');
    const pct = now.duration ? Math.min(100, (now.position / now.duration) * 100) : 0;
    dock.querySelector('[data-progress]').style.width = `${pct}%`;
  };
  // Positions advance between the services' own events, only while something plays.
  let ticker = 0;
  const tick = () => {
    if (!last?.playing || dock.hidden) { clearInterval(ticker); ticker = 0; return; }
    service.providers[last.provider]?.refresh?.();
    if (last.provider !== 'youtube' && last.duration) paint({ ...last, position: Math.min(last.duration, (last.position || 0) + 1000) });
  };
  service.onChange((now) => {
    paint(now);
    if (now.playing && !ticker) ticker = setInterval(tick, 1000);
  });

  dock.addEventListener('click', async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    try {
      if (act === 'close') { await service.control('pause').catch(() => {}); service.reset(); return; }
      await service.control(act === 'toggle' ? (last?.playing ? 'pause' : 'resume') : act);
    } catch (error) {
      const sub = dock.querySelector('[data-sub]');
      sub.textContent = error.message;
      setTimeout(() => last && paint(last), 4000);
    }
  });

  // The Assistant's sound cards and Toolbox Music never play over each other.
  window.addEventListener('toolbox:assistant-audio', (e) => { if (e.detail?.event === 'play' && last?.playing) service.control('pause').catch(() => {}); });
  window.addEventListener('toolbox:music-start', () => { import('../assistant-audio.js').then(m => m.AssistantAudioManager.pauseAll()).catch(() => {}); });
}
