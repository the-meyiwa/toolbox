import { useEffect, useRef } from 'react';

/**
 * The About page's continuous, scroll-driven editorial visual object.
 *
 * Constructed from a single set of reusable SVG geometric primitives (an outer
 * architectural frame, a central accent core, six modular panels that begin as
 * document text lines, satellite nodes, connection paths, and drafting guides)
 * that interpolate smoothly across all six narrative chapters:
 *
 *   0.00 -> Stage 1 (The start)      — A single minimal document with an image
 *   0.20 -> Stage 2 (The noise)      — Cluttered browser with competing ads & modals
 *   0.40 -> Stage 3 (The decision)   — Six clean, independent utility cards
 *   0.60 -> Stage 4 (The evolution)  — Connected six-domain ecosystem with satellites
 *   0.80 -> Stage 5 (The philosophy) — Unified five-principle architectural grid
 *   1.00 -> Stage 6 (The closing)    — Distilled Toolbox geometric identity mark
 */

export interface AboutSceneProps {
  /** Normalized scroll progress 0..1 across all six chapters. */
  progressRef: React.RefObject<number>;
  /** Static chapter index (0..5) used when reducedMotion is active or for standalone snapshots. */
  staticStage?: number;
  reducedMotion?: boolean;
}

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  rx: number;
  op: number;
  accent?: number;
}

interface Pt {
  x: number;
  y: number;
  r: number;
  op: number;
  accent?: number;
}

interface StageState {
  frame: Box;
  core: Box;
  panels: [Box, Box, Box, Box, Box, Box];
  satellites: [Pt, Pt, Pt, Pt, Pt, Pt];
  tiltX: number;
  tiltY: number;
  docDetail: number;
  noiseDetail: number;
  cardDetail: number;
  ecoDetail: number;
  philoDetail: number;
  markDetail: number;
}

const STAGES: [StageState, StageState, StageState, StageState, StageState, StageState] = [
  // 0: CHAPTER 01 — THE START (Single document: image + 6 text lines)
  {
    frame: { x: 162, y: 74, w: 236, h: 372, rx: 14, op: 0.92 },
    core: { x: 190, y: 126, w: 180, h: 118, rx: 6, op: 1, accent: 0.35 },
    panels: [
      { x: 190, y: 274, w: 180, h: 3, rx: 1.5, op: 0.85 },
      { x: 190, y: 294, w: 164, h: 3, rx: 1.5, op: 0.72 },
      { x: 190, y: 314, w: 174, h: 3, rx: 1.5, op: 0.56 },
      { x: 190, y: 334, w: 152, h: 3, rx: 1.5, op: 0.48 },
      { x: 190, y: 354, w: 170, h: 3, rx: 1.5, op: 0.42 },
      { x: 190, y: 374, w: 108, h: 3, rx: 1.5, op: 0.36 },
    ],
    satellites: [
      { x: 190, y: 416, r: 2, op: 0 },
      { x: 220, y: 416, r: 2, op: 0 },
      { x: 250, y: 416, r: 2, op: 0 },
      { x: 280, y: 416, r: 2, op: 0 },
      { x: 310, y: 416, r: 2, op: 0 },
      { x: 364, y: 416, r: 3.5, op: 0.45, accent: 1 },
    ],
    tiltX: 4,
    tiltY: -6,
    docDetail: 1,
    noiseDetail: 0,
    cardDetail: 0,
    ecoDetail: 0,
    philoDetail: 0,
    markDetail: 0,
  },

  // 1: CHAPTER 02 — THE NOISE (Cluttered browser: ads, sidebars, competing popups)
  {
    frame: { x: 42, y: 84, w: 476, h: 364, rx: 12, op: 0.92 },
    core: { x: 152, y: 194, w: 186, h: 112, rx: 6, op: 0.78, accent: 0.2 },
    panels: [
      // Top leaderboard ad banner
      { x: 60, y: 130, w: 440, h: 44, rx: 5, op: 0.85 },
      // Left noisy sidebar panel
      { x: 60, y: 188, w: 78, h: 176, rx: 5, op: 0.78 },
      // Right skyscraper ad
      { x: 354, y: 188, w: 146, h: 118, rx: 5, op: 0.85 },
      // Cookie / promo modal overlapping bottom-right
      { x: 248, y: 288, w: 236, h: 112, rx: 8, op: 0.96, accent: 0.4 },
      // Floating bottom-left sticky banner
      { x: 60, y: 378, w: 174, h: 52, rx: 5, op: 0.82 },
      // Competing top-right floating toast
      { x: 326, y: 150, w: 162, h: 54, rx: 6, op: 0.9 },
    ],
    satellites: [
      { x: 64, y: 104, r: 3.5, op: 0.55 },
      { x: 78, y: 104, r: 3.5, op: 0.45 },
      { x: 92, y: 104, r: 3.5, op: 0.35 },
      { x: 486, y: 144, r: 3, op: 0.55 },
      { x: 470, y: 304, r: 3, op: 0.65, accent: 1 },
      { x: 474, y: 166, r: 3, op: 0.5 },
    ],
    tiltX: 2,
    tiltY: 4,
    docDetail: 0,
    noiseDetail: 1,
    cardDetail: 0,
    ecoDetail: 0,
    philoDetail: 0,
    markDetail: 0,
  },

  // 2: CHAPTER 03 — THE DECISION (Clean, independent utility cards: 3x2 grid)
  {
    frame: { x: 46, y: 110, w: 468, h: 312, rx: 18, op: 0.16 },
    core: { x: 68, y: 138, w: 132, h: 116, rx: 12, op: 1, accent: 1 },
    panels: [
      { x: 68, y: 138, w: 132, h: 116, rx: 12, op: 0 }, // yields to core (origin card)
      { x: 214, y: 138, w: 132, h: 116, rx: 12, op: 0.92 },
      { x: 360, y: 138, w: 132, h: 116, rx: 12, op: 0.92 },
      { x: 68, y: 274, w: 132, h: 116, rx: 12, op: 0.92 },
      { x: 214, y: 274, w: 132, h: 116, rx: 12, op: 0.92 },
      { x: 360, y: 274, w: 132, h: 116, rx: 12, op: 0.92 },
    ],
    satellites: [
      { x: 92, y: 164, r: 4, op: 0.95, accent: 1 },
      { x: 238, y: 164, r: 4, op: 0.55 },
      { x: 384, y: 164, r: 4, op: 0.55 },
      { x: 92, y: 300, r: 4, op: 0.55 },
      { x: 238, y: 300, r: 4, op: 0.55 },
      { x: 384, y: 300, r: 4, op: 0.55 },
    ],
    tiltX: -3,
    tiltY: -5,
    docDetail: 0,
    noiseDetail: 0,
    cardDetail: 1,
    ecoDetail: 0,
    philoDetail: 0,
    markDetail: 0,
  },

  // 3: CHAPTER 04 — THE EVOLUTION (Expanding connected 6-domain ecosystem)
  {
    frame: { x: 36, y: 58, w: 488, h: 424, rx: 22, op: 0.2 },
    core: { x: 226, y: 218, w: 108, h: 104, rx: 16, op: 1, accent: 1 },
    panels: [
      // Productivity (top-left)
      { x: 64, y: 92, w: 132, h: 74, rx: 10, op: 0.92 },
      // Development (top-right)
      { x: 364, y: 92, w: 132, h: 74, rx: 10, op: 0.92 },
      // Networking (mid-left)
      { x: 44, y: 234, w: 132, h: 72, rx: 10, op: 0.88 },
      // Education (mid-right)
      { x: 384, y: 234, w: 132, h: 72, rx: 10, op: 0.88 },
      // Documents (bottom-left)
      { x: 64, y: 374, w: 132, h: 74, rx: 10, op: 0.92 },
      // Intelligence (bottom-right)
      { x: 364, y: 374, w: 132, h: 74, rx: 10, op: 0.92, accent: 0.55 },
    ],
    satellites: [
      { x: 280, y: 108, r: 4.5, op: 0.65, accent: 1 },
      { x: 280, y: 432, r: 4.5, op: 0.65, accent: 1 },
      { x: 134, y: 196, r: 3.5, op: 0.45 },
      { x: 426, y: 196, r: 3.5, op: 0.45 },
      { x: 134, y: 344, r: 3.5, op: 0.45 },
      { x: 426, y: 344, r: 3.5, op: 0.45 },
    ],
    tiltX: -4,
    tiltY: 4,
    docDetail: 0,
    noiseDetail: 0,
    cardDetail: 0,
    ecoDetail: 1,
    philoDetail: 0,
    markDetail: 0,
  },

  // 4: CHAPTER 05 — THE PHILOSOPHY (Unified 5-principle architectural structure)
  {
    frame: { x: 88, y: 76, w: 384, h: 388, rx: 20, op: 0.9 },
    core: { x: 116, y: 106, w: 328, h: 48, rx: 8, op: 0.92, accent: 0.5 },
    panels: [
      // 5 aligned structural principle bands + top header band
      { x: 116, y: 106, w: 328, h: 48, rx: 8, op: 0 }, // yields to core
      { x: 116, y: 170, w: 328, h: 42, rx: 7, op: 0.9 },
      { x: 116, y: 226, w: 328, h: 42, rx: 7, op: 0.9 },
      { x: 116, y: 282, w: 328, h: 42, rx: 7, op: 0.9 },
      { x: 116, y: 338, w: 328, h: 42, rx: 7, op: 0.9 },
      { x: 116, y: 394, w: 328, h: 42, rx: 7, op: 0.9 },
    ],
    satellites: [
      { x: 136, y: 130, r: 4, op: 0.95, accent: 1 },
      { x: 136, y: 191, r: 3.5, op: 0.85, accent: 1 },
      { x: 136, y: 247, r: 3.5, op: 0.72, accent: 1 },
      { x: 136, y: 303, r: 3.5, op: 0.62, accent: 1 },
      { x: 136, y: 359, r: 3.5, op: 0.55, accent: 1 },
      { x: 136, y: 415, r: 3.5, op: 0.5, accent: 1 },
    ],
    tiltX: 2,
    tiltY: -3,
    docDetail: 0,
    noiseDetail: 0,
    cardDetail: 0,
    ecoDetail: 0,
    philoDetail: 1,
    markDetail: 0,
  },

  // 5: CHAPTER 06 — THE CLOSING (Final Toolbox geometric identity)
  {
    frame: { x: 150, y: 140, w: 260, h: 260, rx: 46, op: 0.96 },
    core: { x: 194, y: 224, w: 172, h: 36, rx: 10, op: 1, accent: 1 },
    panels: [
      // Handle arch above the box
      { x: 234, y: 178, w: 92, h: 34, rx: 10, op: 0.92 },
      // Lower body container
      { x: 194, y: 274, w: 172, h: 82, rx: 12, op: 0.92 },
      // Left precision compartment
      { x: 210, y: 292, w: 62, h: 46, rx: 6, op: 0.45 },
      // Right precision compartment
      { x: 288, y: 292, w: 62, h: 46, rx: 6, op: 0.45 },
      // Subtle center latch
      { x: 266, y: 252, w: 28, h: 18, rx: 5, op: 0.95, accent: 1 },
      // Baseline rule
      { x: 224, y: 428, w: 112, h: 2, rx: 1, op: 0.35 },
    ],
    satellites: [
      { x: 150, y: 140, r: 2.5, op: 0 },
      { x: 410, y: 140, r: 2.5, op: 0 },
      { x: 280, y: 88, r: 3, op: 0.4, accent: 1 },
      { x: 280, y: 452, r: 3, op: 0.4, accent: 1 },
      { x: 98, y: 270, r: 3, op: 0.3 },
      { x: 462, y: 270, r: 3, op: 0.3 },
    ],
    tiltX: 0,
    tiltY: 0,
    docDetail: 0,
    noiseDetail: 0,
    cardDetail: 0,
    ecoDetail: 0,
    philoDetail: 0,
    markDetail: 1,
  },
];

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function easeInOutCubic(t: number): number {
  const x = clamp01(t);
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function lerpBox(a: Box, b: Box, t: number): Box {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    w: lerp(a.w, b.w, t),
    h: lerp(a.h, b.h, t),
    rx: lerp(a.rx, b.rx, t),
    op: lerp(a.op, b.op, t),
    accent: lerp(a.accent ?? 0, b.accent ?? 0, t),
  };
}

function lerpPt(a: Pt, b: Pt, t: number): Pt {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    r: lerp(a.r, b.r, t),
    op: lerp(a.op, b.op, t),
    accent: lerp(a.accent ?? 0, b.accent ?? 0, t),
  };
}

function sampleStage(progress: number): StageState {
  const scaled = clamp01(progress) * (STAGES.length - 1);
  const idx = Math.min(STAGES.length - 2, Math.floor(scaled));
  const localT = easeInOutCubic(scaled - idx);
  const a = STAGES[idx]!;
  const b = STAGES[idx + 1]!;

  return {
    frame: lerpBox(a.frame, b.frame, localT),
    core: lerpBox(a.core, b.core, localT),
    panels: [
      lerpBox(a.panels[0], b.panels[0], localT),
      lerpBox(a.panels[1], b.panels[1], localT),
      lerpBox(a.panels[2], b.panels[2], localT),
      lerpBox(a.panels[3], b.panels[3], localT),
      lerpBox(a.panels[4], b.panels[4], localT),
      lerpBox(a.panels[5], b.panels[5], localT),
    ],
    satellites: [
      lerpPt(a.satellites[0], b.satellites[0], localT),
      lerpPt(a.satellites[1], b.satellites[1], localT),
      lerpPt(a.satellites[2], b.satellites[2], localT),
      lerpPt(a.satellites[3], b.satellites[3], localT),
      lerpPt(a.satellites[4], b.satellites[4], localT),
      lerpPt(a.satellites[5], b.satellites[5], localT),
    ],
    tiltX: lerp(a.tiltX, b.tiltX, localT),
    tiltY: lerp(a.tiltY, b.tiltY, localT),
    docDetail: lerp(a.docDetail, b.docDetail, localT),
    noiseDetail: lerp(a.noiseDetail, b.noiseDetail, localT),
    cardDetail: lerp(a.cardDetail, b.cardDetail, localT),
    ecoDetail: lerp(a.ecoDetail, b.ecoDetail, localT),
    philoDetail: lerp(a.philoDetail, b.philoDetail, localT),
    markDetail: lerp(a.markDetail, b.markDetail, localT),
  };
}

function applyRect(el: SVGRectElement | null, box: Box) {
  if (!el) return;
  el.setAttribute('x', box.x.toFixed(2));
  el.setAttribute('y', box.y.toFixed(2));
  el.setAttribute('width', Math.max(0.5, box.w).toFixed(2));
  el.setAttribute('height', Math.max(0.5, box.h).toFixed(2));
  el.setAttribute('rx', box.rx.toFixed(2));
  el.style.opacity = box.op.toFixed(3);
  const acc = box.accent ?? 0;
  el.dataset.accent = acc > 0.35 ? '1' : '0';
}

const DOMAIN_LABELS = [
  { x: 130, y: 133, text: 'Productivity' },
  { x: 430, y: 133, text: 'Development' },
  { x: 110, y: 274, text: 'Networking' },
  { x: 450, y: 274, text: 'Education' },
  { x: 130, y: 415, text: 'Documents' },
  { x: 430, y: 415, text: 'Intelligence' },
];

const PRINCIPLE_ROWS = [
  { y: 196, idx: '01', label: 'Purposeful' },
  { y: 252, idx: '02', label: 'Intuitive' },
  { y: 308, idx: '03', label: 'Considered' },
  { y: 364, idx: '04', label: 'Accessible' },
  { y: 420, idx: '05', label: 'Consistent' },
];

export function AboutScene({ progressRef, staticStage, reducedMotion = false }: AboutSceneProps) {
  const wrapRef = useRef<HTMLDivElement | null>(null);
  const frameRef = useRef<SVGRectElement | null>(null);
  const coreRef = useRef<SVGRectElement | null>(null);
  const panelRefs = useRef<Array<SVGRectElement | null>>([]);
  const satRefs = useRef<Array<SVGCircleElement | null>>([]);
  const docLayerRef = useRef<SVGGElement | null>(null);
  const noiseLayerRef = useRef<SVGGElement | null>(null);
  const cardLayerRef = useRef<SVGGElement | null>(null);
  const ecoLinksLayerRef = useRef<SVGGElement | null>(null);
  const ecoLabelsLayerRef = useRef<SVGGElement | null>(null);
  const philoLayerRef = useRef<SVGGElement | null>(null);
  const markLayerRef = useRef<SVGGElement | null>(null);

  useEffect(() => {
    const prefersReduced =
      reducedMotion ||
      typeof staticStage === 'number' ||
      (typeof window !== 'undefined' &&
        typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    let pointerX = 0;
    let pointerY = 0;
    let smoothX = 0;
    let smoothY = 0;

    const onPointerMove = (event: PointerEvent) => {
      if (prefersReduced) return;
      pointerX = (event.clientX / Math.max(1, window.innerWidth)) * 2 - 1;
      pointerY = (event.clientY / Math.max(1, window.innerHeight)) * 2 - 1;
    };
    if (!prefersReduced) {
      window.addEventListener('pointermove', onPointerMove, { passive: true });
    }

    const fixedProgress =
      typeof staticStage === 'number'
        ? clamp01(staticStage / (STAGES.length - 1))
        : prefersReduced
          ? 0
          : null;

    let damped = fixedProgress ?? clamp01(progressRef.current ?? 0);
    let previous = performance.now();
    let elapsed = 0;
    let raf = 0;

    const paint = (p: number, breathe: number) => {
      const s = sampleStage(p);

      applyRect(frameRef.current, s.frame);
      applyRect(coreRef.current, s.core);

      for (let i = 0; i < 6; i += 1) {
        applyRect(panelRefs.current[i] ?? null, s.panels[i]!);
        const sat = satRefs.current[i];
        const pt = s.satellites[i]!;
        if (sat) {
          sat.setAttribute('cx', pt.x.toFixed(2));
          sat.setAttribute('cy', pt.y.toFixed(2));
          sat.setAttribute('r', pt.r.toFixed(2));
          sat.style.opacity = pt.op.toFixed(3);
          sat.dataset.accent = (pt.accent ?? 0) > 0.35 ? '1' : '0';
        }
      }

      if (docLayerRef.current) docLayerRef.current.style.opacity = s.docDetail.toFixed(3);
      if (noiseLayerRef.current) noiseLayerRef.current.style.opacity = s.noiseDetail.toFixed(3);
      if (cardLayerRef.current) cardLayerRef.current.style.opacity = s.cardDetail.toFixed(3);
      if (ecoLinksLayerRef.current) ecoLinksLayerRef.current.style.opacity = s.ecoDetail.toFixed(3);
      if (ecoLabelsLayerRef.current) ecoLabelsLayerRef.current.style.opacity = s.ecoDetail.toFixed(3);
      if (philoLayerRef.current) philoLayerRef.current.style.opacity = s.philoDetail.toFixed(3);
      if (markLayerRef.current) markLayerRef.current.style.opacity = s.markDetail.toFixed(3);

      if (wrapRef.current) {
        if (prefersReduced) {
          wrapRef.current.style.transform = 'none';
        } else {
          const rx = s.tiltX - smoothY * 4.5 + breathe * 1.1;
          const ry = s.tiltY + smoothX * 5.5;
          wrapRef.current.style.transform =
            `perspective(1100px) rotateX(${rx.toFixed(2)}deg) rotateY(${ry.toFixed(2)}deg)`;
        }
      }
    };

    const tick = (now: number) => {
      const dt = Math.min(0.05, Math.max(0.001, (now - previous) / 1000));
      previous = now;
      elapsed += dt;

      if (fixedProgress !== null) {
        paint(fixedProgress, 0);
        return;
      }

      const target = clamp01(progressRef.current ?? 0);
      const k = 1 - Math.pow(0.0012, dt);
      damped += (target - damped) * k;
      if (Math.abs(target - damped) < 0.0003) damped = target;

      smoothX += (pointerX - smoothX) * Math.min(1, dt * 4.5);
      smoothY += (pointerY - smoothY) * Math.min(1, dt * 4.5);

      paint(damped, Math.sin(elapsed * 0.75));
      raf = requestAnimationFrame(tick);
    };

    tick(performance.now());

    return () => {
      if (raf) cancelAnimationFrame(raf);
      if (!prefersReduced) {
        window.removeEventListener('pointermove', onPointerMove);
      }
    };
  }, [progressRef, reducedMotion, staticStage]);

  return (
    <div className="tb-about-visual-wrap" ref={wrapRef} aria-hidden="true">
      <svg
        className="tb-about-svg"
        viewBox="0 0 560 540"
        fill="none"
        xmlns="http://www.w3.org/2000/svg"
      >
        {/* Subtle editorial drafting crosshairs */}
        <g className="tb-svg-guides">
          <path d="M28 42h12M34 36v12" />
          <path d="M520 42h12M526 36v12" />
          <path d="M28 498h12M34 492v12" />
          <path d="M520 498h12M526 492v12" />
          <line x1="280" y1="26" x2="280" y2="38" />
          <line x1="280" y1="502" x2="280" y2="514" />
        </g>

        {/* Stage 4: Ecosystem connection web (sits behind nodes) */}
        <g ref={ecoLinksLayerRef} className="tb-svg-layer" style={{ opacity: 0 }}>
          {/* Hub to 6 domains */}
          <path
            className="tb-svg-link"
            d="M226 244 L194 129 M334 244 L366 129 M226 270 L168 270 M334 270 L392 270 M226 296 L194 411 M334 296 L366 411"
          />
          {/* Perimeter ring links */}
          <path
            className="tb-svg-link-soft"
            d="M194 129 L280 108 L366 129 M194 411 L280 432 L366 411 M134 166 L134 234 M426 166 L426 234 M134 306 L134 374 M426 306 L426 374"
          />
        </g>

        {/* Stage 6: Final identity concentric drafting rings */}
        <g ref={markLayerRef} className="tb-svg-layer" style={{ opacity: 0 }}>
          <circle cx="280" cy="270" r="182" className="tb-svg-ring" />
          <circle cx="280" cy="270" r="218" className="tb-svg-ring-faint" />
          <line x1="98" y1="270" x2="132" y2="270" className="tb-svg-link-soft" />
          <line x1="428" y1="270" x2="462" y2="270" className="tb-svg-link-soft" />
          <line x1="280" y1="88" x2="280" y2="122" className="tb-svg-link-soft" />
          <line x1="280" y1="418" x2="280" y2="452" className="tb-svg-link-soft" />
          <text x="280" y="476" textAnchor="middle" className="tb-svg-colophon">
            TOOLBOX
          </text>
        </g>

        {/* Reusable outer architectural frame */}
        <rect ref={frameRef} className="tb-svg-frame" />

        {/* Stage 2: Cluttered browser chrome & ad noise details */}
        <g ref={noiseLayerRef} className="tb-svg-layer" style={{ opacity: 0 }}>
          {/* Browser chrome separator & address bar */}
          <line x1="42" y1="118" x2="518" y2="118" className="tb-svg-hairline" />
          <rect x="116" y="96" width="230" height="15" rx="7.5" className="tb-svg-pill-wire" />
          {/* Crowded tab marks */}
          <rect x="360" y="97" width="44" height="13" rx="3" className="tb-svg-pill-wire" />
          <rect x="410" y="97" width="44" height="13" rx="3" className="tb-svg-pill-wire" />
          <rect x="460" y="97" width="40" height="13" rx="3" className="tb-svg-pill-wire" />
          {/* Ad banner diagonal hatch & labels */}
          <line x1="66" y1="136" x2="96" y2="168" className="tb-svg-hatch" />
          <line x1="96" y1="136" x2="66" y2="168" className="tb-svg-hatch" />
          <text x="112" y="156" className="tb-svg-noise-tag">
            SPONSORED BANNER
          </text>
          <text x="368" y="212" className="tb-svg-noise-tag">
            AD · 300×250
          </text>
          <line x1="368" y1="226" x2="484" y2="226" className="tb-svg-hatch" />
          <line x1="368" y1="238" x2="462" y2="238" className="tb-svg-hatch" />
          <line x1="368" y1="250" x2="476" y2="250" className="tb-svg-hatch" />
          {/* Cookie / popup clutter lines */}
          <text x="266" y="314" className="tb-svg-noise-tag">
            ACCEPT ALL COOKIES
          </text>
          <line x1="266" y1="330" x2="452" y2="330" className="tb-svg-hatch" />
          <line x1="266" y1="342" x2="424" y2="342" className="tb-svg-hatch" />
          <rect x="266" y="362" width="76" height="22" rx="4" className="tb-svg-pill-wire" />
          <rect x="352" y="362" width="108" height="22" rx="4" className="tb-svg-accent-pill" />
          {/* Sidebar noise bars */}
          <line x1="72" y1="208" x2="124" y2="208" className="tb-svg-hatch" />
          <line x1="72" y1="224" x2="116" y2="224" className="tb-svg-hatch" />
          <line x1="72" y1="240" x2="122" y2="240" className="tb-svg-hatch" />
          <line x1="72" y1="256" x2="110" y2="256" className="tb-svg-hatch" />
          <line x1="72" y1="272" x2="124" y2="272" className="tb-svg-hatch" />
          <line x1="72" y1="288" x2="114" y2="288" className="tb-svg-hatch" />
        </g>

        {/* Reusable central accent core */}
        <rect ref={coreRef} className="tb-svg-core" />

        {/* Reusable 6 modular panels (text lines -> ad clutter -> cards -> domains -> principles -> emblem) */}
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <rect
            key={index}
            ref={(el) => {
              panelRefs.current[index] = el;
            }}
            className="tb-svg-panel"
          />
        ))}

        {/* Stage 1: Single document internal illustration (minimal photo + title + footer) */}
        <g ref={docLayerRef} className="tb-svg-layer" style={{ opacity: 1 }}>
          {/* Top metadata rule */}
          <line x1="190" y1="102" x2="258" y2="102" className="tb-svg-accent-stroke" />
          <text x="370" y="106" textAnchor="end" className="tb-svg-micro">
            IMG → PDF
          </text>
          {/* Minimal mountain & sun inside the photo frame */}
          <circle cx="328" cy="162" r="14" className="tb-svg-accent-fill" />
          <path
            d="M192 238 L242 184 L284 218 L314 194 L368 238"
            className="tb-svg-ridge"
          />
          {/* Footer rule */}
          <line x1="190" y1="416" x2="244" y2="416" className="tb-svg-hairline" />
        </g>

        {/* Stage 3: Clean utility card internal micro-structure */}
        <g ref={cardLayerRef} className="tb-svg-layer" style={{ opacity: 0 }}>
          {/* Origin card (top-left) */}
          <line x1="88" y1="202" x2="162" y2="202" className="tb-svg-accent-stroke" />
          <line x1="88" y1="218" x2="142" y2="218" className="tb-svg-hairline" />
          <text x="184" y="168" textAnchor="end" className="tb-svg-micro-accent">
            01
          </text>
          {/* Remaining 5 clean utility cards */}
          {[
            { x: 234, y: 168, num: '02' },
            { x: 380, y: 168, num: '03' },
            { x: 88, y: 304, num: '04' },
            { x: 234, y: 304, num: '05' },
            { x: 380, y: 304, num: '06' },
          ].map((c) => (
            <g key={c.num}>
              <line x1={c.x} y1={c.y + 34} x2={c.x + 70} y2={c.y + 34} className="tb-svg-ink-stroke" />
              <line x1={c.x} y1={c.y + 50} x2={c.x + 48} y2={c.y + 50} className="tb-svg-hairline" />
              <text x={c.x + 96} y={c.y} textAnchor="end" className="tb-svg-micro">
                {c.num}
              </text>
            </g>
          ))}
        </g>

        {/* Stage 4: Ecosystem domain labels (sits cleanly above nodes) */}
        <g ref={ecoLabelsLayerRef} className="tb-svg-layer" style={{ opacity: 0 }}>
          {DOMAIN_LABELS.map((item) => (
            <text
              key={item.text}
              x={item.x}
              y={item.y}
              textAnchor="middle"
              className="tb-svg-label"
            >
              {item.text}
            </text>
          ))}
          <text x="280" y="274" textAnchor="middle" className="tb-svg-label-accent">
            CORE
          </text>
        </g>

        {/* Stage 5: Unified architectural philosophy structure */}
        <g ref={philoLayerRef} className="tb-svg-layer" style={{ opacity: 0 }}>
          <text x="156" y="134" className="tb-svg-label-accent">
            ARCHITECTURAL STANDARD
          </text>
          <text x="426" y="134" textAnchor="end" className="tb-svg-micro">
            05 PRINCIPLES
          </text>
          {PRINCIPLE_ROWS.map((row) => (
            <g key={row.idx}>
              <text x="156" y={row.y} className="tb-svg-philo-label">
                {row.label}
              </text>
              <line x1="274" y1={row.y - 4} x2="392" y2={row.y - 4} className="tb-svg-hairline" />
              <text x="426" y={row.y} textAnchor="end" className="tb-svg-micro">
                {row.idx}
              </text>
            </g>
          ))}
        </g>

        {/* Reusable satellite/index dots */}
        {[0, 1, 2, 3, 4, 5].map((index) => (
          <circle
            key={index}
            ref={(el) => {
              satRefs.current[index] = el;
            }}
            className="tb-svg-dot"
          />
        ))}
      </svg>
    </div>
  );
}
