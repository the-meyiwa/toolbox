import type { DragEvent } from 'react';

export const DOCK_DND_MIME = 'application/x-toolbox-dock-item';
export const DOCK_DND_KIND_APP = 'application/x-toolbox-dock-kind-app';
export const DOCK_DND_KIND_FOLDER = 'application/x-toolbox-dock-kind-folder';
export const DOCK_POINTER_HOVER_EVENT = 'toolbox:dock-pointer-hover';

export type DockDragPayload =
  | { kind: 'app'; appId: string }
  | { kind: 'folder'; path: string; name?: string };

export interface DockPointerHoverDetail {
  active: boolean;
  kind?: 'app' | 'folder';
  clientX?: number;
  clientY?: number;
  dropPayload?: DockDragPayload;
}

/**
 * Attaches a typed Dock drag payload (Apps and Folders ONLY — never regular files).
 */
export function setDockDragData(
  event: DragEvent<HTMLElement>,
  payload: DockDragPayload,
): void {
  if (!event.dataTransfer) return;
  try {
    event.dataTransfer.setData(DOCK_DND_MIME, JSON.stringify(payload));
    event.dataTransfer.setData(
      payload.kind === 'app' ? DOCK_DND_KIND_APP : DOCK_DND_KIND_FOLDER,
      '1',
    );
    event.dataTransfer.setData(
      'text/plain',
      payload.kind === 'app' ? payload.appId : payload.path,
    );
    event.dataTransfer.effectAllowed = 'copyMove';
  } catch {
    /* ignore restricted drag environments */
  }
}

export function hasDockDragPayload(dataTransfer: DataTransfer | null): boolean {
  if (!dataTransfer) return false;
  return Array.from(dataTransfer.types || []).includes(DOCK_DND_MIME);
}

/**
 * Returns the kind of item currently being dragged ('app' or 'folder') during dragover,
 * when browsers restrict reading payload data via getData().
 */
export function getDockDragKind(
  dataTransfer: DataTransfer | null,
): 'app' | 'folder' | null {
  if (!dataTransfer) return null;
  const types = Array.from(dataTransfer.types || []);
  if (types.includes(DOCK_DND_KIND_FOLDER)) return 'folder';
  if (types.includes(DOCK_DND_KIND_APP)) return 'app';
  if (types.includes(DOCK_DND_MIME)) {
    const parsed = parseDockDropPayload(dataTransfer);
    return parsed ? parsed.kind : 'app';
  }
  return null;
}

export function dispatchDockPointerHover(detail: DockPointerHoverDetail): void {
  if (typeof window === 'undefined') return;
  window.dispatchEvent(new CustomEvent<DockPointerHoverDetail>(DOCK_POINTER_HOVER_EVENT, { detail }));
}

export function subscribeDockPointerHover(
  handler: (detail: DockPointerHoverDetail) => void,
): () => void {
  if (typeof window === 'undefined') return () => {};
  const listener = (ev: Event) => {
    const custom = ev as CustomEvent<DockPointerHoverDetail>;
    if (custom.detail) handler(custom.detail);
  };
  window.addEventListener(DOCK_POINTER_HOVER_EVENT, listener);
  return () => window.removeEventListener(DOCK_POINTER_HOVER_EVENT, listener);
}

/**
 * Parses and strictly validates a Dock drop payload.
 * Rejects anything that is not a valid App or Folder.
 */
export function parseDockDropPayload(
  dataTransfer: DataTransfer | null,
): DockDragPayload | null {
  if (!dataTransfer) return null;
  const raw = dataTransfer.getData(DOCK_DND_MIME);
  if (!raw) return null;
  try {
    const parsed = JSON.parse(raw) as Record<string, unknown>;
    if (
      parsed.kind === 'app' &&
      typeof parsed.appId === 'string' &&
      parsed.appId.trim().length > 0
    ) {
      return { kind: 'app', appId: parsed.appId.trim() };
    }
    if (
      parsed.kind === 'folder' &&
      typeof parsed.path === 'string' &&
      parsed.path.trim().length > 0
    ) {
      return {
        kind: 'folder',
        path: parsed.path.trim(),
        name: typeof parsed.name === 'string' ? parsed.name.trim() : undefined,
      };
    }
  } catch {
    return null;
  }
  return null;
}
