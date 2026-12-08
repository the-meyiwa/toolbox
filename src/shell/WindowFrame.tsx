import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { Badge, Icon } from '@design/index';
import type { ToolboxKernel } from '@kernel/kernel';
import type { WindowBounds, WindowRecord } from '@kernel/window-manager/window-manager';
import { AppWindowHost } from '@runtime/hosts/AppWindowHost';
import type { AppRuntime } from '@runtime/lifecycle';
import type { AppManifest } from '@runtime/manifest';
import { AppIconView } from './AppIconView';

export interface WindowFrameProps {
  kernel: ToolboxKernel;
  runtime: AppRuntime;
  win: WindowRecord;
  app?: AppManifest;
  focused: boolean;
  onDragStateChange: (active: boolean) => void;
  onWindowContextMenu: (event: ReactMouseEvent, windowId: string) => void;
}

type ResizeDirection = 'n' | 's' | 'e' | 'w' | 'nw' | 'ne' | 'sw' | 'se';

export function WindowFrame({
  kernel,
  runtime,
  win,
  app,
  focused,
  onDragStateChange,
  onWindowContextMenu,
}: WindowFrameProps) {
  const isMinimized = win.state === 'minimized';
  const isMaximized = win.state === 'maximized';
  const isFullscreen = win.state === 'fullscreen';

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('button')) return;

    kernel.windows.focusWindow(win.id);
    let startX = event.clientX;
    let startY = event.clientY;
    let originX = win.bounds.x;
    let originY = win.bounds.y;
    const wasExpanded = win.state === 'maximized' || win.state === 'fullscreen';
    const ratioX = Math.min(
      0.85,
      Math.max(0.15, (startX - win.bounds.x) / Math.max(1, win.bounds.width)),
    );
    let restoredFromDrag = false;
    let moved = false;

    onDragStateChange(true);

    const onMove = (moveEv: PointerEvent) => {
      const dx = moveEv.clientX - startX;
      const dy = moveEv.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;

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
          startX = moveEv.clientX;
          startY = moveEv.clientY;
        }
      } else {
        kernel.windows.moveWindow(win.id, originX + dx, originY + dy);
      }
    };

    const finishDrag = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
      onDragStateChange(false);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
  };

  const startResize = (dir: ResizeDirection) => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !win.resizable || isMaximized || isFullscreen) return;
    event.stopPropagation();
    kernel.windows.focusWindow(win.id);

    const startX = event.clientX;
    const startY = event.clientY;
    const origin: WindowBounds = { ...win.bounds };

    onDragStateChange(true);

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
        const nextH = Math.max(win.minHeight, origin.height - dy);
        y = origin.y + (origin.height - nextH);
        height = nextH;
      }

      kernel.windows.resizeWindow(win.id, { x, y, width, height });
    };

    const finishResize = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finishResize);
      window.removeEventListener('pointercancel', finishResize);
      onDragStateChange(false);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finishResize);
    window.addEventListener('pointercancel', finishResize);
  };

  return (
    <section
      className={`tb-window ${focused ? 'is-focused' : ''} ${isMaximized ? 'is-maximized' : ''} ${isFullscreen ? 'is-fullscreen' : ''} ${win.alwaysOnTop ? 'is-pinned' : ''} ${win.attention ? 'is-attention' : ''} ${isMinimized ? 'is-minimized' : ''}`.trim()}
      role="dialog"
      aria-label={win.title}
      aria-hidden={isMinimized || undefined}
      hidden={isMinimized}
      data-window-id={win.id}
      data-app-id={win.appId}
      style={{
        left: win.bounds.x,
        top: win.bounds.y,
        width: win.bounds.width,
        height: win.bounds.height,
        zIndex: win.zIndex,
        display: isMinimized ? 'none' : undefined,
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
          <AppIconView icon={app?.icon || { kind: 'builtin', name: 'apps' }} size={13} />
          <span className="tb-window-title-text">{win.title}</span>
          {win.badge ? <Badge>{win.badge}</Badge> : null}
        </div>

        <div className="tb-window-util-controls">
          {win.maximizable ? (
            <button
              type="button"
              className={`tb-win-btn ${isFullscreen ? 'is-pinned' : ''}`.trim()}
              aria-label={
                isFullscreen ? `Exit Fullscreen ${win.title}` : `Enter Fullscreen ${win.title}`
              }
              aria-pressed={isFullscreen}
              title={isFullscreen ? 'Exit Fullscreen (Esc)' : 'Enter Fullscreen (Alt+F)'}
              onClick={() => kernel.windows.toggleFullscreen(win.id)}
            >
              <Icon name={isFullscreen ? 'restore' : 'externalLink'} size={12} />
            </button>
          ) : null}
          <button
            type="button"
            className={`tb-win-btn ${win.alwaysOnTop ? 'is-pinned' : ''}`.trim()}
            aria-label={
              win.alwaysOnTop ? `Unpin ${win.title} from top` : `Keep ${win.title} always on top`
            }
            aria-pressed={Boolean(win.alwaysOnTop)}
            title={win.alwaysOnTop ? 'Unpin Always on Top' : 'Always on Top'}
            onClick={() => kernel.windows.toggleAlwaysOnTop(win.id)}
          >
            <Icon name="pin" size={12} />
          </button>
        </div>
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
}
