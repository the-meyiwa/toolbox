import type { WindowBounds } from '@kernel/window-manager/window-manager';

export const WINDOW_MINIMIZE_DURATION_MS = 390;
export const WINDOW_MINIMIZE_EASING = 'cubic-bezier(0.22, 1, 0.36, 1)';

export interface ThumbnailRect {
  left: number;
  top: number;
  width: number;
  height: number;
}

export interface SpatialTransitionGeometry {
  scale: number;
  destX: number;
  destY: number;
  fromTransform: string;
  toTransform: string;
}

const thumbnailRectCache = new Map<string, ThumbnailRect>();

function normalizeRect(rect: DOMRect | ThumbnailRect): ThumbnailRect | null {
  if (
    !rect ||
    !Number.isFinite(rect.left) ||
    !Number.isFinite(rect.top) ||
    !Number.isFinite(rect.width) ||
    !Number.isFinite(rect.height) ||
    rect.width <= 0 ||
    rect.height <= 0
  ) {
    return null;
  }
  return {
    left: rect.left,
    top: rect.top,
    width: rect.width,
    height: rect.height,
  };
}

export function recordWindowThumbnailRect(
  windowId: string,
  rect: DOMRect | ThumbnailRect | null | undefined,
): void {
  if (!windowId || !rect) return;
  const clean = normalizeRect(rect);
  if (clean) thumbnailRectCache.set(windowId, clean);
}

export function clearWindowThumbnailRect(windowId: string): void {
  thumbnailRectCache.delete(windowId);
}

export function prefersReducedWindowMotion(settingsReduceMotion: boolean): boolean {
  if (settingsReduceMotion) return true;
  if (typeof window !== 'undefined' && typeof window.matchMedia === 'function') {
    try {
      return window.matchMedia('(prefers-reduced-motion: reduce)').matches;
    } catch {
      return false;
    }
  }
  return false;
}

function queryVisibleRect(selector: string): ThumbnailRect | null {
  if (typeof document === 'undefined') return null;
  const el = document.querySelector<HTMLElement>(selector);
  if (!el) return null;
  return normalizeRect(el.getBoundingClientRect());
}

/**
 * Resolves the live viewport bounding box of a minimized window's thumbnail destination.
 * Checks Stage Manager strip (if present) -> Dock minimized window thumbnail -> cached
 * pre-restore thumbnail rect -> Dock app icon -> Dock container -> viewport fallback.
 */
export function resolveMinimizeTargetRect(windowId: string, appId: string): ThumbnailRect {
  const escapedWin = windowId.replace(/"/g, '\\"');
  const escapedApp = appId.replace(/"/g, '\\"');

  const stageRect = queryVisibleRect(`[data-stage-window-id="${escapedWin}"]`);
  if (stageRect) return stageRect;

  const dockMinRect = queryVisibleRect(`[data-minimized-window-id="${escapedWin}"]`);
  if (dockMinRect) return dockMinRect;

  const cached = thumbnailRectCache.get(windowId);
  if (cached) return cached;

  const dockAppRect = queryVisibleRect(`[data-dock-item-key="app:${escapedApp}"]`);
  if (dockAppRect) return dockAppRect;

  const dockRect = queryVisibleRect('[data-dock-dropzone="true"]');
  if (dockRect) {
    return {
      left: dockRect.left + Math.max(0, dockRect.width - 76),
      top: dockRect.top + Math.max(0, (dockRect.height - 38) / 2),
      width: 38,
      height: 38,
    };
  }

  const vw = typeof window !== 'undefined' ? window.innerWidth : 1280;
  const vh = typeof window !== 'undefined' ? window.innerHeight : 800;
  return {
    left: Math.round(vw * 0.5 - 19),
    top: Math.max(32, vh - 68),
    width: 38,
    height: 38,
  };
}

/**
 * Computes a uniform-scale, center-aligned spatial transform between a window's desktop
 * bounds and its thumbnail destination (transform-origin: 0 0). Preserves aspect ratio
 * and rectangular geometry with zero warping or Genie deformation.
 */
export function computeWindowMinimizeGeometry(
  bounds: WindowBounds,
  target: ThumbnailRect,
): SpatialTransitionGeometry {
  const w = Math.max(1, bounds.width);
  const h = Math.max(1, bounds.height);
  const scaleW = target.width / w;
  const scaleH = target.height / h;
  // Uniform scale keeps window proportions intact while landing cleanly on the thumbnail box
  const scale = Number(Math.max(0.08, Math.min(0.32, Math.max(scaleW, scaleH) * 1.15)).toFixed(4));

  const targetCenterX = target.left + target.width / 2;
  const targetCenterY = target.top + target.height / 2;
  const destX = Math.round((targetCenterX - (w * scale) / 2) * 100) / 100;
  const destY = Math.round((targetCenterY - (h * scale) / 2) * 100) / 100;

  return {
    scale,
    destX,
    destY,
    fromTransform: `translate3d(${bounds.x}px, ${bounds.y}px, 0) scale(1)`,
    toTransform: `translate3d(${destX}px, ${destY}px, 0) scale(${scale})`,
  };
}

export function buildMinimizeKeyframes(
  bounds: WindowBounds,
  target: ThumbnailRect,
  interruptedStartTransform?: string,
): Keyframe[] {
  const geom = computeWindowMinimizeGeometry(bounds, target);
  const startTransform = interruptedStartTransform || geom.fromTransform;
  return [
    { transform: startTransform, opacity: 1, offset: 0 },
    { opacity: 0.94, offset: 0.72 },
    { transform: geom.toTransform, opacity: 0, offset: 1 },
  ];
}

export function buildRestoreKeyframes(
  bounds: WindowBounds,
  target: ThumbnailRect,
  interruptedStartTransform?: string,
): Keyframe[] {
  const geom = computeWindowMinimizeGeometry(bounds, target);
  const startTransform = interruptedStartTransform || geom.toTransform;
  return [
    { transform: startTransform, opacity: interruptedStartTransform ? 0.85 : 0.14, offset: 0 },
    { opacity: 1, offset: 0.28 },
    { transform: geom.fromTransform, opacity: 1, offset: 1 },
  ];
}
