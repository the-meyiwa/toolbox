import {
  memo,
  useEffect,
  useLayoutEffect,
  useRef,
  useState,
  type MouseEvent as ReactMouseEvent,
  type PointerEvent as ReactPointerEvent,
} from 'react';
import { Icon } from '@design/index';
import type { ToolboxKernel } from '@kernel/kernel';
import type {
  WindowBounds,
  WindowDisplayState,
  WindowRecord,
} from '@kernel/window-manager/window-manager';
import { AppWindowHost } from '@runtime/hosts/AppWindowHost';
import type { AppRuntime } from '@runtime/lifecycle';
import { useStoreSelector } from './useStore';
import {
  buildMinimizeKeyframes,
  buildRestoreKeyframes,
  clearWindowThumbnailRect,
  prefersReducedWindowMotion,
  recordWindowThumbnailRect,
  resolveMinimizeTargetRect,
  WINDOW_MINIMIZE_DURATION_MS,
  WINDOW_MINIMIZE_EASING,
} from './window-motion';

export interface WindowFrameProps {
  kernel: ToolboxKernel;
  runtime: AppRuntime;
  win: WindowRecord;
  focused: boolean;
  onDragStateChange: (active: boolean) => void;
  onWindowContextMenu: (event: ReactMouseEvent, windowId: string) => void;
}

type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

const TOPBAR_HEIGHT = 32;

export const WindowFrame = memo(function WindowFrame({
  kernel,
  runtime,
  win,
  focused,
  onDragStateChange,
  onWindowContextMenu,
}: WindowFrameProps) {
  const frameRef = useRef<HTMLElement>(null);
  const activeAnimRef = useRef<Animation | null>(null);
  const prevStateRef = useRef<WindowDisplayState>(win.state);
  const lastVisibleBoundsRef = useRef<WindowBounds>(win.bounds);
  const [animPhase, setAnimPhase] = useState<'idle' | 'minimizing' | 'restoring'>('idle');

  const reduceMotion = useStoreSelector(kernel.settings.store, (s) => s.reduceMotion);
  const isMinimized = win.state === 'minimized';
  const isMaximized = win.state === 'maximized';
  const isFullscreen = win.state === 'fullscreen';

  if (!isMinimized) {
    lastVisibleBoundsRef.current = win.bounds;
  }

  // Cleanup any in-flight WAAPI animation & cached thumbnail rect on unmount / workspace switch
  useEffect(() => {
    const winId = win.id;
    return () => {
      if (activeAnimRef.current) {
        try {
          activeAnimRef.current.cancel();
        } catch {
          /* ignore */
        }
        activeAnimRef.current = null;
      }
      clearWindowThumbnailRect(winId);
    };
  }, [win.id]);

  // Coordinated Stage Manager-style GPU-accelerated spatial minimize & restore transitions
  useLayoutEffect(() => {
    const prevState = prevStateRef.current;
    prevStateRef.current = win.state;

    const toMinimized = prevState !== 'minimized' && win.state === 'minimized';
    const fromMinimized = prevState === 'minimized' && win.state !== 'minimized';
    if (!toMinimized && !fromMinimized) return;

    const el = frameRef.current;

    // Capture live interpolated transform if interrupting an in-flight reverse animation
    let interruptedTransform: string | undefined;
    if (activeAnimRef.current) {
      if (el && typeof window !== 'undefined' && typeof window.getComputedStyle === 'function') {
        const computed = window.getComputedStyle(el).transform;
        if (computed && computed !== 'none') interruptedTransform = computed;
      }
      try {
        activeAnimRef.current.cancel();
      } catch {
        /* ignore */
      }
      activeAnimRef.current = null;
    }

    if (
      !el ||
      typeof el.animate !== 'function' ||
      prefersReducedWindowMotion(reduceMotion)
    ) {
      setAnimPhase('idle');
      return;
    }

    if (toMinimized) {
      const sourceBounds = lastVisibleBoundsRef.current;
      const targetRect = resolveMinimizeTargetRect(win.id, win.appId);
      recordWindowThumbnailRect(win.id, targetRect);

      // Keep frame visible & non-interactive while flying smoothly into the thumbnail
      el.hidden = false;
      el.style.display = 'flex';
      setAnimPhase('minimizing');

      const anim = el.animate(
        buildMinimizeKeyframes(sourceBounds, targetRect, interruptedTransform),
        {
          duration: WINDOW_MINIMIZE_DURATION_MS,
          easing: WINDOW_MINIMIZE_EASING,
          fill: 'forwards',
        },
      );
      activeAnimRef.current = anim;

      const finish = () => {
        if (activeAnimRef.current !== anim) return;
        activeAnimRef.current = null;
        try {
          anim.cancel();
        } catch {
          /* ignore */
        }
        setAnimPhase('idle');
      };
      anim.onfinish = finish;
      anim.oncancel = () => {
        if (activeAnimRef.current === anim) {
          activeAnimRef.current = null;
        }
      };
      return;
    }

    // Restoring from minimized -> emerge smoothly from thumbnail back to desktop bounds
    const targetRect = resolveMinimizeTargetRect(win.id, win.appId);
    el.hidden = false;
    el.style.display = '';
    setAnimPhase('restoring');

    const anim = el.animate(
      buildRestoreKeyframes(win.bounds, targetRect, interruptedTransform),
      {
        duration: WINDOW_MINIMIZE_DURATION_MS,
        easing: WINDOW_MINIMIZE_EASING,
        fill: 'none',
      },
    );
    activeAnimRef.current = anim;

    const finish = () => {
      if (activeAnimRef.current !== anim) return;
      activeAnimRef.current = null;
      setAnimPhase('idle');
    };
    anim.onfinish = finish;
    anim.oncancel = () => {
      if (activeAnimRef.current === anim) {
        activeAnimRef.current = null;
      }
    };
  }, [reduceMotion, win.appId, win.bounds, win.id, win.state]);

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('button')) return;

    kernel.windows.focusWindow(win.id);
    const el = frameRef.current;
    const viewport = kernel.windows.store.getState().viewport;
    let startX = event.clientX;
    let startY = event.clientY;
    let originX = win.bounds.x;
    let originY = win.bounds.y;
    let currentWidth = win.bounds.width;
    let currentX = originX;
    let currentY = originY;
    const wasExpanded = win.state === 'maximized' || win.state === 'fullscreen';
    const ratioX = Math.min(
      0.85,
      Math.max(0.15, (startX - win.bounds.x) / Math.max(1, win.bounds.width)),
    );
    let restoredFromDrag = false;
    let moved = false;
    let rafId = 0;

    const applyTransform = () => {
      rafId = 0;
      if (el) {
        el.style.transform = `translate3d(${currentX}px, ${currentY}px, 0)`;
      }
    };

    const onMove = (moveEv: PointerEvent) => {
      const dx = moveEv.clientX - startX;
      const dy = moveEv.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 3) return;
      if (!moved) {
        moved = true;
        onDragStateChange(true);
        el?.classList.add('is-interacting');
      }

      if (wasExpanded && !restoredFromDrag) {
        restoredFromDrag = true;
        const restored = kernel.windows.beginDragRestore(
          win.id,
          moveEv.clientX,
          moveEv.clientY,
          ratioX,
        );
        if (restored) {
          originX = restored.x;
          originY = restored.y;
          currentWidth = restored.width;
          currentX = restored.x;
          currentY = restored.y;
          startX = moveEv.clientX;
          startY = moveEv.clientY;
        }
        return;
      }

      const maxX = Math.max(0, viewport.width - 80);
      const maxY = Math.max(TOPBAR_HEIGHT, viewport.height - 66);
      currentX = Math.min(Math.max(Math.round(originX + dx), -currentWidth + 80), maxX);
      currentY = Math.min(Math.max(Math.round(originY + dy), TOPBAR_HEIGHT), maxY);

      if (typeof requestAnimationFrame === 'function') {
        if (!rafId) rafId = requestAnimationFrame(applyTransform);
      } else {
        applyTransform();
      }
    };

    const finishDrag = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
      if (rafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      if (moved) {
        el?.classList.remove('is-interacting');
        onDragStateChange(false);
        kernel.windows.moveWindow(win.id, currentX, currentY);
      }
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
  };

  const startResize = (dir: ResizeDirection) => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !win.resizable || isMaximized || isFullscreen) return;
    event.stopPropagation();
    kernel.windows.focusWindow(win.id);

    const el = frameRef.current;
    const viewport = kernel.windows.store.getState().viewport;
    const startX = event.clientX;
    const startY = event.clientY;
    const origin: WindowBounds = { ...win.bounds };
    let pending: WindowBounds = { ...origin };
    let changed = false;
    let rafId = 0;

    const applyResize = () => {
      rafId = 0;
      if (el) {
        el.style.transform = `translate3d(${pending.x}px, ${pending.y}px, 0)`;
        el.style.width = `${pending.width}px`;
        el.style.height = `${pending.height}px`;
      }
    };

    onDragStateChange(true);
    el?.classList.add('is-interacting');

    const onMove = (moveEv: PointerEvent) => {
      const dx = moveEv.clientX - startX;
      const dy = moveEv.clientY - startY;
      let { x, y, width, height } = origin;

      if (dir.includes('e')) width = Math.max(win.minWidth, origin.width + dx);
      if (dir.includes('s')) height = Math.max(win.minHeight, origin.height + dy);
      if (dir.includes('w')) {
        const nextW = Math.max(win.minWidth, origin.width - dx);
        x = origin.x + (origin.width - nextW);
        width = nextW;
      }
      if (dir.includes('n')) {
        const clampedTop = Math.max(TOPBAR_HEIGHT, origin.y + dy);
        const nextH = Math.max(win.minHeight, origin.y + origin.height - clampedTop);
        y = origin.y + origin.height - nextH;
        height = nextH;
      }

      x = Math.max(0, Math.round(x));
      y = Math.max(TOPBAR_HEIGHT, Math.round(y));
      width = Math.min(Math.round(width), Math.max(win.minWidth, viewport.width - x));
      height = Math.min(Math.round(height), Math.max(win.minHeight, viewport.height - y));

      pending = { x, y, width, height };
      changed = true;

      if (typeof requestAnimationFrame === 'function') {
        if (!rafId) rafId = requestAnimationFrame(applyResize);
      } else {
        applyResize();
      }
    };

    const finishResize = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finishResize);
      window.removeEventListener('pointercancel', finishResize);
      if (rafId && typeof cancelAnimationFrame === 'function') {
        cancelAnimationFrame(rafId);
      }
      el?.classList.remove('is-interacting');
      onDragStateChange(false);
      if (changed) {
        kernel.windows.resizeWindow(win.id, pending);
      }
    };

    window.addEventListener('pointermove', onMove, { passive: true });
    window.addEventListener('pointerup', finishResize);
    window.addEventListener('pointercancel', finishResize);
  };

  const isHiddenInDom = isMinimized && animPhase !== 'minimizing';
  const isWindowAnimating = animPhase !== 'idle';

  return (
    <section
      ref={frameRef}
      className={`tb-window ${focused ? 'is-focused' : ''} ${isMaximized ? 'is-maximized' : ''} ${isFullscreen ? 'is-fullscreen' : ''} ${win.alwaysOnTop ? 'is-pinned' : ''} ${win.attention ? 'is-attention' : ''} ${isMinimized ? 'is-minimized' : ''} ${isWindowAnimating ? 'is-window-animating' : ''}`.trim()}
      role="dialog"
      aria-label={win.title}
      aria-hidden={isMinimized || undefined}
      hidden={isHiddenInDom}
      data-window-id={win.id}
      data-app-id={win.appId}
      data-window-anim={animPhase}
      style={{
        transform: `translate3d(${win.bounds.x}px, ${win.bounds.y}px, 0)`,
        width: win.bounds.width,
        height: win.bounds.height,
        zIndex: win.zIndex,
        display: isHiddenInDom ? 'none' : undefined,
      }}
      onPointerDown={() => {
        if (!focused) kernel.windows.focusWindow(win.id);
      }}
    >
      <div
        className="tb-window-titlebar"
        onPointerDown={startDrag}
        onDoubleClick={() => {
          if (win.maximizable) kernel.windows.toggleMaximize(win.id);
        }}
        onContextMenu={(e) => {
          e.preventDefault();
          e.stopPropagation();
          onWindowContextMenu(e, win.id);
        }}
      >
        <div className="tb-win-traffic">
          <button
            type="button"
            className="tb-traffic-btn tb-traffic-close"
            aria-label={`Close ${win.title}`}
            title="Close"
            onClick={() => {
              void runtime.closeInstance(win.instanceId);
            }}
          >
            <span className="tb-traffic-glyph">
              <Icon name="close" size={8} />
            </span>
          </button>
          <button
            type="button"
            className="tb-traffic-btn tb-traffic-min"
            aria-label={`Minimize ${win.title}`}
            title="Minimize"
            onClick={() => kernel.windows.minimizeWindow(win.id)}
          >
            <span className="tb-traffic-glyph">
              <Icon name="minimize" size={8} />
            </span>
          </button>
          {win.maximizable ? (
            <button
              type="button"
              className="tb-traffic-btn tb-traffic-max"
              aria-label={isMaximized ? `Restore ${win.title}` : `Maximize ${win.title}`}
              title={isMaximized ? 'Restore' : 'Maximize'}
              onClick={() => kernel.windows.toggleMaximize(win.id)}
            >
              <span className="tb-traffic-glyph">
                <Icon name={isMaximized ? 'restore' : 'maximize'} size={8} />
              </span>
            </button>
          ) : null}
        </div>

        <div className="tb-window-title-center">
          <span className="tb-window-title-text">{win.title}</span>
        </div>

        <div className="tb-window-title-spacer" aria-hidden="true" />
      </div>

      <div className="tb-window-body">
        {!focused ? (
          <div
            className="tb-window-focus-shield"
            onPointerDown={() => kernel.windows.focusWindow(win.id)}
          />
        ) : null}

        <AppWindowHost runtime={runtime} instanceId={win.instanceId} />
      </div>

      {win.resizable && !isMaximized && !isFullscreen ? (
        <>
          <div className="tb-resize-handle tb-resize-n" onPointerDown={startResize('n')} />
          <div className="tb-resize-handle tb-resize-s" onPointerDown={startResize('s')} />
          <div className="tb-resize-handle tb-resize-e" onPointerDown={startResize('e')} />
          <div className="tb-resize-handle tb-resize-w" onPointerDown={startResize('w')} />
          <div className="tb-resize-handle tb-resize-nw" onPointerDown={startResize('nw')} />
          <div className="tb-resize-handle tb-resize-ne" onPointerDown={startResize('ne')} />
          <div className="tb-resize-handle tb-resize-sw" onPointerDown={startResize('sw')} />
          <div className="tb-resize-handle tb-resize-se" onPointerDown={startResize('se')} />
        </>
      ) : null}
    </section>
  );
});
