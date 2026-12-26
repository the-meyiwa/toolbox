import { useEffect, useRef, useState } from 'react';
import type { ToolboxSDK } from '@sdk/types';
import './desktop-about.css';

/**
 * macOS-inspired "About Toolbox" window for Desktop Mode.
 *
 * Non-resizable compact window featuring a stationary, continuously morphing
 * geometric object that cycles through 10 distinct architectural phases,
 * followed by the version and developer credit.
 */

interface Box {
  x: number;
  y: number;
  w: number;
  h: number;
  rx: number;
  rot: number;
  op: number;
  accent?: number;
}

interface Dot {
  x: number;
  y: number;
  r: number;
  op: number;
  accent?: number;
}

interface Phase {
  name: string;
  ringR: number;
  ringOp: number;
  frame: Box;
  core: Box;
  parts: [Box, Box, Box, Box, Box, Box];
  dots: [Dot, Dot, Dot, Dot, Dot, Dot];
}

const PHASES: Phase[] = [
  // 01: Single Sheet (origin document)
  {
    name: 'Sheet',
    ringR: 86,
    ringOp: 0.22,
    frame: { x: 66, y: 40, w: 88, h: 140, rx: 10, rot: 0, op: 0.94 },
    core: { x: 78, y: 56, w: 64, h: 42, rx: 5, rot: 0, op: 1, accent: 1 },
    parts: [
      { x: 78, y: 110, w: 64, h: 3, rx: 1.5, rot: 0, op: 0.85 },
      { x: 78, y: 121, w: 56, h: 3, rx: 1.5, rot: 0, op: 0.7 },
      { x: 78, y: 132, w: 60, h: 3, rx: 1.5, rot: 0, op: 0.58 },
      { x: 78, y: 143, w: 48, h: 3, rx: 1.5, rot: 0, op: 0.46 },
      { x: 78, y: 154, w: 54, h: 3, rx: 1.5, rot: 0, op: 0.38 },
      { x: 78, y: 165, w: 32, h: 3, rx: 1.5, rot: 0, op: 0.3 },
    ],
    dots: [
      { x: 138, y: 166, r: 2.5, op: 0.85, accent: 1 },
      { x: 110, y: 24, r: 2, op: 0.35 },
      { x: 110, y: 196, r: 2, op: 0.35 },
      { x: 42, y: 110, r: 1.8, op: 0.2 },
      { x: 178, y: 110, r: 1.8, op: 0.2 },
      { x: 128, y: 70, r: 4.5, op: 0.85, accent: 1 },
    ],
  },

  // 02: Split Frame (dual-pane window)
  {
    name: 'Split',
    ringR: 90,
    ringOp: 0.2,
    frame: { x: 34, y: 56, w: 152, h: 108, rx: 12, rot: 0, op: 0.94 },
    core: { x: 96, y: 70, w: 78, h: 80, rx: 7, rot: 0, op: 1, accent: 0.8 },
    parts: [
      { x: 46, y: 70, w: 40, h: 80, rx: 6, rot: 0, op: 0.86 },
      { x: 54, y: 82, w: 24, h: 3, rx: 1.5, rot: 0, op: 0.7 },
      { x: 54, y: 94, w: 20, h: 3, rx: 1.5, rot: 0, op: 0.55 },
      { x: 54, y: 106, w: 24, h: 3, rx: 1.5, rot: 0, op: 0.45 },
      { x: 108, y: 86, w: 54, h: 24, rx: 4, rot: 0, op: 0.65 },
      { x: 108, y: 118, w: 54, h: 20, rx: 4, rot: 0, op: 0.5 },
    ],
    dots: [
      { x: 48, y: 63, r: 2, op: 0.7, accent: 1 },
      { x: 56, y: 63, r: 2, op: 0.45 },
      { x: 64, y: 63, r: 2, op: 0.35 },
      { x: 110, y: 26, r: 2, op: 0.25 },
      { x: 110, y: 194, r: 2, op: 0.25 },
      { x: 162, y: 82, r: 2.5, op: 0.65, accent: 1 },
    ],
  },

  // 03: Utility Triad (three vertical modules)
  {
    name: 'Triad',
    ringR: 88,
    ringOp: 0.22,
    frame: { x: 38, y: 54, w: 144, h: 112, rx: 14, rot: 0, op: 0.22 },
    core: { x: 46, y: 64, w: 38, h: 92, rx: 8, rot: 0, op: 1, accent: 1 },
    parts: [
      { x: 91, y: 64, w: 38, h: 92, rx: 8, rot: 0, op: 0.92 },
      { x: 136, y: 64, w: 38, h: 92, rx: 8, rot: 0, op: 0.92 },
      { x: 55, y: 82, w: 20, h: 3, rx: 1.5, rot: 0, op: 0.75, accent: 1 },
      { x: 100, y: 82, w: 20, h: 3, rx: 1.5, rot: 0, op: 0.65 },
      { x: 145, y: 82, w: 20, h: 3, rx: 1.5, rot: 0, op: 0.65 },
      { x: 91, y: 136, w: 38, h: 3, rx: 1.5, rot: 0, op: 0.28 },
    ],
    dots: [
      { x: 65, y: 140, r: 3, op: 0.95, accent: 1 },
      { x: 110, y: 140, r: 3, op: 0.55 },
      { x: 155, y: 140, r: 3, op: 0.55 },
      { x: 65, y: 44, r: 2, op: 0.35, accent: 1 },
      { x: 110, y: 44, r: 2, op: 0.35 },
      { x: 155, y: 44, r: 2, op: 0.35 },
    ],
  },

  // 04: Quad Matrix (2x2 balanced grid)
  {
    name: 'Matrix',
    ringR: 84,
    ringOp: 0.25,
    frame: { x: 48, y: 48, w: 124, h: 124, rx: 16, rot: 0, op: 0.32 },
    core: { x: 58, y: 58, w: 48, h: 48, rx: 9, rot: 0, op: 1, accent: 1 },
    parts: [
      { x: 114, y: 58, w: 48, h: 48, rx: 9, rot: 0, op: 0.92 },
      { x: 58, y: 114, w: 48, h: 48, rx: 9, rot: 0, op: 0.92 },
      { x: 114, y: 114, w: 48, h: 48, rx: 9, rot: 0, op: 0.92 },
      { x: 70, y: 80, w: 24, h: 3, rx: 1.5, rot: 0, op: 0.7, accent: 1 },
      { x: 126, y: 80, w: 24, h: 3, rx: 1.5, rot: 0, op: 0.55 },
      { x: 126, y: 136, w: 24, h: 3, rx: 1.5, rot: 0, op: 0.55 },
    ],
    dots: [
      { x: 82, y: 70, r: 2.8, op: 0.9, accent: 1 },
      { x: 138, y: 70, r: 2.5, op: 0.5 },
      { x: 82, y: 138, r: 2.5, op: 0.5 },
      { x: 138, y: 126, r: 2.5, op: 0.5 },
      { x: 110, y: 30, r: 2, op: 0.3 },
      { x: 110, y: 190, r: 2, op: 0.3 },
    ],
  },

  // 05: Diamond Prism (45-deg architectural geometry)
  {
    name: 'Prism',
    ringR: 86,
    ringOp: 0.36,
    frame: { x: 56, y: 56, w: 108, h: 108, rx: 16, rot: 45, op: 0.92 },
    core: { x: 82, y: 82, w: 56, h: 56, rx: 10, rot: 45, op: 1, accent: 1 },
    parts: [
      { x: 64, y: 64, w: 92, h: 92, rx: 14, rot: 0, op: 0.45 },
      { x: 94, y: 94, w: 32, h: 32, rx: 6, rot: 0, op: 0.85 },
      { x: 108, y: 36, w: 4, h: 18, rx: 2, rot: 0, op: 0.55, accent: 1 },
      { x: 108, y: 166, w: 4, h: 18, rx: 2, rot: 0, op: 0.55, accent: 1 },
      { x: 36, y: 108, w: 18, h: 4, rx: 2, rot: 0, op: 0.45 },
      { x: 166, y: 108, w: 18, h: 4, rx: 2, rot: 0, op: 0.45 },
    ],
    dots: [
      { x: 110, y: 110, r: 4, op: 0.95, accent: 1 },
      { x: 110, y: 24, r: 2.5, op: 0.6, accent: 1 },
      { x: 110, y: 196, r: 2.5, op: 0.6, accent: 1 },
      { x: 24, y: 110, r: 2.5, op: 0.45 },
      { x: 196, y: 110, r: 2.5, op: 0.45 },
      { x: 110, y: 110, r: 10, op: 0.16, accent: 1 },
    ],
  },

  // 06: Radial Constellation (six-domain ecosystem)
  {
    name: 'Orbit',
    ringR: 72,
    ringOp: 0.42,
    frame: { x: 40, y: 40, w: 140, h: 140, rx: 70, rot: 0, op: 0.26 },
    core: { x: 92, y: 92, w: 36, h: 36, rx: 10, rot: 0, op: 1, accent: 1 },
    parts: [
      { x: 95, y: 32, w: 30, h: 22, rx: 6, rot: 0, op: 0.9 },
      { x: 152, y: 64, w: 30, h: 22, rx: 6, rot: 0, op: 0.9 },
      { x: 152, y: 134, w: 30, h: 22, rx: 6, rot: 0, op: 0.9 },
      { x: 95, y: 166, w: 30, h: 22, rx: 6, rot: 0, op: 0.9 },
      { x: 38, y: 134, w: 30, h: 22, rx: 6, rot: 0, op: 0.9 },
      { x: 38, y: 64, w: 30, h: 22, rx: 6, rot: 0, op: 0.9, accent: 0.6 },
    ],
    dots: [
      { x: 110, y: 43, r: 2.6, op: 0.85, accent: 1 },
      { x: 167, y: 75, r: 2.6, op: 0.7 },
      { x: 167, y: 145, r: 2.6, op: 0.7 },
      { x: 110, y: 177, r: 2.6, op: 0.85, accent: 1 },
      { x: 53, y: 145, r: 2.6, op: 0.7 },
      { x: 53, y: 75, r: 2.6, op: 0.7 },
    ],
  },

  // 07: Harmonic Stack (five principles)
  {
    name: 'Stack',
    ringR: 88,
    ringOp: 0.2,
    frame: { x: 44, y: 42, w: 132, h: 136, rx: 14, rot: 0, op: 0.92 },
    core: { x: 56, y: 54, w: 108, h: 18, rx: 5, rot: 0, op: 0.95, accent: 1 },
    parts: [
      { x: 56, y: 78, w: 108, h: 14, rx: 4, rot: 0, op: 0.88 },
      { x: 56, y: 98, w: 108, h: 14, rx: 4, rot: 0, op: 0.88 },
      { x: 56, y: 118, w: 108, h: 14, rx: 4, rot: 0, op: 0.88 },
      { x: 56, y: 138, w: 108, h: 14, rx: 4, rot: 0, op: 0.88 },
      { x: 56, y: 158, w: 108, h: 10, rx: 4, rot: 0, op: 0.76 },
      { x: 56, y: 158, w: 108, h: 10, rx: 4, rot: 0, op: 0 },
    ],
    dots: [
      { x: 64, y: 63, r: 2.4, op: 0.95, accent: 1 },
      { x: 64, y: 85, r: 2.2, op: 0.8, accent: 1 },
      { x: 64, y: 105, r: 2.2, op: 0.7, accent: 1 },
      { x: 64, y: 125, r: 2.2, op: 0.6, accent: 1 },
      { x: 64, y: 145, r: 2.2, op: 0.5, accent: 1 },
      { x: 156, y: 63, r: 2.2, op: 0.45 },
    ],
  },

  // 08: Aperture Lens (concentric nested precision)
  {
    name: 'Aperture',
    ringR: 92,
    ringOp: 0.34,
    frame: { x: 40, y: 40, w: 140, h: 140, rx: 32, rot: 0, op: 0.9 },
    core: { x: 88, y: 88, w: 44, h: 44, rx: 22, rot: 0, op: 1, accent: 1 },
    parts: [
      { x: 54, y: 54, w: 112, h: 112, rx: 28, rot: 12, op: 0.75 },
      { x: 68, y: 68, w: 84, h: 84, rx: 24, rot: 24, op: 0.62 },
      { x: 80, y: 80, w: 60, h: 60, rx: 30, rot: 0, op: 0.5 },
      { x: 108, y: 30, w: 4, h: 10, rx: 2, rot: 0, op: 0.55 },
      { x: 108, y: 180, w: 4, h: 10, rx: 2, rot: 0, op: 0.55 },
      { x: 30, y: 108, w: 10, h: 4, rx: 2, rot: 0, op: 0.55 },
    ],
    dots: [
      { x: 110, y: 110, r: 4.5, op: 0.95, accent: 1 },
      { x: 185, y: 110, r: 2.5, op: 0.6, accent: 1 },
      { x: 35, y: 110, r: 2.5, op: 0.45 },
      { x: 110, y: 35, r: 2.5, op: 0.45 },
      { x: 110, y: 185, r: 2.5, op: 0.45 },
      { x: 158, y: 62, r: 2.2, op: 0.5, accent: 1 },
    ],
  },

  // 09: Drafting Cross (Swiss precision grid)
  {
    name: 'Grid',
    ringR: 84,
    ringOp: 0.28,
    frame: { x: 46, y: 46, w: 128, h: 128, rx: 14, rot: 0, op: 0.55 },
    core: { x: 92, y: 92, w: 36, h: 36, rx: 6, rot: 0, op: 1, accent: 1 },
    parts: [
      { x: 96, y: 36, w: 28, h: 48, rx: 6, rot: 0, op: 0.9 },
      { x: 96, y: 136, w: 28, h: 48, rx: 6, rot: 0, op: 0.9 },
      { x: 36, y: 96, w: 48, h: 28, rx: 6, rot: 0, op: 0.9 },
      { x: 136, y: 96, w: 48, h: 28, rx: 6, rot: 0, op: 0.9 },
      { x: 54, y: 54, w: 24, h: 24, rx: 5, rot: 0, op: 0.45 },
      { x: 142, y: 142, w: 24, h: 24, rx: 5, rot: 0, op: 0.45 },
    ],
    dots: [
      { x: 66, y: 66, r: 2.5, op: 0.65, accent: 1 },
      { x: 154, y: 66, r: 2.5, op: 0.45 },
      { x: 66, y: 154, r: 2.5, op: 0.45 },
      { x: 154, y: 154, r: 2.5, op: 0.65, accent: 1 },
      { x: 110, y: 110, r: 3.2, op: 0.95, accent: 1 },
      { x: 110, y: 24, r: 2, op: 0.3 },
    ],
  },

  // 10: Toolbox Emblem (distilled final mark)
  {
    name: 'Toolbox',
    ringR: 88,
    ringOp: 0.32,
    frame: { x: 46, y: 46, w: 128, h: 128, rx: 28, rot: 0, op: 0.96 },
    core: { x: 68, y: 94, w: 84, h: 18, rx: 5, rot: 0, op: 1, accent: 1 },
    parts: [
      // Handle
      { x: 88, y: 70, w: 44, h: 18, rx: 6, rot: 0, op: 0.92 },
      // Lower body
      { x: 68, y: 118, w: 84, h: 38, rx: 7, rot: 0, op: 0.92 },
      // Left compartment
      { x: 76, y: 126, w: 30, h: 22, rx: 4, rot: 0, op: 0.48 },
      // Right compartment
      { x: 114, y: 126, w: 30, h: 22, rx: 4, rot: 0, op: 0.48 },
      // Center latch
      { x: 102, y: 108, w: 16, h: 10, rx: 3, rot: 0, op: 0.96, accent: 1 },
      // Subtle base rule
      { x: 84, y: 186, w: 52, h: 2, rx: 1, rot: 0, op: 0.32 },
    ],
    dots: [
      { x: 110, y: 22, r: 2.4, op: 0.5, accent: 1 },
      { x: 110, y: 198, r: 2.4, op: 0.5, accent: 1 },
      { x: 22, y: 110, r: 2.2, op: 0.35 },
      { x: 198, y: 110, r: 2.2, op: 0.35 },
      { x: 110, y: 113, r: 1.8, op: 0.85, accent: 1 },
      { x: 110, y: 110, r: 0.5, op: 0 },
    ],
  },
];

const PHASE_DURATION_MS = 2800;
const DWELL_RATIO = 0.52;

function lerp(a: number, b: number, t: number): number {
  return a + (b - a) * t;
}

function easeInOutCubic(t: number): number {
  const x = Math.min(1, Math.max(0, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
}

function lerpBox(a: Box, b: Box, t: number): Box {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    w: lerp(a.w, b.w, t),
    h: lerp(a.h, b.h, t),
    rx: lerp(a.rx, b.rx, t),
    rot: lerp(a.rot, b.rot, t),
    op: lerp(a.op, b.op, t),
    accent: lerp(a.accent ?? 0, b.accent ?? 0, t),
  };
}

function lerpDot(a: Dot, b: Dot, t: number): Dot {
  return {
    x: lerp(a.x, b.x, t),
    y: lerp(a.y, b.y, t),
    r: lerp(a.r, b.r, t),
    op: lerp(a.op, b.op, t),
    accent: lerp(a.accent ?? 0, b.accent ?? 0, t),
  };
}

function applyBox(el: SVGRectElement | null, box: Box) {
  if (!el) return;
  el.setAttribute('x', box.x.toFixed(2));
  el.setAttribute('y', box.y.toFixed(2));
  el.setAttribute('width', Math.max(0.5, box.w).toFixed(2));
  el.setAttribute('height', Math.max(0.5, box.h).toFixed(2));
  el.setAttribute('rx', box.rx.toFixed(2));
  if (Math.abs(box.rot) > 0.01) {
    const cx = box.x + box.w / 2;
    const cy = box.y + box.h / 2;
    el.setAttribute('transform', `rotate(${box.rot.toFixed(2)} ${cx.toFixed(2)} ${cy.toFixed(2)})`);
  } else {
    el.removeAttribute('transform');
  }
  el.style.opacity = box.op.toFixed(3);
  el.dataset.accent = (box.accent ?? 0) > 0.35 ? '1' : '0';
}

function applyDot(el: SVGCircleElement | null, dot: Dot) {
  if (!el) return;
  el.setAttribute('cx', dot.x.toFixed(2));
  el.setAttribute('cy', dot.y.toFixed(2));
  el.setAttribute('r', Math.max(0.4, dot.r).toFixed(2));
  el.style.opacity = dot.op.toFixed(3);
  el.dataset.accent = (dot.accent ?? 0) > 0.35 ? '1' : '0';
}

export default function DesktopAboutApp({ sdk }: { sdk: ToolboxSDK }) {
  const ringRef = useRef<SVGCircleElement | null>(null);
  const frameRef = useRef<SVGRectElement | null>(null);
  const coreRef = useRef<SVGRectElement | null>(null);
  const partRefs = useRef<Array<SVGRectElement | null>>([]);
  const dotRefs = useRef<Array<SVGCircleElement | null>>([]);
  const clockOffsetRef = useRef(0);

  const [activePhase, setActivePhase] = useState(0);
  const activePhaseRef = useRef(0);

  const [reducedMotion] = useState(
    () =>
      typeof window !== 'undefined' &&
      typeof window.matchMedia === 'function' &&
      window.matchMedia('(prefers-reduced-motion: reduce)').matches,
  );

  const version = sdk.app.version || '2.0.0';

  const paintPhase = (phaseA: Phase, phaseB: Phase, t: number) => {
    if (ringRef.current) {
      ringRef.current.setAttribute('r', lerp(phaseA.ringR, phaseB.ringR, t).toFixed(2));
      ringRef.current.style.opacity = lerp(phaseA.ringOp, phaseB.ringOp, t).toFixed(3);
    }
    applyBox(frameRef.current, lerpBox(phaseA.frame, phaseB.frame, t));
    applyBox(coreRef.current, lerpBox(phaseA.core, phaseB.core, t));
    for (let i = 0; i < 6; i += 1) {
      applyBox(partRefs.current[i] ?? null, lerpBox(phaseA.parts[i]!, phaseB.parts[i]!, t));
      applyDot(dotRefs.current[i] ?? null, lerpDot(phaseA.dots[i]!, phaseB.dots[i]!, t));
    }
  };

  useEffect(() => {
    if (reducedMotion) {
      const target = PHASES[9]!;
      paintPhase(target, target, 0);
      setActivePhase(9);
      activePhaseRef.current = 9;
      return;
    }

    let raf = 0;
    const startedAt = performance.now();
    const totalCycle = PHASES.length * PHASE_DURATION_MS;

    const tick = (now: number) => {
      const elapsed = (now - startedAt + clockOffsetRef.current) % totalCycle;
      const safeElapsed = elapsed < 0 ? elapsed + totalCycle : elapsed;
      const phaseIdx = Math.floor(safeElapsed / PHASE_DURATION_MS) % PHASES.length;
      const nextIdx = (phaseIdx + 1) % PHASES.length;
      const localFrac = (safeElapsed % PHASE_DURATION_MS) / PHASE_DURATION_MS;

      const morphT =
        localFrac <= DWELL_RATIO
          ? 0
          : easeInOutCubic((localFrac - DWELL_RATIO) / (1 - DWELL_RATIO));

      paintPhase(PHASES[phaseIdx]!, PHASES[nextIdx]!, morphT);

      const displayIdx = morphT > 0.55 ? nextIdx : phaseIdx;
      if (displayIdx !== activePhaseRef.current) {
        activePhaseRef.current = displayIdx;
        setActivePhase(displayIdx);
      }

      raf = requestAnimationFrame(tick);
    };

    raf = requestAnimationFrame(tick);
    return () => cancelAnimationFrame(raf);
  }, [reducedMotion]);

  const jumpToPhase = (index: number) => {
    if (reducedMotion) {
      const target = PHASES[index]!;
      paintPhase(target, target, 0);
      activePhaseRef.current = index;
      setActivePhase(index);
      return;
    }
    const totalCycle = PHASES.length * PHASE_DURATION_MS;
    const currentIdx = activePhaseRef.current;
    const delta = ((index - currentIdx + PHASES.length) % PHASES.length) * PHASE_DURATION_MS;
    clockOffsetRef.current = (clockOffsetRef.current + delta) % totalCycle;
  };

  return (
    <div className="tb-desk-about">
      <div className="tb-desk-about-stage" aria-hidden="true">
        <svg className="tb-desk-about-svg" viewBox="0 0 220 220" fill="none">
          <g className="tb-da-guides">
            <path d="M14 20h6M17 17v6" />
            <path d="M200 20h6M203 17v6" />
            <path d="M14 200h6M17 197v6" />
            <path d="M200 200h6M203 197v6" />
          </g>
          <circle ref={ringRef} cx="110" cy="110" r="86" className="tb-da-ring" />
          <rect ref={frameRef} className="tb-da-frame" />
          <rect ref={coreRef} className="tb-da-core" />
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <rect
              key={i}
              ref={(el) => {
                partRefs.current[i] = el;
              }}
              className="tb-da-part"
            />
          ))}
          {[0, 1, 2, 3, 4, 5].map((i) => (
            <circle
              key={i}
              ref={(el) => {
                dotRefs.current[i] = el;
              }}
              className="tb-da-dot"
            />
          ))}
        </svg>
      </div>

      <div className="tb-desk-about-phases" role="tablist" aria-label="Object phases">
        {PHASES.map((phase, index) => (
          <button
            key={phase.name}
            type="button"
            role="tab"
            aria-selected={activePhase === index}
            aria-label={`Phase ${index + 1}: ${phase.name}`}
            title={`${String(index + 1).padStart(2, '0')} · ${phase.name}`}
            className={`tb-desk-about-phase-dot ${activePhase === index ? 'is-active' : ''}`}
            onClick={() => jumpToPhase(index)}
          />
        ))}
      </div>

      <div className="tb-desk-about-meta">
        <h1 className="tb-desk-about-title">Toolbox</h1>
        <p className="tb-desk-about-line">
          Toolbox version {version}.
        </p>
        <p className="tb-desk-about-credit">
          Developed by Madselkie
        </p>
      </div>
    </div>
  );
}
