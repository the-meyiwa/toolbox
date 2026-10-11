/* ============================================================
   TOOLBOX — About: the motion system (css/about.css)

   One scroll loop for the whole page. Geometry is measured once (and on
   resize, or when the page is shown), so a scroll frame is arithmetic
   plus a few custom-property writes, only for scenes near the screen:

     --p      a pinned scene's progress through its track (0 → 1)
     .is-in   a scene (or a story panel, or a card) has been seen

   Plus a few small extras, each running only while its scene is on
   screen: the hero's orbit spin and pointer parallax, the wall's
   dock-style magnification, the sun's path across the sky, the
   stacking of the principle cards, magnetic buttons and rolling digits.
   Reduced motion: every scene is shown finished, nothing loops.
   ============================================================ */

import { PUBLIC_TOOLS as TOOLS, categorised } from './registry/index.js';

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));
const escapeText = (t) => String(t).replace(/[&<>]/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;' })[c]);
const reduced = () => window.matchMedia?.('(prefers-reduced-motion: reduce)').matches;
const finePointer = () => window.matchMedia?.('(hover: hover) and (pointer: fine)').matches;
const narrow = () => window.innerWidth <= 860;
const visibleTools = () => TOOLS.filter((t) => t.icon && !t.hidden);

/* ---------------- building the scenes ---------------- */

/* Each word rises out of its own mask. Styled runs keep their class on every word they contain. */
function splitHeadlines(root) {
  root.querySelectorAll('[data-split]').forEach((el) => {
    if (el.dataset.splitDone) return;
    el.dataset.splitDone = '1';
    let i = 0;
    const words = (node, cls) => [...node.childNodes].map((n) => {
      if (n.nodeType === 3) {
        return n.textContent.split(/(\s+)/).filter(Boolean).map((part) => (/^\s+$/.test(part) ? ' '
          : `<span class="w" aria-hidden="true"><span${cls ? ` class="${cls}"` : ''} style="--wi:${i++}">${escapeText(part)}</span></span>`)).join('');
      }
      if (n.nodeType !== 1) return '';
      return n.tagName === 'BR' ? '<br>' : words(n, [cls, n.getAttribute('class')].filter(Boolean).join(' '));
    }).join('');
    el.setAttribute('aria-label', el.textContent.replace(/\s+/g, ' ').trim());
    el.innerHTML = words(el, '');
  });
}

/* Hero: tool icons placed around three rings. */
function buildOrbits(root) {
  const rings = [...root.querySelectorAll('.ab-ring')];
  if (!rings.length || rings[0].childElementCount) return;
  const tools = visibleTools();
  const counts = [8, 14, 20];
  let k = 0, t = 0;
  rings.forEach((ring, r) => {
    const n = counts[r];
    for (let i = 0; i < n; i++) {
      const tool = tools[(t++ * 7) % tools.length];
      const el = document.createElement('span');
      el.className = 'ab-orb';
      el.innerHTML = tool.icon;
      el.style.setProperty('--a', `${((i / n) * 360 + r * 17).toFixed(1)}deg`);
      el.style.setProperty('--k', String(k++));
      ring.appendChild(el);
    }
  });
}

/* Story panel 4: tiles burst out of the core. */
function buildBurst(root) {
  const burst = root.querySelector('#about-burst');
  if (!burst || burst.childElementCount) return;
  const tools = visibleTools();
  const chosen = Array.from({ length: 18 }, (_, i) => tools[(i * 11 + 3) % tools.length]);
  chosen.forEach((tool, i) => {
    const ring = i < 7 ? 0 : 1;
    const count = ring ? chosen.length - 7 : 7;
    const idx = ring ? i - 7 : i;
    const angle = (idx / count) * Math.PI * 2 + (ring ? Math.PI / count : 0);
    const radius = ring ? 210 : 128;
    const el = document.createElement('span');
    el.className = 'ab-bt';
    el.innerHTML = tool.icon;
    el.style.setProperty('--tx', `${Math.round(Math.cos(angle) * radius * 1.12)}px`);
    el.style.setProperty('--ty', `${Math.round(Math.sin(angle) * radius * .78)}px`);
    el.style.setProperty('--rot', `${(i % 2 ? 1 : -1) * (80 + (i * 37) % 140)}deg`);
    burst.appendChild(el);
  });
}

/* The wall: every tool, linked, with its category for the chips. */
function buildWall(root) {
  const plane = root.querySelector('#about-wall');
  const chips = root.querySelector('#about-wall-cats');
  if (!plane || plane.childElementCount) return;
  const tools = visibleTools();
  plane.innerHTML = tools.map((t) => `<a class="ab-tile" href="#${t.id}" data-cat="${t.category}" title="${escapeText(t.name)}" tabindex="-1">${t.icon}</a>`).join('');
  const cats = categorised(tools);
  if (chips) chips.innerHTML = `<button type="button" data-cat="" aria-pressed="true">All ${tools.length}</button>` + cats.map((c) => `<button type="button" data-cat="${c.id}" aria-pressed="false">${escapeText(c.label || c.name || c.id)}</button>`).join('');
}

function buildMarquee(root) {
  const rows = [root.querySelector('#about-marquee-1'), root.querySelector('#about-marquee-2')];
  if (!rows[0] || rows[0].childElementCount) return;
  const tools = visibleTools();
  const half = Math.ceil(tools.length / 2);
  [tools.slice(0, half), tools.slice(half)].forEach((list, r) => {
    const html = list.map((t) => `<span>${t.icon || ''}${escapeText(t.name)}</span>`).join('');
    if (rows[r]) rows[r].innerHTML = html + html;   // doubled, so the loop is seamless
  });
}

/* Finale: the tools that jump out of the box. */
function buildPop(root) {
  const pop = root.querySelector('#about-pop');
  if (!pop || pop.childElementCount) return;
  const tools = visibleTools();
  for (let i = 0; i < 12; i++) {
    const tool = tools[(i * 13 + 5) % tools.length];
    const a = (-150 + (i / 11) * 120) * Math.PI / 180;      // a fan above the box
    const r = 110 + (i % 3) * 46;
    const el = document.createElement('span');
    el.className = 'ab-pop';
    el.innerHTML = tool.icon;
    el.style.setProperty('--x', `${Math.round(Math.cos(a) * r)}px`);
    el.style.setProperty('--y', `${Math.round(Math.sin(a) * r * .9)}px`);
    el.style.setProperty('--r', `${(i % 2 ? 1 : -1) * (6 + (i * 17) % 24)}deg`);
    el.style.setProperty('--k', String(i));
    pop.appendChild(el);
  }
}

/* Odometer: each digit is a column of 0–9 that rolls to its value. */
function buildOdometers(root) {
  root.querySelectorAll('.ab-odo').forEach((el) => {
    if (el.dataset.built) return;
    el.dataset.built = '1';
    const value = String(el.dataset.odo || el.textContent || '0');
    el.setAttribute('aria-label', value);
    el.innerHTML = [...value].map((d, i) => /\d/.test(d)
      ? `<span class="ab-digit" aria-hidden="true" data-d="${d}" style="--di:${i}">${Array.from({ length: 10 }, (_, n) => `<b>${n}</b>`).join('')}</span>`
      : `<span aria-hidden="true">${escapeText(d)}</span>`).join('');
  });
}
function rollOdometers(scope, on) {
  scope.querySelectorAll('.ab-digit').forEach((d) => { d.style.transform = on ? `translateY(${-Number(d.dataset.d) * 100}%)` : ''; });
}

function countUp(el) {
  const target = Number(el.dataset.countTo) || 0;
  if (reduced()) { el.textContent = target; return; }
  const start = performance.now(), dur = 1400;
  const tick = (now) => {
    const t = clamp((now - start) / dur, 0, 1);
    el.textContent = Math.round(target * (1 - Math.pow(1 - t, 4)));
    if (t < 1) requestAnimationFrame(tick);
  };
  requestAnimationFrame(tick);
}

/* ---------------- the motion system ---------------- */

export function initScrollNarrative() {
  const view = document.getElementById('support-view');
  if (!view || view.dataset.abReady) return;
  view.dataset.abReady = '1';

  // Real numbers, never hard-coded.
  const n = TOOLS.length;
  view.querySelector('#about-tool-count')?.setAttribute('data-count-to', String(n));
  const odoTools = view.querySelector('#about-odo-tools');
  if (odoTools) odoTools.dataset.odo = String(n);
  const odoCats = view.querySelector('#about-cat-count');
  if (odoCats) odoCats.dataset.odo = String(categorised(TOOLS).length);

  splitHeadlines(view);
  buildOrbits(view);
  buildBurst(view);
  buildWall(view);
  buildMarquee(view);
  buildPop(view);
  buildOdometers(view);

  const scenes = {
    hero: view.querySelector('.ab-hero'),
    story: view.querySelector('.ab-story'),
    numbers: view.querySelector('.ab-numbers'),
    wall: view.querySelector('.ab-wall'),
    stack: view.querySelector('.ab-stack'),
    day: view.querySelector('.ab-day'),
    maker: view.querySelector('.ab-maker'),
    finale: view.querySelector('.ab-finale'),
  };
  const panels = [...view.querySelectorAll('.ab-panel')];
  const cards = [...view.querySelectorAll('.ab-card')];
  const dayItems = [...view.querySelectorAll('.ab-day-line li')];
  const dots = [...view.querySelectorAll('.ab-story-dots i')];
  const bar = view.querySelector('.ab-progress span');
  const sun = view.querySelector('.ab-sun');
  const arcPath = view.querySelector('#ab-arc-path');
  const arcSvg = view.querySelector('.ab-arc');
  const wallStage = view.querySelector('.ab-wall-stage');
  const marquee = view.querySelector('.ab-marquee');

  /* ---- reveals ---- */
  const seen = new WeakSet();
  const reveal = (el) => {
    if (!el || seen.has(el)) return;
    seen.add(el);
    el.classList.add('is-in');
    el.querySelectorAll('[data-count-to]').forEach(countUp);
    if (el === scenes.numbers) rollOdometers(el, true);
  };
  const hide = (el) => { seen.delete(el); el.classList.remove('is-in'); if (el === scenes.numbers) rollOdometers(el, false); };
  const io = typeof IntersectionObserver === 'function'
    ? new IntersectionObserver((entries) => entries.forEach((e) => { if (e.isIntersecting) reveal(e.target); }), { rootMargin: '0px 0px -18% 0px', threshold: 0.05 })
    : null;
  const watched = [scenes.numbers, view.querySelector('.ab-new'), scenes.wall, scenes.stack, scenes.maker, scenes.finale, ...cards, ...(narrow() ? panels : []), view.querySelector('.ab-day-head')].filter(Boolean);
  watched.forEach((el) => (io ? io.observe(el) : reveal(el)));
  // The day's headline words and the stack's headline rise with their section.
  const heads = [...view.querySelectorAll('.ab-wall-head, .ab-stack-head, .ab-day-head')];
  heads.forEach((h) => (io ? io.observe(h) : reveal(h)));

  /* ---- geometry ---- */
  let geo = {};
  let vh = window.innerHeight, docTop = 0, docH = 1;
  const pinned = ['story', 'day'];
  const measure = () => {
    vh = window.innerHeight;
    const sy = window.scrollY;
    const vb = view.getBoundingClientRect();
    docTop = vb.top + sy; docH = vb.height;
    geo = {};
    for (const [k, el] of Object.entries(scenes)) {
      if (!el) continue;
      const r = el.getBoundingClientRect();
      geo[k] = { top: r.top + sy, h: r.height };
    }
    geo.cards = cards.map((c) => ({ c, top: c.getBoundingClientRect().top + sy }));
    if (wallStage) geo.wallStage = wallStage.getBoundingClientRect().top + sy;
    if (sun && arcSvg) { const r = arcSvg.getBoundingClientRect(); const pin = arcSvg.parentElement.getBoundingClientRect(); geo.arc = { x: r.left - pin.left, y: r.top - pin.top, w: r.width, h: r.height }; }
    tiles = wallStage ? [...wallStage.querySelectorAll('.ab-tile')] : [];
  };

  /* ---- the scroll frame ---- */
  let frame = 0;
  const last = new Map();
  const write = (el, prop, v) => { const key = el; const m = last.get(key) || {}; if (m[prop] === v) return; m[prop] = v; last.set(key, m); el.style.setProperty(prop, v); };
  const header = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--header-h')) || 60;

  const update = () => {
    frame = 0;
    if (view.classList.contains('hidden')) return;
    const y = window.scrollY;
    const hh = header();
    if (bar) bar.style.transform = `scaleX(${clamp((y - docTop) / Math.max(1, docH - vh), 0, 1).toFixed(4)})`;
    const motion = !reduced();

    // Hero: how far it has scrolled away.
    if (geo.hero && scenes.hero) {
      const p = clamp((y + hh - geo.hero.top) / Math.max(1, geo.hero.h * .8), 0, 1);
      write(scenes.hero, '--p', motion ? p.toFixed(3) : '0');
    }
    // Pinned scenes: progress through their tall track.
    for (const k of pinned) {
      const g = geo[k], el = scenes[k];
      if (!g || !el) continue;
      const top = g.top - y - hh;
      const near = top < vh * 1.5 && top + g.h > -vh * .5;
      if (!near) continue;
      const p = motion && !narrow() ? clamp(-top / Math.max(1, g.h - (vh - hh)), 0, 1) : 1;
      write(el, '--p', p.toFixed(4));
      if (k === 'story') {
        panels.forEach((panel, i) => { if (Math.abs(p * 3 - i) < .55) reveal(panel); });
        dots.forEach((d, i) => d.style.setProperty('--f', String(clamp(p * 3 - i + 1, 0, 1).toFixed(3))));
      }
      if (k === 'day') paintDay(p);
    }
    // The wall tilts up to face you as it arrives.
    if (geo.wall && scenes.wall) {
      const stageTop = (geo.wallStage ?? geo.wall.top + 260) - y;
      const p = motion ? clamp(1 - (stageTop - vh * .25) / (vh * .75), 0, 1) : 1;
      write(scenes.wall, '--p', p.toFixed(3));
    }
    // A principle card sinks back as the next one slides over it.
    if (geo.cards?.length) {
      geo.cards.forEach((g, i) => {
        const next = geo.cards[i + 1];
        if (!next) return;
        const stickTop = hh + 40 + i * 16;
        const cover = motion ? clamp((stickTop + vh * .55 - (next.top - y)) / (vh * .55), 0, 1) : 0;
        write(g.c, '--cover', cover.toFixed(3));
      });
    }
  };
  const schedule = () => { if (!frame) frame = requestAnimationFrame(update); };

  function paintDay(p) {
    if (dayItems.length) {
      const at = Math.min(dayItems.length - 1, Math.floor(p * dayItems.length * .999));
      dayItems.forEach((li, i) => { li.classList.toggle('is-on', i <= at || narrow() || reduced()); li.classList.toggle('is-now', i === at); });
    }
    if (sun && arcPath && geo.arc && !narrow()) {
      try {
        const len = arcPath.getTotalLength();
        const pt = arcPath.getPointAtLength(len * clamp(p, 0, 1));
        sun.style.setProperty('--sx', `${(geo.arc.x + pt.x / 1000 * geo.arc.w).toFixed(1)}px`);
        sun.style.setProperty('--sy', `${(geo.arc.y + pt.y / 420 * geo.arc.h).toFixed(1)}px`);
      } catch { /* the arc is not laid out */ }
    }
  }

  /* ---- hero: the rings turn, and lean toward the pointer ---- */
  let spin = 0, spinning = false, lastT = 0, heroOn = true;
  const rings = [...view.querySelectorAll('.ab-ring')];
  const spinLoop = (t) => {
    if (!spinning) return;
    const dt = lastT ? Math.min(64, t - lastT) : 16;
    lastT = t;
    spin = (spin + dt * 0.006) % 360;
    rings.forEach((r, i) => r.style.setProperty('--spin', `${(i % 2 ? -1 : 1) * spin * (1 - i * .22)}deg`));
    requestAnimationFrame(spinLoop);
  };
  const setSpinning = (on) => {
    on = on && !reduced() && heroOn && !view.classList.contains('hidden') && document.visibilityState === 'visible';
    if (on === spinning) return;
    spinning = on;
    lastT = 0;
    if (on) {
      // Let the orbs finish arriving before the rings take over their transforms.
      setTimeout(() => { if (spinning) { scenes.hero?.classList.add('is-spinning'); requestAnimationFrame(spinLoop); } }, 1500);
    } else scenes.hero?.classList.remove('is-spinning');
  };
  if (scenes.hero && typeof IntersectionObserver === 'function') {
    new IntersectionObserver(([e]) => { heroOn = e.isIntersecting; setSpinning(heroOn); }).observe(scenes.hero);
  }
  if (scenes.hero && finePointer()) {
    let raf = 0, px = 0, py = 0;
    scenes.hero.addEventListener('pointermove', (e) => {
      px = (e.clientX / window.innerWidth - .5) * 2; py = (e.clientY / window.innerHeight - .5) * 2;
      if (!raf) raf = requestAnimationFrame(() => { raf = 0; scenes.hero.style.setProperty('--px', px.toFixed(3)); scenes.hero.style.setProperty('--py', py.toFixed(3)); });
    }, { passive: true });
  }

  /* ---- the wall: tiles swell under the pointer, chips pick a category ---- */
  let tiles = [];
  if (wallStage && finePointer()) {
    let raf = 0, mx = -1e4, my = -1e4, lit = new Set();
    const paint = () => {
      raf = 0;
      const next = new Set();
      for (const t of tiles) {
        const r = t.getBoundingClientRect();
        const d = Math.hypot(r.left + r.width / 2 - mx, r.top + r.height / 2 - my);
        if (d < 150) { t.style.setProperty('--s', (1 + (1 - d / 150) * .55).toFixed(3)); next.add(t); }
      }
      for (const t of lit) if (!next.has(t)) t.style.removeProperty('--s');
      lit = next;
    };
    wallStage.addEventListener('pointermove', (e) => { mx = e.clientX; my = e.clientY; if (!raf && !reduced()) raf = requestAnimationFrame(paint); }, { passive: true });
    wallStage.addEventListener('pointerleave', () => { mx = my = -1e4; if (!raf) raf = requestAnimationFrame(paint); });
  }
  view.querySelector('#about-wall-cats')?.addEventListener('click', (e) => {
    const b = e.target.closest('button[data-cat]');
    if (!b) return;
    const cat = b.dataset.cat;
    b.parentElement.querySelectorAll('button').forEach((x) => x.setAttribute('aria-pressed', String(x === b)));
    view.querySelectorAll('.ab-tile').forEach((t) => {
      t.classList.toggle('is-dim', !!cat && t.dataset.cat !== cat);
      t.classList.toggle('is-hit', !!cat && t.dataset.cat === cat);
    });
  });

  /* ---- magnetic buttons ---- */
  if (finePointer() && !reduced()) {
    view.querySelectorAll('.ab-magnet').forEach((btn) => {
      btn.addEventListener('pointermove', (e) => {
        const r = btn.getBoundingClientRect();
        btn.style.transform = `translate(${((e.clientX - r.left) / r.width - .5) * 10}px, ${((e.clientY - r.top) / r.height - .5) * 8}px)`;
      }, { passive: true });
      btn.addEventListener('pointerleave', () => { btn.style.transform = ''; });
    });
  }

  /* ---- the marquee runs only while it is on screen ---- */
  if (marquee && typeof IntersectionObserver === 'function') new IntersectionObserver(([e]) => marquee.classList.toggle('is-running', e.isIntersecting)).observe(marquee);
  else marquee?.classList.add('is-running');

  /* ---- wiring ---- */
  const remeasure = () => { measure(); schedule(); };
  window.addEventListener('scroll', schedule, { passive: true });
  window.addEventListener('resize', remeasure, { passive: true });
  document.addEventListener('visibilitychange', () => setSpinning(heroOn));
  if (typeof ResizeObserver === 'function') new ResizeObserver(remeasure).observe(view);

  // Each time the page is opened the entrances play again.
  const open = () => {
    requestAnimationFrame(() => {
      remeasure();
      if (scenes.hero) { scenes.hero.classList.remove('is-in'); void scenes.hero.offsetWidth; requestAnimationFrame(() => reveal(scenes.hero)); }
      setSpinning(true);
    });
  };
  new MutationObserver(() => {
    if (view.classList.contains('hidden')) {
      setSpinning(false);
      [scenes.hero, ...watched, ...heads, ...panels].forEach((el) => el && hide(el));
      if (io) [...watched, ...heads].forEach((el) => { io.unobserve(el); io.observe(el); });
    } else open();
  }).observe(view, { attributes: true, attributeFilter: ['class'] });

  measure();
  update();
  if (!view.classList.contains('hidden')) open();
}
