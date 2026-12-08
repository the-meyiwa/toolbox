import type { MouseEvent as ReactMouseEvent, PointerEvent as ReactPointerEvent } from 'react';
import { Badge, Icon } from '@design/index';
import type { ToolboxKernel } from '@kernel/kernel';
import type { WindowBounds, WindowRecord } from '@kernel/window-manager/window-manager';
import { AppWindowHost } from '@runtime/hosts/AppWindowHost';
import type { AppRuntime } from '@runtime/lifecycle';
import type { AppManifest } from '@runtime/manifest';
import { AppIconView } from './AppIconView';

export type SnapPreview = 'left' | 'right' | 'max' | null;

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
  if (win.state === 'minimized') return null;

  const isMaximized = win.state === 'maximized';

  const startDrag = (event: ReactPointerEvent<HTMLDivElement>) => {
    if (event.button !== 0) return;
    if ((event.target as HTMLElement).closest('button')) return;

    kernel.windows.focusWindow(win.id);
    const startX = event.clientX;
    const startY = event.clientY;
    const originX = win.bounds.x;
    const originY = win.bounds.y;
    let moved = false;
    let snapTarget: SnapPreview = null;

    onDragStateChange(true, null);

    const onMove = (moveEv: PointerEvent) => {
      const dx = moveEv.clientX - startX;
      const dy = moveEv.clientY - startY;
      if (!moved && Math.hypot(dx, dy) < 4) return;
      moved = true;

      if (win.state === 'maximized') {
        const restoreW = win.restoreBounds.width;
        kernel.windows.moveWindow(win.id, Math.round(moveEv.clientX - restoreW / 2), 34);
      } else {
        kernel.windows.moveWindow(win.id, originX + dx, originY + dy);
      }

      const vw = kernel.windows.store.getState().viewport.width;
      if (moveEv.clientY <= 40 && win.maximizable) snapTarget = 'max';
      else if (moveEv.clientX <= 20 && win.resizable) snapTarget = 'left';
      else if (moveEv.clientX >= vw - 20 && win.resizable) snapTarget = 'right';
      else snapTarget = null;
      onDragStateChange(true, snapTarget);
    };

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      onDragStateChange(false, null);
      if (snapTarget === 'left') kernel.windows.snapWindow(win.id, 'left');
      else if (snapTarget === 'right') kernel.windows.snapWindow(win.id, 'right');
      else if (snapTarget === 'max') kernel.windows.toggleMaximize(win.id);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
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

    const onUp = () => {
      window.removeEventListener('pointermove', onMove);
      window.removeEventListener('pointerup', onUp);
      onDragStateChange(false, null);
    };

    window.addEventListener('pointermove', onMove);
    window.addEventListener('pointerup', onUp);
  };

  return (
    <section
      className={`tb-window ${focused ? 'is-focused' : ''} ${isMaximized ? 'is-maximized' : ''}`.trim()}
      role="dialog"
      aria-label={win.title}
      data-window-id={win.id}
      data-app-id={win.appId}
      style={{
        left: win.bounds.x,
        top: win.bounds.y,
        width: win.bounds.width,
        height: win.bounds.height,
        zIndex: win.zIndex,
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
