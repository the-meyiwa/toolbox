import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Icon } from '@design/index';
import { folderDisplayName, isLinuxPath, isOnlineCloudPath } from './file-helpers';
import type { VirtualSectionId } from './types';

export interface BreadcrumbSegment {
  label: string;
  path: string;
}

export interface FilesBreadcrumbsProps {
  cwd: string;
  virtualSection: VirtualSectionId | null;
  onNavigate: (path: string) => void;
  onDropMove?: (targetDir: string, paths: string[]) => void;
}

function buildSegments(cwd: string): BreadcrumbSegment[] {
  if (isLinuxPath(cwd)) {
    const rel = cwd.replace(/^linux:\/?/, '');
    const parts = rel.split('/').filter(Boolean);
    const segs: BreadcrumbSegment[] = [{ label: 'Linux', path: 'linux:/' }];
    for (let i = 0; i < parts.length; i++) {
      segs.push({
        label: parts[i]!,
        path: `linux:/${parts.slice(0, i + 1).join('/')}`,
      });
    }
    return segs;
  }
  if (isOnlineCloudPath(cwd)) {
    const rel = cwd.replace(/^\/Online\/?/, '');
    const parts = rel.split('/').filter(Boolean);
    const segs: BreadcrumbSegment[] = [{ label: 'Online', path: '/Online' }];
    for (let i = 0; i < parts.length; i++) {
      segs.push({
        label: parts[i]!,
        path: `/Online/${parts.slice(0, i + 1).join('/')}`,
      });
    }
    return segs;
  }
  if (cwd === '/home/.Trash') {
    return [{ label: 'Trash', path: '/home/.Trash' }];
  }
  if (cwd === '/') {
    return [{ label: 'Root', path: '/' }];
  }
  const parts = cwd.split('/').filter(Boolean);
  if (parts[0] === 'home') {
    const segs: BreadcrumbSegment[] = [{ label: 'Home', path: '/home' }];
    for (let i = 1; i < parts.length; i++) {
      segs.push({
        label: parts[i]!,
        path: `/${parts.slice(0, i + 1).join('/')}`,
      });
    }
    return segs;
  }
  const segs: BreadcrumbSegment[] = [{ label: 'Root', path: '/' }];
  for (let i = 0; i < parts.length; i++) {
    segs.push({
      label: folderDisplayName(`/${parts.slice(0, i + 1).join('/')}`),
      path: `/${parts.slice(0, i + 1).join('/')}`,
    });
  }
  return segs;
}

const VIRTUAL_LABELS: Record<VirtualSectionId, string> = {
  tools: 'Tools',
  recent: 'Recent',
  starred: 'Starred',
  trash: 'Trash',
};

export function FilesBreadcrumbs({
  cwd,
  virtualSection,
  onNavigate,
  onDropMove,
}: FilesBreadcrumbsProps) {
  const [overflowOpen, setOverflowOpen] = useState(false);
  const [dropTarget, setDropTarget] = useState<string | null>(null);
  const overflowRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    if (!overflowOpen) return;
    const onDown = (e: MouseEvent) => {
      if (overflowRef.current && !overflowRef.current.contains(e.target as Node)) {
        setOverflowOpen(false);
      }
    };
    document.addEventListener('mousedown', onDown);
    return () => document.removeEventListener('mousedown', onDown);
  }, [overflowOpen]);

  if (virtualSection) {
    return (
      <nav className="tb-files-breadcrumbs" aria-label="Breadcrumb navigation">
        <span className="tb-files-crumb is-current">{VIRTUAL_LABELS[virtualSection]}</span>
      </nav>
    );
  }

  const segments = buildSegments(cwd);
  const shouldTruncate = segments.length > 4;
  const firstSeg = segments[0]!;
  const hiddenSegs = shouldTruncate ? segments.slice(1, segments.length - 2) : [];
  const tailSegs = shouldTruncate ? segments.slice(segments.length - 2) : segments.slice(1);

  const handleDragOver = (e: DragEvent<HTMLButtonElement>, segPath: string) => {
    if (!onDropMove) return;
    if (e.dataTransfer?.types.includes('application/x-toolbox-vfs-paths')) {
      e.preventDefault();
      if (dropTarget !== segPath) setDropTarget(segPath);
    }
  };

  const handleDrop = (e: DragEvent<HTMLButtonElement>, segPath: string) => {
    if (!onDropMove) return;
    setDropTarget(null);
    const raw = e.dataTransfer?.getData('application/x-toolbox-vfs-paths');
    if (!raw) return;
    e.preventDefault();
    try {
      const paths = JSON.parse(raw) as string[];
      if (Array.isArray(paths) && paths.length > 0) {
        onDropMove(segPath, paths);
      }
    } catch {
      /* ignore */
    }
  };

  const renderSeg = (seg: BreadcrumbSegment, isCurrent: boolean) =>
    isCurrent ? (
      <span key={seg.path} className="tb-files-crumb is-current" aria-current="page" title={seg.path}>
        {seg.label}
      </span>
    ) : (
      <button
        key={seg.path}
        type="button"
        className={`tb-files-crumb ${dropTarget === seg.path ? 'is-drop-target' : ''}`.trim()}
        title={seg.path}
        onClick={() => onNavigate(seg.path)}
        onDragOver={(e) => handleDragOver(e, seg.path)}
        onDragLeave={() => {
          if (dropTarget === seg.path) setDropTarget(null);
        }}
        onDrop={(e) => handleDrop(e, seg.path)}
      >
        {seg.label}
      </button>
    );

  return (
    <nav className="tb-files-breadcrumbs" aria-label="Breadcrumb navigation">
      {renderSeg(firstSeg, segments.length === 1)}

      {shouldTruncate ? (
        <>
          <span className="tb-files-crumb-sep" aria-hidden="true">
            <Icon name="chevronRight" size={12} />
          </span>
          <div className="tb-files-crumb-overflow" ref={overflowRef}>
            <button
              type="button"
              className="tb-files-crumb tb-files-crumb-ellipsis"
              aria-label="Show hidden parent folders"
              aria-expanded={overflowOpen}
              onClick={() => setOverflowOpen((v) => !v)}
            >
              …
            </button>
            {overflowOpen ? (
              <div className="tb-files-crumb-menu" role="menu">
                {hiddenSegs.map((seg) => (
                  <button
                    key={seg.path}
                    type="button"
                    role="menuitem"
                    className="tb-files-crumb-menu-item"
                    onClick={() => {
                      setOverflowOpen(false);
                      onNavigate(seg.path);
                    }}
                  >
                    <Icon name="folder" size={13} />
                    <span>{seg.label}</span>
                  </button>
                ))}
              </div>
            ) : null}
          </div>
        </>
      ) : null}

      {tailSegs.map((seg, idx) => {
        const isCurrent = idx === tailSegs.length - 1;
        return (
          <span key={seg.path} className="tb-files-crumb-group">
            <span className="tb-files-crumb-sep" aria-hidden="true">
              <Icon name="chevronRight" size={12} />
            </span>
            {renderSeg(seg, isCurrent)}
          </span>
        );
      })}
    </nav>
  );
}
