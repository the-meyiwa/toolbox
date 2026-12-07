import { readArtworkColors, paletteText, conicArtworkColor } from './artwork-colors.js';
/* The mini player: what is playing, wherever the person is in Toolbox.
   It also holds YouTube's embedded player, which must stay visible while
   it plays, so it lives here rather than inside the Music tool. */

import { providerItemUrl, esc, videoOn, setVideoOn } from './util.js';
import { getToolSettings, onToolSettings } from '../tool-settings.js';
import { openMenuFromButton } from '../context-menu.js';
import { showToast } from '../../utils.js';
import { choosePlaylist } from './playlist-picker.js';
import { installPressMenu } from '../press-menu.js';
import { installSheetDismiss } from '../sheet-dismiss.js';
import { paintPlaybackGlyph, animateTransportGlyph } from './control-motion.js';
import { ensureStyle } from '../../registry/loader.js';

const ICON = {
  playlist:'<path d="M4 5h12M4 10h12M4 15h7M17 13v8M13 17h8"/>',
  heart:'<path d="M20.8 4.6a5.5 5.5 0 0 0-7.8 0L12 5.7l-1.1-1.1a5.5 5.5 0 0 0-7.8 7.8L12 21l8.8-8.6a5.5 5.5 0 0 0 0-7.8z"/>',
  play: '<path d="M8 5.5v13l11-6.5z" fill="currentColor" stroke="none"/>',
  pause: '<path d="M8 5h3v14H8zM13 5h3v14h-3z" fill="currentColor" stroke="none"/>',
  next: '<path d="M6 6l9 6-9 6zM17 6v12"/>',
  prev: '<path d="M18 6l-9 6 9 6zM7 6v12"/>',
  close: '<path d="M6 6l12 12M18 6 6 18"/>',
  videoOff: '<path d="M10.7 6H14a2 2 0 0 1 2 2v3.3l1 1 4-3v10"/><path d="M16 16a2 2 0 0 1-2 2H5a2 2 0 0 1-2-2V8a2 2 0 0 1 2-2h1"/><path d="m2 2 20 20"/>',
  video: '<rect x="3" y="6" width="18" height="12" rx="2"/><path d="M10 9.5v5l4-2.5z"/>',
  full: '<path d="M4 9V4h5M20 9V4h-5M4 15v5h5M20 15v5h-5"/>',
  exitFull: '<path d="M9 4v5H4M15 4v5h5M9 20v-5H4M15 20v-5h5"/>',
};
const POS_KEY = 'toolbox_music_dock_pos';
const readPos = () => { try { const p = JSON.parse(localStorage.getItem(POS_KEY) || 'null'); return p && Number.isFinite(p.x) && Number.isFinite(p.y) ? p : null; } catch { return null; } };
const writePos = (p) => { try { p ? localStorage.setItem(POS_KEY, JSON.stringify(p)) : localStorage.removeItem(POS_KEY); } catch { /* private window */ } };
const wide = () => typeof matchMedia === 'function' && matchMedia('(min-width: 769px)').matches;
const inMusic = () => document.body.dataset.toolId === 'music' || document.body.classList.contains('has-music-pop');
const icon = (n) => `<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${ICON[n]}</svg>`;

let mounted = false;
export function mountMusicDock(service) {
  if (mounted || typeof document === 'undefined') return;
  mounted = true;
  ensureStyle('music.css', 'music-full-player.css').catch(() => {});
  const dock = document.createElement('section');
  dock.className = 'music-dock';
  dock.hidden = true;
  dock.setAttribute('aria-label', 'Now playing');
  dock.innerHTML = `
    <div class="music-dock-stage" data-stage>
      <div class="music-dock-video" data-video hidden></div>
      <div class="music-dock-over">
        <button type="button" class="music-dock-chip" data-act="fullscreen" aria-label="Full screen" title="Full screen">${icon('full')}</button>
        <button type="button" class="music-dock-chip music-dock-x" data-act="close" aria-label="Stop and close" title="Close">${icon('close')}</button>
      </div>
    </div>
    <div class="music-dock-bar" title="Drag to move">
      <a class="music-dock-info" href="#music" title="Open Music" aria-keyshortcuts="Control+m" draggable="false">
        <span class="music-dock-art" data-art></span>
        <span class="music-dock-text"><strong data-title></strong><small data-sub></small></span>
      </a>
      <button type="button" class="music-dock-reveal" aria-label="Show playback controls" aria-expanded="false">${icon('play')}</button>
      <div class="music-dock-controls">
        <button type="button" class="music-dock-btn" data-act="previous" aria-label="Previous">${icon('prev')}</button>
        <button type="button" class="music-dock-btn music-dock-main" data-act="toggle" aria-label="Play">${icon('play')}</button>
        <button type="button" class="music-dock-btn" data-act="next" aria-label="Next">${icon('next')}</button>
        <div class="music-library-pill" role="group" aria-label="Song library actions">
          <button type="button" class="music-dock-btn music-dock-favorite" data-act="favorite" aria-label="Add song to favorites" aria-pressed="false">${icon('heart')}</button>
          <button type="button" class="music-dock-btn" data-act="playlist" aria-label="Add to playlist" aria-haspopup="dialog" aria-expanded="false">${icon('playlist')}</button>
        </div>
        <button type="button" class="music-dock-btn music-dock-video-btn" data-act="video" aria-label="Turn video off" title="Video off: keep the music, hide the video">${icon('video')}</button>
        <button type="button" class="music-dock-btn" data-act="close" aria-label="Stop and close">${icon('close')}</button>
        <button type="button" class="music-dock-btn music-dock-more" data-act="more" aria-label="Playback actions" aria-haspopup="menu" aria-expanded="false"><svg viewBox="0 0 24 24" width="18" height="18" fill="currentColor" aria-hidden="true"><circle cx="5" cy="12" r="1.5"/><circle cx="12" cy="12" r="1.5"/><circle cx="19" cy="12" r="1.5"/></svg></button>
      </div>
      <span class="music-dock-progress" aria-hidden="true"><i data-progress><b></b></i></span>
      <div class="music-dock-seek" inert><input type="range" min="0" max="0" step="0.1" value="0" aria-label="Seek in song" tabindex="-1"></div>
    </div>`;
  document.body.appendChild(dock);
  const video = dock.querySelector('[data-video]');
  const stage = dock.querySelector('[data-stage]');
  const bar = dock.querySelector('.music-dock-bar');
  bar.setAttribute('data-morph-keep','');
  const info = bar.querySelector('.music-dock-info');
  const controls = bar.querySelector('.music-dock-controls');
  const reveal = bar.querySelector('.music-dock-reveal');
  const favorite=bar.querySelector('[data-act="favorite"]');
  const playlistButton=bar.querySelector('[data-act="playlist"]');
  let dismissed = false;
  let favoriteKey='',favoriteRevision=0,favoriteBusy='',playlistBusy=false;
  const paintFavorite=saved=>{favorite.setAttribute('aria-pressed',String(saved));favorite.setAttribute('aria-label',saved?'Remove song from favorites':'Add song to favorites');};
  const updateFavorite=now=>{
    const item=now.item,key=`${now.provider}:${item?.kind}:${item?.id}`;
    favorite.disabled=!item || !service.setLibrary || !service.providers[now.provider]?.setLibrary || favoriteBusy===key;
    playlistButton.disabled=playlistBusy || item?.kind!=='track' || !service.providers[now.provider]?.addToPlaylist;
    playlistButton.title=playlistButton.disabled&&!playlistBusy?'Play a song from a connected service to add it to a playlist':'Add to playlist';
    if(key===favoriteKey)return;
    favoriteKey=key;const revision=++favoriteRevision;paintFavorite(item?.library===true);
    service.isSaved?.(item).then(saved=>{if(revision===favoriteRevision)paintFavorite(saved);}).catch(()=>{});
  };
  const measureClearance = () => {
    if(bar.hidden || !document.body.classList.contains('has-floating-music'))return;
    const box = bar.getBoundingClientRect();
    document.body.style.setProperty('--music-floating-height', `${Math.ceil(box.height)}px`);
    document.body.style.setProperty('--music-floating-clearance', `${Math.max(0, Math.ceil(window.innerHeight - box.top + 8))}px`);
  };
  new ResizeObserver(measureClearance).observe(bar);
  // Fetch the small full-player module before a tap, rather than pausing the entrance for it.
  const fullPlayer = import('./full-player.js');
  fullPlayer.catch(() => {});
  const openPlayer = () => fullPlayer.then(m => m.openFullPlayer(service)).catch(error => showToast(error.message, 'error'));
  let controlsTimer = 0, controlsFade = null, controlsLayoutTimer=0;
  const controlsIdle = () => {
    clearTimeout(controlsTimer);
    if (!bar.classList.contains('is-header-player') || !bar.classList.contains('has-controls')) return;
    controlsTimer = setTimeout(() => {
      // Never remove a keyboard target or the anchor of an open menu.
      if (!bar.classList.contains('is-header-player')) return;
      if (scrubbing || bar.getAttribute('aria-expanded')==='true' || controls.querySelector(':focus-visible, [aria-expanded="true"]')) { controlsIdle(); return; }
      setControls(false);
    }, 8000);
  };
  const setControls = shown => {
    // Floating and in-tool players always keep their controls available.
    shown = shown || !bar.classList.contains('is-header-player');
    const entering = shown && !bar.classList.contains('has-controls');
    clearTimeout(controlsTimer);
    controlsFade?.cancel(); controlsFade = null;
    bar.classList.toggle('has-controls', shown);
    clearTimeout(controlsLayoutTimer);
    if(bar.classList.contains('is-header-player') && shown)header?.classList.add('has-visible-player-controls');
    else if(bar.classList.contains('is-header-player'))controlsLayoutTimer=setTimeout(()=>header?.classList.remove('has-visible-player-controls'),matchMedia('(prefers-reduced-motion: reduce)').matches?0:320);
    else header?.classList.remove('has-visible-player-controls');
    controls.inert = !shown;
    reveal.hidden = shown || !bar.classList.contains('is-header-player');
    reveal.setAttribute('aria-expanded', String(shown));
    if (entering && bar.classList.contains('is-header-player') && !matchMedia('(prefers-reduced-motion: reduce)').matches) {
      controlsFade = controls.animate?.([{ opacity: 0 }, { opacity: 1 }], { duration: 400, easing: 'ease-out' });
    }
    if (shown) controlsIdle();
  };
  reveal.addEventListener('click', () => { info.focus({ preventScroll: true }); setControls(true); });
  ['pointerdown', 'pointermove', 'keydown', 'focusin'].forEach(type => bar.addEventListener(type, controlsIdle));
  bar.addEventListener('focusout', controlsIdle);
  const seekArea = bar.querySelector('.music-dock-seek');
  const seek = seekArea.querySelector('input');
  let seekTimer = 0, scrubbing = false, seekBefore = 0, seekRevision = 0, scrubPointer = null;
  const collapseSeek = () => {
    clearTimeout(seekTimer); seekTimer = 0; scrubbing = false;
    const pointer = scrubPointer; scrubPointer = null;
    if (pointer != null && seek.hasPointerCapture?.(pointer)) seek.releasePointerCapture(pointer);
    bar.classList.remove('is-seeking'); seekArea.inert = true; seek.tabIndex = -1;
    if (bar.classList.contains('is-header-player')) info.setAttribute('aria-expanded', 'false'); else info.removeAttribute('aria-expanded');
  };
  const seekIdle = () => { clearTimeout(seekTimer); if (bar.classList.contains('is-seeking') && !scrubbing) seekTimer = setTimeout(collapseSeek, 5000); };
  const openSeek = () => {
    if (!bar.classList.contains('is-header-player') || !last?.duration) return;
    bar.classList.add('is-seeking'); seekArea.inert = false; seek.tabIndex = 0;
    info.setAttribute('aria-expanded', 'true'); seekIdle();
  };
  document.addEventListener('pointerdown', event => { if (!bar.contains(event.target)) collapseSeek(); });
  bar.addEventListener('pointermove', seekIdle);
  bar.addEventListener('keydown', event => { if (event.key === 'Escape' && bar.classList.contains('is-seeking')) { event.preventDefault(); collapseSeek(); info.focus(); } else seekIdle(); });
  const endScrub = () => { scrubbing = false; seekIdle(); };
  const scrubAt = event => {
    const r = bar.getBoundingClientRect();
    seek.value = String(Math.max(0, Math.min(1, (event.clientX - r.left) / r.width)) * (last.duration / 1000));
    seek.dispatchEvent(new Event('input', { bubbles: true }));
  };
  seek.addEventListener('pointerdown', event => {
    if (event.button || scrubPointer != null || !last?.duration || seekArea.inert) return;
    event.preventDefault(); seek.focus({ preventScroll: true });
    seekBefore = last.position; scrubbing = true; scrubPointer = event.pointerId; clearTimeout(seekTimer);
    seek.setPointerCapture?.(event.pointerId); scrubAt(event);
  });
  seek.addEventListener('pointermove', event => { if (event.pointerId === scrubPointer) scrubAt(event); });
  seek.addEventListener('pointerup', event => {
    if (event.pointerId !== scrubPointer) return;
    scrubAt(event); scrubPointer = null;
    seek.dispatchEvent(new Event('change', { bubbles: true }));
  });
  const cancelScrub = event => {
    if (event.pointerId !== scrubPointer) return;
    scrubPointer = null; scrubbing = false;
    if (last) paint({ ...last, position: seekBefore });
    seekIdle();
  };
  seek.addEventListener('pointercancel', cancelScrub);
  seek.addEventListener('lostpointercapture', cancelScrub);
  seek.addEventListener('input', () => {
    if (!last?.duration) return;
    if (!scrubbing) seekBefore = last.position;
    paint({ ...last, position: Number(seek.value) * 1000 }); seekIdle();
  });
  seek.addEventListener('change', async () => {
    if (!last?.duration) return;
    const revision = ++seekRevision, itemId = last.item?.id, title = last.item?.title, provider = last.provider, before = seekBefore;
    try { await service.control('seek', Number(seek.value)); }
    catch (error) { if (revision === seekRevision && last?.item?.id === itemId && last?.item?.title === title && last?.provider === provider) { paint({ ...last, position: before }); bar.querySelector('[data-sub]').textContent = error.message; } }
    finally { if (revision === seekRevision && scrubPointer == null) endScrub(); }
  });
  service.setDockHost(() => { video.hidden = false; dock.hidden = false; return video; });

  /* ---- where it sits: a corner, where it was dragged, or inside Music ---- */
  let pos = readPos();
  const header = document.getElementById('app-header');
  const headerMode = () => header && (wide() || !document.body.classList.contains('in-tool')) && getToolSettings('music').playerPlacement !== 'floating' && !dock.classList.contains('is-slotted') && !dock.classList.contains('is-expanded');
  function place() {
    const assistantMini=document.body.dataset.toolId==='assistant'?[...document.querySelectorAll('.ast:not(.is-compact) [data-music-assistant-slot]')].find(el=>el.closest('.ast-top')?.offsetHeight>0):null;
    const mini = assistantMini || (inMusic() ? [...document.querySelectorAll('[data-music-mini-slot]')].reverse().find(el=>el.closest('.mu')?.offsetWidth>0) : null);
    const inHeader = !mini && !!headerMode();
    bar.classList.toggle('is-tool-player',!!mini);
    bar.classList.toggle('is-assistant-player',!!assistantMini);
    dock.classList.toggle('is-header', inHeader);
    dock.style.setProperty('--music-header-bottom', `${header?.getBoundingClientRect().bottom || 64}px`);
    // Move only the controls: moving an iframe restarts YouTube playback.
    const changed = bar.classList.contains('is-header-player') !== inHeader;
    bar.classList.toggle('is-header-player', inHeader);
    if (changed) { collapseSeek(); setControls(!inHeader); }
    const actions = document.getElementById('header-actions');
    const parent = mini || (inHeader ? (actions || header) : dock);
    if (bar.parentElement !== parent) {
      if (inHeader) parent.insertBefore(bar, document.getElementById('header-search-btn') || parent.firstChild);
      else parent.appendChild(bar);
    }
    bar.title = inHeader ? 'Song: full player · Right: playback controls' : wide() ? 'Drag to a corner' : 'Now playing';
    bar.hidden = dismissed || dock.hidden || (!mini && dock.classList.contains('is-away'));
    if (bar.hidden) collapseSeek();
    info.title = 'Open full-screen player';
    info.setAttribute('aria-haspopup', 'dialog');
    document.body.classList.toggle('has-floating-music', !mini && !inHeader && !bar.hidden && !dock.classList.contains('is-slotted') && !dock.classList.contains('is-expanded'));
    measureClearance();
  }
  const bounds = () => {
    const w = dock.offsetWidth || 360, h = dock.offsetHeight || 80, m = 8;
    const top = Math.max(m, (header?.getBoundingClientRect().bottom || 0) + m);
    return { left: m, right: Math.max(m, innerWidth - w - m), top, bottom: Math.max(top, innerHeight - h - m) };
  };
  const clamp = (p) => {
    const b = bounds();
    return { x: Math.min(Math.max(b.left, p.x), b.right), y: Math.min(Math.max(b.top, p.y), b.bottom) };
  };
  const snap = (p) => {
    const b = bounds();
    return { x: p.x < (b.left + b.right) / 2 ? b.left : b.right, y: p.y < (b.top + b.bottom) / 2 ? b.top : b.bottom };
  };
  let snapAnimation = null;
  const applyPos = () => {
    if(!wide() && typeof getComputedStyle==='function'){
      const nav=document.querySelector('#mobile-nav'),rect=nav?.getBoundingClientRect();
      const heightValue=getComputedStyle(document.documentElement).getPropertyValue('--app-height').trim();
      const appHeight=/^\d+(?:\.\d+)?px$/.test(heightValue)?parseFloat(heightValue):innerHeight;
      const visibleBottom=Math.min(innerHeight,appHeight,window.visualViewport?window.visualViewport.height+window.visualViewport.offsetTop:innerHeight);
      const navVisible=rect&&rect.height>0&&rect.bottom<=visibleBottom+1;
      dock.style.setProperty('--music-mobile-bottom',`${Math.max(8,innerHeight-(navVisible?rect.top:visibleBottom)+8)}px`);
      if(navVisible||visibleBottom<innerHeight-60)dock.style.setProperty('--music-mobile-safe','0px');else dock.style.removeProperty('--music-mobile-safe');
    }
    if (dock.classList.contains('is-slotted')) return;
    place();
    if (dock.classList.contains('is-header') || !wide()) { snapAnimation?.cancel(); snapAnimation = null; dock.style.left = dock.style.top = dock.style.right = dock.style.bottom = ''; measureClearance(); return; }
    const p = drag ? clamp(pos) : snap(pos || { x: innerWidth, y: innerHeight });
    Object.assign(dock.style, { left: `${p.x}px`, top: `${p.y}px`, right: 'auto', bottom: 'auto' });
  };

  // Drag by the bar, on wide screens. The video's own frame would swallow the pointer, so it is shielded while dragging.
  let drag = null, moved = false;
  bar.addEventListener('pointerdown', (e) => {
    if (!wide() || e.button || bar.classList.contains('is-tool-player') || e.target.closest('button,input') || (e.target.closest('a') && !e.target.closest('.music-dock-info')) || dock.classList.contains('is-slotted') || dock.classList.contains('is-header')) return;
    const r = dock.getBoundingClientRect();
    if (snapAnimation) {
      snapAnimation.cancel(); snapAnimation = null;
      Object.assign(dock.style, { left: `${r.left}px`, top: `${r.top}px` });
    }
    drag = { dx: e.clientX - r.left, dy: e.clientY - r.top, x0: e.clientX, y0: e.clientY, id: e.pointerId };
    moved = false;
    e.preventDefault();   // no text selection, no native drag of the title link
  });
  dock.addEventListener('dragstart', (e) => e.preventDefault());
  window.addEventListener('pointermove', (e) => {
    if (!drag || e.pointerId !== drag.id) return;
    if (!moved && Math.hypot(e.clientX - drag.x0, e.clientY - drag.y0) < 4) return;
    if (!moved) { moved = true; dock.classList.add('is-dragging'); }
    e.preventDefault();
    pos = clamp({ x: e.clientX - drag.dx, y: e.clientY - drag.dy });
    applyPos();
  });
  const endDrag = () => {
    if (!drag) return;
    const from = dock.getBoundingClientRect();
    drag = null;
    dock.classList.remove('is-dragging');
    if (moved) {
      pos = snap(pos); writePos(pos); applyPos();
      const to = dock.getBoundingClientRect();
      if (!matchMedia('(prefers-reduced-motion: reduce)').matches && dock.animate && (from.left !== to.left || from.top !== to.top)) {
        snapAnimation = dock.animate([
          { transform: `translate(${from.left - to.left}px, ${from.top - to.top}px)` },
          { transform: 'translate(0, 0)' },
        ], { duration: 360, easing: 'cubic-bezier(.22,1,.36,1)' });
        const animation = snapAnimation;
        animation.finished.then(() => { if (snapAnimation === animation) snapAnimation = null; }).catch(() => {});
      }
    }
  };
  window.addEventListener('pointerup', endDrag);
  window.addEventListener('pointercancel', endDrag);
  // A drag that started on the title must not also open the full player.
  bar.querySelector('.music-dock-info').addEventListener('click', (e) => {
    if (moved) { e.preventDefault(); moved = false; return; }
    e.preventDefault(); openPlayer();
  });
  bar.addEventListener('dblclick', (e) => { if (e.target.closest('button, a') || !wide()) return; pos = null; writePos(null); applyPos(); });
  window.addEventListener('resize', applyPos);
  const bottomNav=document.querySelector('#mobile-nav');if(bottomNav)new ResizeObserver(applyPos).observe(bottomNav);
  window.visualViewport?.addEventListener('resize', applyPos);
  onToolSettings('music', () => { applyPos(); watch(); });

  // Inside Music the floating player steps aside: Music shows what is playing itself, and
  // YouTube's video sits in Music's own frame for it ([data-music-video-slot]), laid over it
  // here so the player is never reloaded.
  let raf = 0, lastRect = '';
  const findSlot = () => document.querySelector('[data-full-video]:not([hidden])');
  let observedSlot=null,observedScroller=null,followUntil=0;
  const slotResize=new ResizeObserver(()=>watch());
  const follow = () => {
    raf = 0;
    if(document.hidden)return;
    const slot = !dock.hidden && dock.dataset.provider === 'youtube' && videoOn() ? findSlot() : null;
    dock.classList.toggle('is-audio-only', dock.dataset.provider === 'youtube' && !slot);
    if(slot!==observedSlot){
      if(observedSlot)slotResize.unobserve(observedSlot);
      if(observedScroller)slotResize.unobserve(observedScroller);
      observedSlot=slot;observedScroller=slot?.closest('.music-full-player')||null;
      if(slot)slotResize.observe(slot);
      if(observedScroller)slotResize.observe(observedScroller);
    }
    const slotted = !!slot && !document.fullscreenElement && !dock.classList.contains('is-expanded');
    dock.classList.toggle('is-slotted', slotted);
    place();
    // The provider stays mounted for audio; its visual surface belongs to the full player.
    dock.classList.toggle('is-away', inMusic() && !slotted);
    if (slotted) {
      const r = slot.getBoundingClientRect();
      const scroller = slot.closest('.music-full-player');
      const sr = scroller && getComputedStyle(scroller).overflowY !== 'visible' ? scroller.getBoundingClientRect() : { top: 0, bottom: innerHeight };
      const top = Math.max(sr.top, 0), bottom = Math.min(sr.bottom, innerHeight);
      const key = `${r.left}|${r.top}|${r.width}|${r.height}|${top}|${bottom}`;
      if (key !== lastRect) {
        lastRect = key;
        Object.assign(dock.style, { left: `${r.left}px`, top: `${r.top}px`, width: `${r.width}px`, height: `${r.height}px`, right: 'auto', bottom: 'auto' });
        const clipTop = Math.max(0, top - r.top), clipBottom = Math.max(0, r.bottom - bottom);
        dock.style.clipPath = clipTop || clipBottom ? `inset(${clipTop}px 0 ${clipBottom}px 0 round 12px)` : '';
      }
      if(performance.now()<followUntil)raf=requestAnimationFrame(follow);
      return;
    }
    if (lastRect) { lastRect = ''; dock.style.width = dock.style.height = dock.style.clipPath = ''; }
    applyPos();
    // Music announces new layout; stationary video needs no frame-by-frame work.
    if(performance.now()<followUntil)raf=requestAnimationFrame(follow);
  };
  const watch = () => { if (!raf) raf = requestAnimationFrame(follow); };
  new MutationObserver(watch).observe(document.body, { attributes: true, attributeFilter: ['data-tool-id'] });
  window.addEventListener('hashchange', watch);
  window.addEventListener('toolbox:music-popup',()=>{followUntil=performance.now()+450;watch();});
  window.addEventListener('toolbox:music-layout', watch);
  window.addEventListener('resize',watch,{passive:true});
  document.addEventListener('visibilitychange',watch);
  window.addEventListener('scroll',event=>{if(observedSlot&&(event.target===document||event.target.contains?.(observedSlot)))watch();},{capture:true,passive:true});
  if(header)slotResize.observe(header);

  /* ---- full screen ---- */
  const fsTarget = () => stage;
  const isFull = () => document.fullscreenElement === fsTarget() || document.webkitFullscreenElement === fsTarget() || dock.classList.contains('is-expanded');
  const paintFull = () => {
    const b = dock.querySelector('[data-act="fullscreen"]');
    b.innerHTML = icon(isFull() ? 'exitFull' : 'full');
    b.setAttribute('aria-label', isFull() ? 'Exit full screen' : 'Full screen');
    b.title = b.getAttribute('aria-label');
    watch();
  };
  const toggleFull = async () => {
    if (isFull()) {
      if (dock.classList.contains('is-expanded')) dock.classList.remove('is-expanded');
      else await (document.exitFullscreen?.() || document.webkitExitFullscreen?.());
      paintFull();
      return;
    }
    const el = fsTarget();
    try {
      if (el.requestFullscreen) await el.requestFullscreen();
      else if (el.webkitRequestFullscreen) el.webkitRequestFullscreen();
      else throw new Error('no fullscreen');
    } catch {
      // iPhone Safari has no element full screen: fill the window instead.
      dock.classList.add('is-expanded');
    }
    paintFull();
  };
  document.addEventListener('fullscreenchange', paintFull);
  document.addEventListener('webkitfullscreenchange', paintFull);
  document.addEventListener('keydown', (e) => { if (e.key === 'Escape' && dock.classList.contains('is-expanded')) { dock.classList.remove('is-expanded'); paintFull(); } });

  // Video off: the song plays on and the bar is all that shows (the player stays loaded, out of sight).
  const paintVideo = () => {
    const off = dock.dataset.provider === 'youtube' && !(videoOn() && findSlot());
    dock.classList.toggle('is-audio-only', off);
    const b = bar.querySelector('[data-act="video"]');
    b.innerHTML = icon(off ? 'videoOff' : 'video');
    b.setAttribute('aria-pressed', String(!off));
    b.setAttribute('aria-label', off ? 'Turn video on' : 'Turn video off');
    b.title = off ? 'Video on' : 'Video off: keep the music, hide the video';
  };
  window.addEventListener('toolbox:music-video', () => { paintVideo(); watch(); });

  window.addEventListener('toolbox:themechange', () => { const url = artwork; artwork = null; void paintArtwork(url); });
  let last = null, artwork = null, artworkRevision = 0, artworkColors = [[128,128,128]];
  let titleShade = null;
  // Sample the rotating conic field at the title. Unplayed glyphs retain the
  // theme's text color; played glyphs follow the moving artwork's luminance.
  const shadeTitle = () => {
    if (bar.hidden || document.hidden) return;
    if (!last?.duration) { bar.querySelector('[data-title]').style.setProperty('--music-title-fill', '0%'); return; }
    const title = bar.querySelector('[data-title]'), t = title.getBoundingClientRect();
    const progress = bar.querySelector('[data-progress]').getBoundingClientRect();
    title.style.setProperty('--music-title-fill', `${Math.max(0,Math.min(100,(progress.right - t.left) / Math.max(1,t.width) * 100))}%`);
    const range = document.createRange?.(); range?.selectNodeContents(title);
    const glyphs = range?.getBoundingClientRect?.() || t, right = Math.min(glyphs.right, t.right, progress.right);
    if (right <= glyphs.left) return;
    const field = bar.querySelector('.music-dock-progress b'), center = field.getBoundingClientRect();
    const transform = getComputedStyle(field).transform;
    const matrix = typeof DOMMatrixReadOnly === 'function' ? new DOMMatrixReadOnly(transform === 'none' ? undefined : transform) : { a: 1, b: 0 };
    const color = conicArtworkColor(artworkColors, (glyphs.left + right) / 2 - (center.left + center.right) / 2, (glyphs.top + glyphs.bottom) / 2 - (center.top + center.bottom) / 2, Math.atan2(matrix.b, matrix.a));
    const surface = getComputedStyle(bar).backgroundColor.match(/[\d.]+/g)?.slice(0,3).map(Number) || [128,128,128];
    const rgb = color.map((value,i) => value*.9 + surface[i]*.1);
    const shade = paletteText([rgb]).color;
    if (shade === titleShade) return;
    // CSS owns the slow fade. An additional delay made the ink trail the
    // moving field and turn dark just as its background became dark.
    titleShade = shade;
    title.style.setProperty('--music-played-text', shade);
  };
  let shadeTimer = 0;
  // A paused seek still animates the fill. Sample its final geometry once it
  // settles instead of leaving the old ink until playback resumes.
  bar.addEventListener('transitionend',event=>{if(event.propertyName==='width')shadeTitle();});
  const paintArtwork = async url => {
    if (url === artwork) return; artwork = url; const revision = ++artworkRevision;
    const colors = await readArtworkColors(url); if (revision !== artworkRevision) return;
    artworkColors = colors;
    colors.forEach((color,i) => bar.style.setProperty('--music-art-' + i, 'rgb(' + color.join(',') + ')'));
    for (let i = colors.length; i < 3; i++) bar.style.setProperty('--music-art-' + i, 'rgb(' + colors[0].join(',') + ')');
    shadeTitle();
  };
  const paint = (now) => {
    if (now.playing && (!last?.playing || last?.item?.id !== now.item?.id)) dismissed = false;
    if (last?.item?.id !== now.item?.id || last?.item?.title !== now.item?.title || last?.provider !== now.provider) { collapseSeek(); setControls(!bar.classList.contains('is-header-player')); ++seekRevision; }
    if (scrubbing && now.duration) now = { ...now, position: Number(seek.value) * 1000 };
    last = now;
    const has = !!now.provider && (!!now.item || now.provider === 'youtube');
    dock.hidden = !has || dismissed;
    bar.hidden = !has || dismissed;
    document.body.classList.toggle('has-music-dock', has && !dismissed);
    video.hidden = now.provider !== 'youtube';
    dock.dataset.provider = now.provider || '';
    paintVideo();
    watch();
    if (!has || dismissed) { dock.classList.remove('is-expanded'); document.body.classList.remove('has-floating-music'); clearTimeout(controlsTimer); clearInterval(shadeTimer); shadeTimer = 0; return; }
    applyPos();
    const item = now.item || {};
    void paintArtwork(item.artwork || '');
    bar.classList.toggle('is-playing', !!now.playing);
    bar.querySelector('[data-title]').textContent = item.title || now.context?.title || 'Loading…';
    bar.querySelector('[data-sub]').textContent = [item.artist, now.preview || item.preview ? 'Preview' : now.label, now.device ? `on ${now.device}` : ''].filter(Boolean).join(' · ');
    if (bar.querySelector('[data-art]').dataset.url !== (item.artwork || '')) { bar.querySelector('[data-art]').dataset.url = item.artwork || ''; bar.querySelector('[data-art]').innerHTML = item.artwork ? `<img src="${esc(item.artwork)}" alt="" loading="lazy" referrerpolicy="no-referrer">` : ''; }
    const main = bar.querySelector('[data-act="toggle"]');
    paintPlaybackGlyph(main, now.playing);
    main.setAttribute('aria-label', now.playing ? 'Pause' : 'Play');
    const pct = now.duration ? Math.min(100, (now.position / now.duration) * 100) : 0;
    seek.max = String((now.duration || 0) / 1000);
    if (!scrubbing) seek.value = String((now.position || 0) / 1000);
    seek.setAttribute('aria-valuetext', `${Math.floor((now.position || 0)/1000)} seconds of ${Math.floor((now.duration || 0)/1000)} seconds`);
    bar.querySelector('[data-progress]').style.width = `${pct}%`;
    bar.style.setProperty('--music-progress', `${pct}%`);
    shadeTitle();
    if (now.playing && !shadeTimer) shadeTimer = setInterval(shadeTitle, 250);
    if (!now.playing && shadeTimer) { clearInterval(shadeTimer); shadeTimer = 0; }
  };
  // Positions advance between the services' own events, only while something plays.
  let ticker = 0;
  const tick = () => {
    if (!last?.playing || dock.hidden) { clearInterval(ticker); ticker = 0; return; }
    service.providers[last.provider]?.refresh?.();
    if (last.provider !== 'youtube' && last.duration) paint({ ...last, position: Math.min(last.duration, (last.position || 0) + 1000) });
  };
  const onPlayback = now => {
    updateFavorite(now);
    paint(now);
    if (now.playing && !ticker) ticker = setInterval(tick, 1000);
  };
  service.onChange(onPlayback);
  onPlayback(service.now());
  // A bottom-aligned compact player has little travel left below the title.
  installSheetDismiss(bar, { handles: '.music-dock-info,.music-dock-bar', allowHandleLink: true, axes:'both', threshold: 24,
    exitDistance: gesture => gesture.axis==='x'?Math.abs(gesture.dx)+bar.offsetWidth:gesture.dy+70,
    enabled: () => !bar.hidden && !scrubbing && !document.querySelector('.music-full-player'),
    dismiss: async () => {
      try { await service.control('pause'); dismissed = true; paint(service.now()); applyPos(); return true; }
      catch (error) { showToast(error.message, 'error'); return false; }
    },
  });
  window.addEventListener('hashchange', () => { if (dismissed && inMusic()) { dismissed = false; paint(service.now()); } });

  const openPlaybackMenu = anchor => {
    setControls(true);
        const headerAction=id=>()=>{setControls(false);clearTimeout(controlsLayoutTimer);header?.classList.remove('has-visible-player-controls');info.focus({preventScroll:true});document.getElementById(id)?.click();};
        openMenuFromButton(anchor, { label: 'Playback actions', items: [
          { label: 'Open full-screen player', action: openPlayer },
          ...(providerItemUrl(last?.item) ? [{ label: `Open in ${last.provider==='spotify'?'Spotify':'YouTube Music'}`, action: () => window.open(providerItemUrl(last.item), '_blank', 'noopener,noreferrer') }] : []),
          ...(bar.classList.contains('is-header-player') && last?.duration ? [{ label: 'Seek in mini player', action: openSeek }] : []),
          { label: 'Previous track', action: () => bar.querySelector('[data-act="previous"]').click() },
          { label: 'Next track', action: () => bar.querySelector('[data-act="next"]').click() },
          ...(last?.provider==='spotify'?[{label:'Playback device…',action:async()=>{try{const {tbChoose}=await import('../dialog.js');const devices=await service.playbackDevices();const chosen=await tbChoose('Choose where Spotify plays.',{title:'Playback device',choices:[{id:'browser',label:'This browser'},...devices.filter(d=>!d.is_restricted).map(d=>({id:d.id,label:d.name}))]});if(chosen){await service.setPlaybackDevice(chosen==='browser'?null:chosen);if(last?.item)await service.play(last.item);}}catch(error){showToast(error.message,'error');}}}]:[]),
          ...(last?.provider === 'youtube' ? [{ label: 'Watch video in full player', action: async () => { setVideoOn(true); (await import('./full-player.js')).openFullPlayer(service); } }] : []),
          ...(!wide() && innerWidth<=560 && bar.classList.contains('is-header-player') ? [
            ...(document.getElementById('header-search-btn')?[{label:'Search Toolbox',action:headerAction('header-search-btn')}]:[]),
            ...(document.getElementById('header-notif-btn')?[{label:'Notifications',action:headerAction('header-notif-btn')}]:[]),
          ] : []),
          { label: 'Stop and close', action: () => bar.querySelector('[data-act="close"]').click() },
        ] });
  };
  bar.addEventListener('contextmenu',event=>{event.preventDefault();event.stopPropagation();if(!bar.hasAttribute('data-sheet-dragging'))openPlaybackMenu(bar);});
  bar.addEventListener('keydown',event=>{if(event.key==='ContextMenu'||event.shiftKey&&event.key==='F10'){event.preventDefault();openPlaybackMenu(bar);}});
  installPressMenu(bar,{resolve:target=>target.closest('.music-dock-info')?bar:null,open:()=>openPlaybackMenu(bar)});
  info.setAttribute('aria-description','Hold or right-click for playback actions.');

  const onControl = async (e) => {
    const btn = e.target.closest('[data-act]');
    if (!btn) return;
    const act = btn.dataset.act;
    if (act === 'next' || act === 'previous') animateTransportGlyph(btn, act === 'next' ? 1 : -1);
    try {
      if(act==='playlist'){
        if(playlistButton.disabled||!last?.item)return;
        const item=last.item;playlistBusy=true;playlistButton.disabled=true;playlistButton.setAttribute('aria-expanded','true');
        try{const playlist=await choosePlaylist(service,item);if(playlist)showToast(`Added to ${playlist.title}`);}
        finally{playlistBusy=false;playlistButton.setAttribute('aria-expanded','false');updateFavorite(last);controlsIdle();}return;
      }
      if(act==='favorite'){
        const item=last?.item,key=favoriteKey;if(!item||favorite.disabled)return;
        const next=favorite.getAttribute('aria-pressed')!=='true';++favoriteRevision;favoriteBusy=key;favorite.disabled=true;try{await service.setLibrary(item,next);if(key===favoriteKey)paintFavorite(next);}finally{favoriteBusy='';updateFavorite(last);}return;
      }
      if (act === 'more') {
        openPlaybackMenu(btn);
        return;
      }
      if (act === 'fullscreen') { await toggleFull(); return; }
      if (act === 'video') { if (isFull()) await toggleFull(); setVideoOn(!videoOn()); return; }
      if (act === 'close') {
        if (isFull()) await toggleFull();
        await service.control('pause').catch(() => {}); service.reset(); return;
      }
      await service.control(act === 'toggle' ? (last?.playing ? 'pause' : 'resume') : act);
    } catch (error) {
      showToast(error.message,'error');
      const sub = bar.querySelector('[data-sub]');
      sub.textContent = error.message;
      setTimeout(() => last && paint(last), 4000);
    }
  };
  dock.addEventListener('click', event => { if (!bar.contains(event.target)) onControl(event); });
  window.addEventListener('toolbox:music-library',event=>{const item=event.detail?.item;if(item&&`${item.provider}:${item.kind}:${item.id}`===favoriteKey){favoriteRevision++;paintFavorite(event.detail.saved===true);}});
  bar.addEventListener('click', onControl);

  // The Assistant's sound cards and Toolbox Music never play over each other.
  window.addEventListener('toolbox:assistant-audio', (e) => { if (e.detail?.event === 'play' && last?.playing) service.control('pause').catch(() => {}); });
  window.addEventListener('toolbox:music-start', () => { import('../assistant-audio.js').then(m => m.AssistantAudioManager.pauseAll()).catch(() => {}); });
}
