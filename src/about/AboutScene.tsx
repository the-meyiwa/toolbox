import { useEffect, useRef } from 'react';
import * as THREE from 'three';

/**
 * The About page's centrepiece.
 *
 * A single sheet of 2,400 points — a page, a picture — folds itself into the
 * outline of an app window, then disperses into a quiet constellation. One
 * continuous morph, driven by the hero's scroll progress, so the story the
 * copy tells and the object on screen move together.
 *
 * The morph is damped and scroll-tied: it can be scrubbed backwards, never
 * cuts mid-way, and always settles on the exact end state.
 */

export interface AboutSceneProps {
  /** The sticky stage the canvas fills. */
  stageRef: React.RefObject<HTMLDivElement | null>;
  /** 0..1 scroll progress through the hero, written by the page. */
  progressRef: React.RefObject<number>;
  reducedMotion?: boolean;
}

const COUNT = 2400;
const COLS = 64;
const ROWS = Math.ceil(COUNT / COLS);

const SHEET_WIDTH = 4.6;
const SHEET_HEIGHT = 2.9;

const WINDOW_HALF_W = 2.5;
const WINDOW_HALF_H = 1.65;
const WINDOW_CORNER = 0.42;

const clamp01 = (value: number) => Math.min(1, Math.max(0, value));

function smoothstep(edge0: number, edge1: number, x: number): number {
  const t = clamp01((x - edge0) / (edge1 - edge0));
  return t * t * (3 - 2 * t);
}

function signedRoundRectDistance(x: number, y: number, hw: number, hh: number, r: number): number {
  const qx = Math.abs(x) - (hw - r);
  const qy = Math.abs(y) - (hh - r);
  const ax = Math.max(qx, 0);
  const ay = Math.max(qy, 0);
  return Math.min(Math.max(qx, qy), 0) + Math.hypot(ax, ay) - r;
}

/** Sample the rounded-rectangle outline as a closed loop of points. */
function roundedRectLoop(hw: number, hh: number, r: number, cornerSteps = 12): THREE.Vector3[] {
  const corners = [
    { cx: hw - r, cy: hh - r, start: 0 },
    { cx: -(hw - r), cy: hh - r, start: Math.PI / 2 },
    { cx: -(hw - r), cy: -(hh - r), start: Math.PI },
    { cx: hw - r, cy: -(hh - r), start: Math.PI * 1.5 },
  ];
  const points: [number, number][] = [];
  for (const corner of corners) {
    for (let s = 0; s <= cornerSteps; s += 1) {
      const angle = corner.start + (s / cornerSteps) * (Math.PI / 2);
      points.push([corner.cx + Math.cos(angle) * r, corner.cy + Math.sin(angle) * r]);
    }
  }
  return points.map(([x, y]) => new THREE.Vector3(x, y, 0.01));
}

export function AboutScene({ stageRef, progressRef, reducedMotion = false }: AboutSceneProps) {
  const canvasRef = useRef<HTMLCanvasElement | null>(null);

  useEffect(() => {
    const canvas = canvasRef.current;
    const stage = stageRef.current;
    if (!canvas || !stage) return;

    const prefersReduced =
      reducedMotion ||
      (typeof window.matchMedia === 'function' &&
        window.matchMedia('(prefers-reduced-motion: reduce)').matches);

    const renderer = new THREE.WebGLRenderer({
      canvas,
      alpha: true,
      antialias: true,
      powerPreference: 'high-performance',
    });
    renderer.setClearColor(0x000000, 0);
    renderer.setPixelRatio(Math.min(window.devicePixelRatio || 1, 2));

    const scene = new THREE.Scene();
    const camera = new THREE.PerspectiveCamera(40, 1, 0.1, 100);
    camera.position.set(0, 0, 8);
    camera.lookAt(0, 0, 0);

    // Read the ink + accent straight from the design tokens, so light/dark match.
    const rootStyle = getComputedStyle(document.documentElement);
    const inkHex = (rootStyle.getPropertyValue('--tb-text') || '#202123').trim() || '#202123';
    const accentHex = (rootStyle.getPropertyValue('--tb-accent') || '#466b9b').trim() || '#466b9b';
    const ink = new THREE.Color(inkHex);
    const accent = new THREE.Color(accentHex);

    // Deterministic pseudo-random so the composition is identical on every visit.
    let seed = 1337;
    const rand = () => {
      seed = (seed * 16807) % 2147483647;
      return (seed - 1) / 2147483646;
    };

    const sheet = new Float32Array(COUNT * 3);
    const windowTarget = new Float32Array(COUNT * 3);
    const cloud = new Float32Array(COUNT * 3);
    const colors = new Float32Array(COUNT * 3);

    // ---------- Layout 1: the sheet (a flat page, tiny z-jitter) ----------
    for (let i = 0; i < COUNT; i += 1) {
      const col = i % COLS;
      const row = Math.floor(i / COLS);
      const u = col / (COLS - 1);
      const v = ROWS <= 1 ? 0.5 : row / (ROWS - 1);
      const sx = (u - 0.5) * (SHEET_WIDTH - 0.24) + (rand() - 0.5) * 0.03;
      const sy = (v - 0.5) * (SHEET_HEIGHT - 0.24) + (rand() - 0.5) * 0.03;
      const sz = (rand() - 0.5) * 0.034;
      const ix = i * 3;
      sheet[ix] = sx;
      sheet[ix + 1] = sy;
      sheet[ix + 2] = sz;
    }

    // ---------- Layout 2: the window (the sheet hollows into a frame) ----------
    // Points that sat near the sheet's edge are projected onto a rounded
    // rectangle outline; the rest contract into a quiet interior.
    for (let i = 0; i < COUNT; i += 1) {
      const ix = i * 3;
      const sx = sheet[ix] ?? 0;
      const sy = sheet[ix + 1] ?? 0;
      const d = signedRoundRectDistance(sx, sy, WINDOW_HALF_W, WINDOW_HALF_H, WINDOW_CORNER);
      if (d > -0.26) {
        const eps = 0.001;
        const gx =
          signedRoundRectDistance(sx + eps, sy, WINDOW_HALF_W, WINDOW_HALF_H, WINDOW_CORNER) -
          signedRoundRectDistance(sx - eps, sy, WINDOW_HALF_W, WINDOW_HALF_H, WINDOW_CORNER);
        const gy =
          signedRoundRectDistance(sx, sy + eps, WINDOW_HALF_W, WINDOW_HALF_H, WINDOW_CORNER) -
          signedRoundRectDistance(sx, sy - eps, WINDOW_HALF_W, WINDOW_HALF_H, WINDOW_CORNER);
        const len = Math.hypot(gx, gy) || 1;
        windowTarget[ix] = sx - (d * gx) / len;
        windowTarget[ix + 1] = sy - (d * gy) / len;
        windowTarget[ix + 2] = (rand() - 0.5) * 0.02;
      } else {
        windowTarget[ix] = sx * 0.9;
        windowTarget[ix + 1] = sy * 0.9;
        windowTarget[ix + 2] = (rand() - 0.5) * 0.14;
      }
    }

    // ---------- Layout 3: the constellation (a Fibonacci sphere) ----------
    for (let i = 0; i < COUNT; i += 1) {
      const ix = i * 3;
      const idx = i + 0.5;
      const phi = Math.acos(1 - (2 * idx) / COUNT);
      const theta = Math.PI * (1 + Math.sqrt(5)) * idx;
      const radius = 2.02 + (rand() - 0.5) * 0.34;
      // A slightly flattened spheroid reads as a line of thought, not a ball.
      cloud[ix] = Math.cos(theta) * Math.sin(phi) * radius * 1.28;
      cloud[ix + 1] = Math.sin(theta) * Math.sin(phi) * radius * 0.82;
      cloud[ix + 2] = Math.cos(phi) * radius * 0.86;
    }

    // ---------- Colour: mostly ink, a restrained accent minority ----------
    for (let i = 0; i < COUNT; i += 1) {
      const ix = i * 3;
      const d = signedRoundRectDistance(
        sheet[ix] ?? 0,
        sheet[ix + 1] ?? 0,
        WINDOW_HALF_W,
        WINDOW_HALF_H,
        WINDOW_CORNER,
      );
      const isOutline = d > -0.26;
      const useAccent = (isOutline && rand() < 0.2) || rand() < 0.035;
      const c = useAccent ? accent : ink;
      colors[ix] = c.r;
      colors[ix + 1] = c.g;
      colors[ix + 2] = c.b;
    }

    const geometry = new THREE.BufferGeometry();
    const positionAttr = new THREE.BufferAttribute(new Float32Array(sheet), 3);
    positionAttr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', positionAttr);
    geometry.setAttribute('color', new THREE.BufferAttribute(colors, 3));

    const pointsMaterial = new THREE.PointsMaterial({
      size: 0.052,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.88,
      depthWrite: false,
    });

    const points = new THREE.Points(geometry, pointsMaterial);

    // The hairline that completes the window as it forms.
    const loopPoints = roundedRectLoop(WINDOW_HALF_W * 1.02, WINDOW_HALF_H * 1.02, WINDOW_CORNER);
    const loopGeometry = new THREE.BufferGeometry().setFromPoints(loopPoints);
    const loopMaterial = new THREE.LineBasicMaterial({
      color: accent,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const loop = new THREE.LineLoop(loopGeometry, loopMaterial);

    const group = new THREE.Group();
    group.position.y = 0.42;
    group.add(points);
    group.add(loop);
    scene.add(group);

    // ---------- Sizing ----------
    const resize = () => {
      const w = stage.clientWidth;
      const h = stage.clientHeight;
      if (!w || !h) return;
      renderer.setSize(w, h, false);
      camera.aspect = w / h;
      // Pull back on narrow viewports so the sheet never clips.
      camera.position.z = 8 * Math.max(1, 1.3 / camera.aspect);
      camera.updateProjectionMatrix();
    };
    const resizeObserver = new ResizeObserver(resize);
    resizeObserver.observe(stage);
    resize();

    // ---------- Pointer parallax (gentle, damped) ----------
    let pointerX = 0;
    let pointerY = 0;
    let smoothX = 0;
    let smoothY = 0;
    const onPointerMove = (event: PointerEvent) => {
      pointerX = (event.clientX / window.innerWidth) * 2 - 1;
      pointerY = (event.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    // ---------- The morph ----------
    const posArray = positionAttr.array as Float32Array;
    let damped = prefersReduced ? 0.52 : 0;
    let elapsed = 0;
    let previous = performance.now();
    let raf = 0;

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - previous) / 1000));
      previous = now;
      elapsed += dt;

      const target = prefersReduced ? 0.52 : clamp01(progressRef.current ?? 0);
      // Frame-rate independent damping: the morph eases into every scroll
      // position and settles exactly on it — no snaps, no half-finished states.
      damped += (target - damped) * (1 - Math.pow(0.0015, dt));
      const p = damped;

      const wWindow = smoothstep(0.26, 0.46, p);
      const wCloud = smoothstep(0.68, 0.9, p);

      for (let i = 0; i < COUNT; i += 1) {
        const ix = i * 3;
        const sx = sheet[ix] ?? 0;
        const sy = sheet[ix + 1] ?? 0;
        const sz = sheet[ix + 2] ?? 0;
        const wx0 = windowTarget[ix] ?? 0;
        const wy0 = windowTarget[ix + 1] ?? 0;
        const wz0 = windowTarget[ix + 2] ?? 0;

        const wx = sx + (wx0 - sx) * wWindow;
        const wy = sy + (wy0 - sy) * wWindow;
        const wz = sz + (wz0 - sz) * wWindow;

        posArray[ix] = wx + ((cloud[ix] ?? 0) - wx) * wCloud;
        posArray[ix + 1] = wy + ((cloud[ix + 1] ?? 0) - wy) * wCloud;
        posArray[ix + 2] = wz + ((cloud[ix + 2] ?? 0) - wz) * wCloud;
      }
      positionAttr.needsUpdate = true;

      smoothX += (pointerX - smoothX) * 0.05;
      smoothY += (pointerY - smoothY) * 0.05;

      const tilt = 1 - wWindow;
      group.rotation.x = -0.52 * tilt + smoothY * 0.12;
      group.rotation.y = 0.42 * tilt + smoothX * 0.22 + elapsed * 0.045 * wCloud;
      group.scale.setScalar(1 + 0.04 * wCloud);

      // Hairline completes the window, then lets go as the constellation opens.
      loopMaterial.opacity = 0.55 * wWindow * (1 - wCloud);

      renderer.render(scene, camera);

      if (!prefersReduced) {
        raf = requestAnimationFrame(renderFrame);
      }
    };

    renderFrame(performance.now());

    return () => {
      cancelAnimationFrame(raf);
      resizeObserver.disconnect();
      window.removeEventListener('pointermove', onPointerMove);
      geometry.dispose();
      pointsMaterial.dispose();
      loopGeometry.dispose();
      loopMaterial.dispose();
      renderer.dispose();
    };
  }, [progressRef, reducedMotion, stageRef]);

  return <canvas ref={canvasRef} className="tb-about-canvas" aria-hidden="true" />;
}
