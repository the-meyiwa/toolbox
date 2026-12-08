import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { Badge, Icon } from '@design/index';
import type { ToolboxKernel } from '@kernel/kernel';
import type { SnapZone, WindowBounds, WindowRecord } from '@kernel/window-manager/window-manager';
import { AppWindowHost } from '@runtime/hosts/AppWindowHost';
import type { AppRuntime } from '@runtime/lifecycle';
import type { AppManifest } from '@runtime/manifest';
import { AppIconView } from './AppIconView';

export type SnapPreview = 'max' | SnapZone | null;

export interface WindowFrameProps {
  kernel: ToolboxKernel;
  runtime: AppRuntime;
  win: WindowRecord;
  app?: AppManifest;
  focused: boolean;
  onDragStateChange: (active: boolean, snapPreview: SnapPreview) => void;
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

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('button')) return;

    kernel.windows.focusWindow(win.id);
    let startX = event.clientX;
    let startY = event.clientY;
    let originX = win.bounds.x;
    let originY = win.bounds.y;
    const wasMaxOrSnap = win.state === 'maximized' || win.state.startsWith('snapped-');
    const ratioX = Math.min(
      0.85,
      Math.max(0.15, (startX - win.bounds.x) / Math.max(1, win.bounds.width)),
    );
    let restoredFromDrag = false;
    let moved = false;
    let snapTarget: SnapPreview = null;

    onDragStateChange(true, null);

    const onMove = (moveEv: PointerEvent) => {
      const dx = moveEv.clientX - startX;
      const dy = moveEv.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;

      if (wasMaxOrSnap && !restoredFromDrag) {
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

      const { width: vw, height: vh } = kernel.windows.store.getState().viewport;
      const nearLeft = moveEv.clientX <= 18;
      const nearRight = moveEv.clientX >= vw - 18;
      const nearTop = moveEv.clientY <= 44;
      const nearBottom = moveEv.clientY >= vh - 76;

      if (win.resizable && ((nearLeft && moveEv.clientY <= 120) || (nearTop && moveEv.clientX <= 96))) {
        snapTarget = 'top-left';
      } else if (
        win.resizable &&
        ((nearRight && moveEv.clientY <= 120) || (nearTop && moveEv.clientX >= vw - 96))
      ) {
        snapTarget = 'top-right';
      } else if (
        win.resizable &&
        ((nearLeft && moveEv.clientY >= vh - 160) || (nearBottom && moveEv.clientX <= 96))
      ) {
        snapTarget = 'bottom-left';
      } else if (
        win.resizable &&
        ((nearRight && moveEv.clientY >= vh - 160) || (nearBottom && moveEv.clientX >= vw - 96))
      ) {
        snapTarget = 'bottom-right';
      } else if (nearTop && win.maximizable) {
        snapTarget = 'max';
      } else if (nearLeft && win.resizable) {
        snapTarget = 'left';
      } else if (nearRight && win.resizable) {
        snapTarget = 'right';
      } else {
        snapTarget = null;
      }

      onDragStateChange(true, snapTarget);
    };

    const finishDrag = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', finishDrag);
      window.removeEventListener('pointercancel', finishDrag);
      onDragStateChange(false, null);
      if (snapTarget === 'max') kernel.windows.toggleMaximize(win.id);
      else if (snapTarget) kernel.windows.snapWindow(win.id, snapTarget);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finishDrag);
    window.addEventListener('pointercancel', finishDrag);
  };

  const startResize = (dir: ResizeDirection) => (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0 || !win.resizable || isMaximized) return;
    event.stopPropagation();
    kernel.windows.focusWindow(win.id);

    const startX = event.clientX;
    const startY = event.clientY;
    const origin: WindowBounds = { ...win.bounds };

    onDragStateChange(true, null);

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
      onDragStateChange(false, null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', finishResize);
    window.addEventListener('pointercancel', finishResize);
  };

  return (
    <section
      className={`tb-window ${focused ? 'is-focused' : ''} ${isMaximized ? 'is-maximized' : ''} ${win.alwaysOnTop ? 'is-pinned' : ''} ${win.attention ? 'is-attention' : ''} ${isMinimized ? 'is-minimized' : ''}`.trim()}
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
        <div className="tb-window-title-left">
          <AppIconView icon={app?.icon || { kind: 'builtin', name: 'apps' }} size={14} />
          <span className="tb-window-title-text">{win.title}</span>
          {win.badge ? <Badge>{win.badge}</Badge> : null}
        </div>
        <div className="tb-window-controls">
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
          <button
            type="button"
            className="tb-win-btn"
            aria-label={`Minimize ${win.title}`}
            onClick={() => kernel.windows.minimizeWindow(win.id)}
          >
            <Icon name="minimize" size={13} />
          </button>
          {win.maximizable ? (
            <button
              type="button"
              className="tb-win-btn"
              aria-label={isMaximized ? `Restore ${win.title}` : `Maximize ${win.title}`}
              onClick={() => kernel.windows.toggleMaximize(win.id)}
            >
              <Icon name={isMaximized ? 'restore' : 'maximize'} size={12} />
            </button>
          ) : null}
          <button
            type="button"
            className="tb-win-btn tb-win-btn--close"
            aria-label={`Close ${win.title}`}
            onClick={() => {
              void runtime.closeInstance(win.instanceId);
            }}
          >
            <Icon name="close" size={13} />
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

      {win.resizable && !isMaximized ? (
        <>
          <div
            className="tb-resize-handle tb-resize-n"
            onPointerDown={startResize('n')}
            onDoubleClick={() => kernel.windows.expandEdge(win.id, 'n')}
          />
          <div
            className="tb-resize-handle tb-resize-s"
            onPointerDown={startResize('s')}
            onDoubleClick={() => kernel.windows.expandEdge(win.id, 's')}
          />
          <div
            className="tb-resize-handle tb-resize-e"
            onPointerDown={startResize('e')}
            onDoubleClick={() => kernel.windows.expandEdge(win.id, 'e')}
          />
          <div
            className="tb-resize-handle tb-resize-w"
            onPointerDown={startResize('w')}
            onDoubleClick={() => kernel.windows.expandEdge(win.id, 'w')}
          />
          <div className="tb-resize-handle tb-resize-nw" onPointerDown={startResize('nw')} />
          <div className="tb-resize-handle tb-resize-ne" onPointerDown={startResize('ne')} />
          <div className="tb-resize-handle tb-resize-sw" onPointerDown={startResize('sw')} />
          <div className="tb-resize-handle tb-resize-se" onPointerDown={startResize('se')} />
        </>
      ) : null}
    </section>
  );
}
