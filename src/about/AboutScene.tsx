import { useEffect, useRef } from 'react';
import * as THREE from 'three';

/**
 * The About page's three.js centrepiece: one continuous, scroll-driven morph
 * through three legible forms, built from 3,600 points.
 *
 *   1. The page      — an outline, a photo (sky, sun, mountain ridge), a title
 *                      bar, six lines of text and a footer.
 *   2. The window    — frame, three title dots, a title, a sidebar with a
 *                      selected row, a separator and six cards with inner text.
 *   3. The field     — twelve tool tiles, each with a centre mark, receding in
 *                      perspective: the Store around the first tool.
 */

export interface AboutSceneProps {
  stageRef: React.RefObject<HTMLDivElement | null>;
  progressRef: React.RefObject<number>;
  reducedMotion?: boolean;
}

const COUNT = 3600;

const clamp01 = (v: number) => (v < 0 ? 0 : v > 1 ? 1 : v);

function smoothstep(a: number, b: number, x: number): number {
  const t = clamp01((x - a) / (b - a));
  return t * t * (3 - 2 * t);
}

type Seg = { len: number; at: (u: number) => [number, number] };

function roundedRectPerimeter(hw: number, hh: number, r: number): Seg[] {
  const sx = Math.max(0.0001, 2 * (hw - r));
  const sy = Math.max(0.0001, 2 * (hh - r));
  const arc = (Math.PI / 2) * r;
  return [
    { len: sx, at: (u) => [-(hw - r) + u * sx, hh] },
    {
      len: arc,
      at: (u) => {
        const a = Math.PI / 2 - u * (Math.PI / 2);
        return [hw - r + Math.cos(a) * r, hh - r + Math.sin(a) * r];
      },
    },
    { len: sy, at: (u) => [hw, hh - r - u * sy] },
    {
      len: arc,
      at: (u) => {
        const a = -u * (Math.PI / 2);
        return [hw - r + Math.cos(a) * r, -(hh - r) + Math.sin(a) * r];
      },
    },
    { len: sx, at: (u) => [hw - r - u * sx, -hh] },
    {
      len: arc,
      at: (u) => {
        const a = -Math.PI / 2 - u * (Math.PI / 2);
        return [-(hw - r) + Math.cos(a) * r, -(hh - r) + Math.sin(a) * r];
      },
    },
    { len: sy, at: (u) => [-hw, -(hh - r) + u * sy] },
    {
      len: arc,
      at: (u) => {
        const a = Math.PI - u * (Math.PI / 2);
        return [-(hw - r) + Math.cos(a) * r, hh - r + Math.sin(a) * r];
      },
    },
  ];
}

function samplePerimeter(segs: Seg[], count: number, dx = 0, dy = 0): Float32Array {
  let total = 0;
  for (const s of segs) total += s.len;
  const out = new Float32Array(count * 3);
  for (let i = 0; i < count; i += 1) {
    let rem = (i / count) * total;
    let segIndex = segs.length - 1;
    for (let k = 0; k < segs.length; k += 1) {
      const s = segs[k] as Seg;
      if (rem <= s.len) {
        segIndex = k;
        break;
      }
      rem -= s.len;
    }
    const s = segs[segIndex] as Seg;
    const u = s.len <= 0 ? 0 : clamp01(rem / s.len);
    const pt = s.at(u);
    out[i * 3] = pt[0] + dx;
    out[i * 3 + 1] = pt[1] + dy;
    out[i * 3 + 2] = 0;
  }
  return out;
}

interface P {
  x: number;
  y: number;
  col: THREE.Color;
}

function loopList(hw: number, hh: number, r: number, n: number, col: THREE.Color, dx = 0, dy = 0): P[] {
  const arr = samplePerimeter(roundedRectPerimeter(hw, hh, r), n, dx, dy);
  const out: P[] = [];
  for (let i = 0; i < n; i += 1) {
    out.push({ x: arr[i * 3] ?? 0, y: arr[i * 3 + 1] ?? 0, col });
  }
  return out;
}

function lineList(x0: number, x1: number, y: number, n: number, col: THREE.Color): P[] {
  const out: P[] = [];
  for (let i = 0; i < n; i += 1) {
    const u = n <= 1 ? 0.5 : i / (n - 1);
    out.push({ x: x0 + (x1 - x0) * u, y, col });
  }
  return out;
}

function circleList(cx: number, cy: number, r: number, n: number, col: THREE.Color): P[] {
  const out: P[] = [];
  for (let i = 0; i < n; i += 1) {
    const a = (i / n) * Math.PI * 2;
    out.push({ x: cx + Math.cos(a) * r, y: cy + Math.sin(a) * r, col });
  }
  return out;
}

interface Fit {
  pos: Float32Array;
  col: Float32Array;
}

function fitList(list: P[], count: number): Fit {
  const pos = new Float32Array(count * 3);
  const col = new Float32Array(count * 3);
  const len = Math.max(1, list.length);
  for (let i = 0; i < count; i += 1) {
    const p = list[Math.min(len - 1, Math.floor((i * len) / count))];
    if (!p) continue;
    pos[i * 3] = p.x;
    pos[i * 3 + 1] = p.y;
    col[i * 3] = p.col.r;
    col[i * 3 + 1] = p.col.g;
    col[i * 3 + 2] = p.col.b;
  }
  return { pos, col };
}

interface Layouts {
  page: Fit;
  win: Fit;
  field: Fit;
}

function buildLayouts(ink: THREE.Color, accent: THREE.Color, bg: THREE.Color): Layouts {
  const soft = ink.clone().lerp(bg, 0.48);
  const sky = accent.clone().lerp(bg, 0.6);

  // ---------- 1. The page ----------
  const pageList: P[] = [];
  pageList.push(...loopList(1.3, 1.75, 0.22, 520, ink));

  // the photo: 40 x 30 dots with a sun, a ridge and sky
  for (let i = 0; i < 1200; i += 1) {
    const col = i % 40;
    const row = Math.floor(i / 40);
    const x = -1.0 + (col / 39) * 2.0;
    const y = 1.32 - (row / 29) * 0.87;
    const sdx = (x - 0.52) / 0.17;
    const sdy = (y - 0.98) / 0.085;
    const inSun = sdx * sdx + sdy * sdy <= 1;
    const ridge = 0.7 + 0.11 * Math.sin(x * 2.4 + 0.5) + 0.05 * Math.sin(x * 6.1);
    const c = inSun ? accent : y < ridge ? ink : sky;
    pageList.push({ x, y, col: c });
  }

  // title bar: two thick rows
  pageList.push(...lineList(-1.0, -0.25, 1.47, 120, ink));
  pageList.push(...lineList(-1.0, -0.25, 1.4, 120, ink));

  // six lines of text
  const fracs = [1, 1, 0.94, 1, 0.98, 0.62];
  for (let l = 0; l < 6; l += 1) {
    const y = 0.12 - l * 0.28;
    const f = fracs[l] ?? 1;
    pageList.push(...lineList(-1.0, -1.0 + 2.0 * f, y, 260, l < 2 ? ink : soft));
  }

  // footer line and page dot
  pageList.push(...lineList(-1.0, -0.55, -1.52, 70, soft));
  pageList.push(...circleList(1.0, -1.52, 0.03, 40, soft));

  // ---------- 2. The window ----------
  const winList: P[] = [];
  winList.push(...loopList(2.9, 1.75, 0.34, 520, ink));

  const cardCx = [-0.765, 0.575, 1.915];
  const cardCy = [0.13, -0.97];
  for (let c = 0; c < 6; c += 1) {
    const cx = cardCx[c % 3] ?? 0;
    const cy = cardCy[Math.floor(c / 3)] ?? 0;
    const cc = c === 0 ? accent : ink;
    winList.push(...loopList(0.56, 0.42, 0.1, 220, cc, cx, cy));
    winList.push(...lineList(cx - 0.4, cx + 0.24, cy + 0.12, 40, soft));
    winList.push(...lineList(cx - 0.4, cx + 0.4, cy - 0.08, 40, c === 0 ? accent : soft));
  }

  // title dots, title dash
  winList.push(...circleList(-2.68, 1.5, 0.065, 90, accent));
  winList.push(...circleList(-2.46, 1.5, 0.065, 90, accent));
  winList.push(...circleList(-2.24, 1.5, 0.065, 90, accent));
  winList.push(...lineList(-0.45, 0.45, 1.5, 80, soft));

  // sidebar rows + separator
  for (let r = 0; r < 8; r += 1) {
    winList.push(...lineList(-2.68, -1.88, 1.0 - r * 0.3, 110, r === 1 ? accent : soft));
  }
  for (let k = 0; k < 100; k += 1) {
    winList.push({ x: -1.6, y: 1.0 - (k / 99) * 2.5, col: soft });
  }

  // ---------- 3. The field: twelve tiles with a centre mark ----------
  const fieldList: P[] = [];
  const tileCx = [-2.475, -0.825, 0.825, 2.475];
  const tileCy = [1.15, 0, -1.15];
  for (let t = 0; t < 12; t += 1) {
    const cx = tileCx[t % 4] ?? 0;
    const cy = tileCy[Math.floor(t / 4)] ?? 0;
    const isAccent = t === 0 || t === 5;
    fieldList.push(...loopList(0.62, 0.4, 0.12, 240, isAccent ? accent : ink, cx, cy));
    fieldList.push(...lineList(cx - 0.22, cx + 0.22, cy, 60, isAccent ? accent : soft));
  }

  return {
    page: fitList(pageList, COUNT),
    win: fitList(winList, COUNT),
    field: fitList(fieldList, COUNT),
  };
}

function makeLoop(segs: Seg[], material: THREE.LineBasicMaterial): THREE.LineLoop {
  const arr = samplePerimeter(segs, 180);
  const pts: THREE.Vector3[] = [];
  for (let i = 0; i < 180; i += 1) {
    pts.push(new THREE.Vector3(arr[i * 3] ?? 0, arr[i * 3 + 1] ?? 0, 0));
  }
  return new THREE.LineLoop(new THREE.BufferGeometry().setFromPoints(pts), material);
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

    const rootStyle = getComputedStyle(document.documentElement);
    const readColor = (name: string, fallback: string) => {
      try {
        const raw = rootStyle.getPropertyValue(name).trim();
        if (raw) return new THREE.Color(raw);
      } catch {
        // fall through to the fallback
      }
      return new THREE.Color(fallback);
    };
    const ink = readColor('--tb-text', '#202123');
    const accent = readColor('--tb-accent', '#466b9b');
    const bg = readColor('--tb-bg', '#f5f5f3');

    const layouts = buildLayouts(ink, accent, bg);
    const pg = layouts.page.pos;
    const pc = layouts.page.col;
    const wg = layouts.win.pos;
    const wc = layouts.win.col;
    const fg = layouts.field.pos;
    const fc = layouts.field.col;

    const geometry = new THREE.BufferGeometry();
    const positionAttr = new THREE.BufferAttribute(new Float32Array(pg), 3);
    positionAttr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('position', positionAttr);
    const colorAttr = new THREE.BufferAttribute(new Float32Array(pc), 3);
    colorAttr.setUsage(THREE.DynamicDrawUsage);
    geometry.setAttribute('color', colorAttr);

    const pointsMaterial = new THREE.PointsMaterial({
      size: 0.05,
      sizeAttenuation: true,
      vertexColors: true,
      transparent: true,
      opacity: 0.9,
      depthWrite: false,
    });
    const points = new THREE.Points(geometry, pointsMaterial);

    const pageHairlineMat = new THREE.LineBasicMaterial({
      color: ink,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const windowHairlineMat = new THREE.LineBasicMaterial({
      color: ink,
      transparent: true,
      opacity: 0,
      depthWrite: false,
    });
    const pageHairline = makeLoop(roundedRectPerimeter(1.3, 1.75, 0.22), pageHairlineMat);
    const windowHairline = makeLoop(roundedRectPerimeter(2.9, 1.75, 0.34), windowHairlineMat);

    const group = new THREE.Group();
    group.position.y = 0.7;
    group.add(points);
    group.add(pageHairline);
    group.add(windowHairline);
    scene.add(group);

        // Framing is a layout, written in fractions of the stage:
        //  - wide stages put the object in the right half and leave the left
        //    column to the copy, so the two never collide;
        //  - narrow stages centre the object and lift it to leave the copy below.
        const frameState = { shiftX: 0, baseScale: 1, offsetY: 0 };
        const FIELD_WIDTH = 6.19;

        const resize = () => {
          const w = stage.clientWidth;
          const h = stage.clientHeight;
          if (!w || !h) return;
          renderer.setSize(w, h, false);
          const aspect = w / h;
          camera.aspect = aspect;
          camera.position.z = 8 * Math.max(1, 1.3 / aspect);
          camera.updateProjectionMatrix();

          const halfH = Math.tan((camera.fov * Math.PI) / 360) * camera.position.z;
          const halfW = halfH * aspect;
          const wide = smoothstep(1.0, 1.25, aspect);
          const desktopScale = Math.min(0.95, (0.5 * 2 * halfW) / FIELD_WIDTH);

          frameState.shiftX = wide * 0.34 * halfW;
          frameState.baseScale = 1 + (desktopScale - 1) * wide;
          frameState.offsetY = (1 - wide) * 0.3 * halfH;
        };
        const resizeObserver = new ResizeObserver(resize);
        resizeObserver.observe(stage);
        resize();

    let pointerX = 0;
    let pointerY = 0;
    let smoothX = 0;
    let smoothY = 0;
    const onPointerMove = (event: PointerEvent) => {
      pointerX = (event.clientX / window.innerWidth) * 2 - 1;
      pointerY = (event.clientY / window.innerHeight) * 2 - 1;
    };
    window.addEventListener('pointermove', onPointerMove, { passive: true });

    const posArr = positionAttr.array as Float32Array;
    const colArr = colorAttr.array as Float32Array;
    let damped = prefersReduced ? 0.52 : 0;
    let elapsed = 0;
    let previous = performance.now();
    let raf = 0;

    const renderFrame = (now: number) => {
      const dt = Math.min(0.05, Math.max(0, (now - previous) / 1000));
      previous = now;
      elapsed += dt;

      const target = prefersReduced ? 0.52 : clamp01(progressRef.current ?? 0);
      damped += (target - damped) * (1 - Math.pow(0.0015, dt));
      const p = damped;

        // Timeline synced to the beats in AboutPage: the page becomes the
        // cluttered window as beat 01 leaves, and the window becomes the tile
        // field as beat 02 leaves.
        const wWindow = smoothstep(0.255, 0.5, p);
        const wField = smoothstep(0.565, 0.8, p);

      for (let i = 0; i < COUNT; i += 1) {
        const ix = i * 3;
        const px = pg[ix] ?? 0;
        const py = pg[ix + 1] ?? 0;
        const wx = wg[ix] ?? 0;
        const wy = wg[ix + 1] ?? 0;
        const fx = fg[ix] ?? 0;
        const fy = fg[ix + 1] ?? 0;
        const ax = px + (wx - px) * wWindow;
        const ay = py + (wy - py) * wWindow;
        posArr[ix] = ax + (fx - ax) * wField;
        posArr[ix + 1] = ay + (fy - ay) * wField;
        posArr[ix + 2] = 0;

        let cr = (pc[ix] ?? 0) + ((wc[ix] ?? 0) - (pc[ix] ?? 0)) * wWindow;
        cr = cr + ((fc[ix] ?? 0) - cr) * wField;
        let cg = (pc[ix + 1] ?? 0) + ((wc[ix + 1] ?? 0) - (pc[ix + 1] ?? 0)) * wWindow;
        cg = cg + ((fc[ix + 1] ?? 0) - cg) * wField;
        let cb = (pc[ix + 2] ?? 0) + ((wc[ix + 2] ?? 0) - (pc[ix + 2] ?? 0)) * wWindow;
        cb = cb + ((fc[ix + 2] ?? 0) - cb) * wField;
        colArr[ix] = cr;
        colArr[ix + 1] = cg;
        colArr[ix + 2] = cb;
      }
      positionAttr.needsUpdate = true;
      colorAttr.needsUpdate = true;

      smoothX += (pointerX - smoothX) * 0.05;
      smoothY += (pointerY - smoothY) * 0.05;

      const pageTiltX = -0.34;
      const pageTiltY = 0.42;
      const fieldTiltY = -0.24 + Math.sin(elapsed * 0.3) * 0.07;
      const breathe = Math.sin(elapsed * 0.45) * 0.018;
      group.rotation.x = pageTiltX * (1 - wWindow) * (1 - wField) + -0.58 * wField + smoothY * 0.1 + breathe;
      group.rotation.y = pageTiltY * (1 - wWindow) * (1 - wField) + fieldTiltY * wField + smoothX * 0.16;
          // The page starts a touch smaller and opens up into the window;
          // the field is the widest form of the three.
          const settle = (0.92 + 0.08 * wWindow) * (1 + 0.03 * wField);
          group.scale.setScalar(frameState.baseScale * settle);
          group.position.x = frameState.shiftX;
          group.position.y = frameState.offsetY + 0.12 * wWindow;

      pageHairlineMat.opacity = 0.16 * (1 - wWindow);
      windowHairlineMat.opacity = 0.22 * wWindow * (1 - wField);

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
      pageHairline.geometry.dispose();
      pageHairlineMat.dispose();
      windowHairline.geometry.dispose();
      windowHairlineMat.dispose();
      renderer.dispose();
    };
  }, [progressRef, reducedMotion, stageRef]);

  return <canvas ref={canvasRef} className="tb-about-canvas" aria-hidden="true" />;
}
