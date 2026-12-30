import { useEffect, useState } from 'react';
import { Badge, Button, FileTypeIcon, Icon } from '@design/index';
import type { VfsStat } from '@kernel/vfs/types';
import { formatBytes } from '../shared/format';
import {
  extOf,
  formatDuration,
  formatRelativeDate,
  kindLabelOf,
} from './file-helpers';
import type { PreviewData, PreviewPanelTab } from './types';

export interface FilesPreviewPanelProps {
  item: VfsStat;
  tab: PreviewPanelTab;
  preview: PreviewData;
  starred: boolean;
  folderChildCount: number | null;
  canPrev: boolean;
  canNext: boolean;
  isMobile: boolean;
  onTabChange: (tab: PreviewPanelTab) => void;
  onPrev: () => void;
  onNext: () => void;
  onOpen: (item: VfsStat) => void;
  onDownload: (item: VfsStat) => void;
  onToggleStar: (path: string) => void;
  onNewFolderIn?: (folder: VfsStat) => void;
  onNewFileIn?: (folder: VfsStat) => void;
  onUploadTo?: (folder: VfsStat) => void;
  onCustomizeFolder?: (folder: VfsStat) => void;
  onClose: () => void;
}

export function FilesPreviewPanel({
  item,
  tab,
  preview,
  starred,
  folderChildCount,
  canPrev,
  canNext,
  isMobile,
  onTabChange,
  onPrev,
  onNext,
  onOpen,
  onDownload,
  onToggleStar,
  onNewFolderIn,
  onNewFileIn,
  onUploadTo,
  onCustomizeFolder,
  onClose,
}: FilesPreviewPanelProps) {
  const [zoom, setZoom] = useState<number>(1);
  const [rawMode, setRawMode] = useState(false);
  const [imgDims, setImgDims] = useState<{ w: number; h: number } | null>(null);
  const [mediaDuration, setMediaDuration] = useState<number | null>(null);

  useEffect(() => {
    setZoom(1);
    setRawMode(false);
    setImgDims(null);
    setMediaDuration(null);
  }, [item.path]);

  const ext = item.kind === 'file' ? extOf(item.name) : '';
  const hasFormattedToggle =
    preview.kind === 'markdown' || preview.kind === 'json' || preview.kind === 'csv';

  return (
    <aside
      className={`tb-files-preview ${isMobile ? 'is-mobile-fullscreen' : ''}`.trim()}
      role="dialog"
      aria-label={tab === 'info' ? `Info — ${item.name}` : `Preview — ${item.name}`}
    >
      <div className="tb-files-preview-head">
        {isMobile ? (
          <Button size="sm" variant="ghost" onClick={onClose}>
            <Icon name="arrowLeft" size={14} />
            <span>Back</span>
          </Button>
        ) : null}

        <div className="tb-files-segmented" role="tablist" aria-label="Panel mode">
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'preview'}
            className={tab === 'preview' ? 'is-active' : ''}
            onClick={() => onTabChange('preview')}
          >
            Preview
          </button>
          <button
            type="button"
            role="tab"
            aria-selected={tab === 'info'}
            className={tab === 'info' ? 'is-active' : ''}
            onClick={() => onTabChange('info')}
          >
            Info
          </button>
        </div>

        <div className="tb-files-preview-nav">
          <Button
            size="sm"
            variant="ghost"
            iconOnly
            disabled={!canPrev}
            aria-label="Previous item"
            title="Previous"
            onClick={onPrev}
          >
            <Icon name="arrowLeft" size={13} />
          </Button>
          <Button
            size="sm"
            variant="ghost"
            iconOnly
            disabled={!canNext}
            aria-label="Next item"
            title="Next"
            onClick={onNext}
          >
            <Icon name="arrowRight" size={13} />
          </Button>
          {!isMobile ? (
            <Button
              size="sm"
              variant="ghost"
              iconOnly
              aria-label="Close panel"
              title="Close (Esc)"
              onClick={onClose}
            >
              <Icon name="close" size={13} />
            </Button>
          ) : null}
        </div>
      </div>

      <div className="tb-files-preview-titlebar">
        <FileTypeIcon
          name={item.name}
          path={item.path}
          kind={item.kind === 'directory' ? 'directory' : item.mimeType || 'file'}
          size={18}
        />
        <div className="tb-files-preview-title-col">
          <div className="tb-files-preview-name" title={item.name}>
            {item.name}
          </div>
          <div className="tb-files-preview-sub">
            {kindLabelOf(item)}
            {item.kind === 'file' ? ` · ${formatBytes(item.size)}` : ''}
            {imgDims ? ` · ${imgDims.w} × ${imgDims.h}` : ''}
            {mediaDuration !== null ? ` · ${formatDuration(mediaDuration)}` : ''}
          </div>
        </div>
        <Button
          size="sm"
          variant={starred ? 'default' : 'ghost'}
          iconOnly
          aria-label={starred ? 'Remove from Starred' : 'Add to Starred'}
          title={starred ? 'Starred' : 'Star'}
          onClick={() => onToggleStar(item.path)}
        >
          <Icon name="pin" size={13} />
        </Button>
      </div>

      <div className="tb-files-preview-body">
        {tab === 'info' ? (
          <div className="tb-files-info-list">
            <div className="tb-files-info-row">
              <span>Name</span>
              <span title={item.name}>{item.name}</span>
            </div>
            <div className="tb-files-info-row">
              <span>Type</span>
              <span>{kindLabelOf(item)}</span>
            </div>
            {ext ? (
              <div className="tb-files-info-row">
                <span>Extension</span>
                <span className="tb-files-mono">.{ext}</span>
              </div>
            ) : null}
            {item.kind === 'file' ? (
              <div className="tb-files-info-row">
                <span>Size</span>
                <span>{formatBytes(item.size)}</span>
              </div>
            ) : folderChildCount !== null ? (
              <div className="tb-files-info-row">
                <span>Items</span>
                <span>
                  {folderChildCount} {folderChildCount === 1 ? 'item' : 'items'}
                </span>
              </div>
            ) : null}
            {imgDims ? (
              <div className="tb-files-info-row">
                <span>Dimensions</span>
                <span>
                  {imgDims.w} × {imgDims.h} px
                </span>
              </div>
            ) : null}
            {mediaDuration !== null ? (
              <div className="tb-files-info-row">
                <span>Duration</span>
                <span>{formatDuration(mediaDuration)}</span>
              </div>
            ) : null}
            {item.createdAt ? (
              <div className="tb-files-info-row">
                <span>Created</span>
                <span>{formatRelativeDate(item.createdAt, true)}</span>
              </div>
            ) : null}
            <div className="tb-files-info-row">
              <span>Modified</span>
              <span>{formatRelativeDate(item.updatedAt, true)}</span>
            </div>
            <div className="tb-files-info-row">
              <span>Location</span>
              <span className="tb-files-mono" title={item.parent}>
                {item.parent || '/'}
              </span>
            </div>
          </div>
        ) : item.kind === 'directory' ? (
          <div className="tb-files-preview-placeholder">
            <FileTypeIcon name={item.name} path={item.path} kind="directory" size={44} />
            <div className="tb-files-preview-placeholder-title">{item.name}</div>
            <div className="tb-files-preview-placeholder-sub">
              {folderChildCount !== null
                ? `${folderChildCount} ${folderChildCount === 1 ? 'item' : 'items'} inside`
                : 'Folder'}
            </div>
            <div className="tb-files-folder-actions">
              <Button size="sm" variant="primary" onClick={() => onOpen(item)}>
                Open Folder
              </Button>
              {onNewFolderIn ? (
                <Button size="sm" onClick={() => onNewFolderIn(item)}>
                  New Folder
                </Button>
              ) : null}
              {onNewFileIn ? (
                <Button size="sm" onClick={() => onNewFileIn(item)}>
                  New File
                </Button>
              ) : null}
              {onUploadTo ? (
                <Button size="sm" onClick={() => onUploadTo(item)}>
                  Upload
                </Button>
              ) : null}
              {onCustomizeFolder ? (
                <Button size="sm" variant="ghost" onClick={() => onCustomizeFolder(item)}>
                  Customize Icon
                </Button>
              ) : null}
              <Button size="sm" variant="ghost" onClick={() => onTabChange('info')}>
                Get Info
              </Button>
            </div>
          </div>
        ) : preview.loading ? (
          <div className="tb-files-preview-skeleton" aria-busy="true" aria-label="Loading preview">
            <div className="tb-files-skel-line" style={{ width: '75%' }} />
            <div className="tb-files-skel-line" style={{ width: '92%' }} />
            <div className="tb-files-skel-line" style={{ width: '64%' }} />
            <div className="tb-files-skel-line" style={{ width: '84%' }} />
          </div>
        ) : preview.error ? (
          <div className="tb-files-preview-placeholder">
            <Icon name="alert" size={24} />
            <div className="tb-files-preview-placeholder-title">Preview unavailable</div>
            <div className="tb-files-preview-placeholder-sub">{preview.error}</div>
          </div>
        ) : preview.kind === 'image' && preview.mediaUrl ? (
          <div className="tb-files-preview-image-wrap">
            <div className="tb-files-preview-zoom-bar">
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setZoom((z) => Math.max(0.5, Number((z - 0.25).toFixed(2))))}
                aria-label="Zoom out"
              >
                −
              </Button>
              <span className="tb-files-zoom-label">{Math.round(zoom * 100)}%</span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => setZoom((z) => Math.min(3, Number((z + 0.25).toFixed(2))))}
                aria-label="Zoom in"
              >
                +
              </Button>
              {zoom !== 1 ? (
                <Button size="sm" variant="ghost" onClick={() => setZoom(1)}>
                  Fit
                </Button>
              ) : null}
            </div>
            <div className="tb-files-preview-image-stage">
              <img
                src={preview.mediaUrl}
                alt={item.name}
                style={{
                  transform: zoom === 1 ? undefined : `scale(${zoom})`,
                  transformOrigin: 'center center',
                }}
                onLoad={(e) => {
                  const img = e.currentTarget;
                  if (img.naturalWidth && img.naturalHeight) {
                    setImgDims({ w: img.naturalWidth, h: img.naturalHeight });
                  }
                }}
              />
            </div>
          </div>
        ) : preview.kind === 'pdf' && preview.mediaUrl ? (
          <iframe
            title={`PDF preview — ${item.name}`}
            src={preview.mediaUrl}
            className="tb-files-preview-pdf"
          />
        ) : preview.kind === 'video' && preview.mediaUrl ? (
          <div className="tb-files-preview-media">
            <video
              controls
              src={preview.mediaUrl}
              className="tb-files-preview-video"
              onLoadedMetadata={(e) => setMediaDuration(e.currentTarget.duration)}
            />
          </div>
        ) : preview.kind === 'audio' && preview.mediaUrl ? (
          <div className="tb-files-preview-placeholder">
            <FileTypeIcon name={item.name} kind={item.mimeType || 'audio'} size={40} />
            <div className="tb-files-preview-placeholder-title">{item.name}</div>
            <audio
              controls
              src={preview.mediaUrl}
              style={{ width: '100%' }}
              onLoadedMetadata={(e) => setMediaDuration(e.currentTarget.duration)}
            />
          </div>
        ) : preview.kind === 'csv' && preview.csvRows && !rawMode ? (
          <div className="tb-files-preview-code-wrap">
            <div className="tb-files-preview-code-bar">
              <Badge>.{ext || 'csv'}</Badge>
              <Button size="sm" variant="ghost" onClick={() => setRawMode(true)}>
                Raw
              </Button>
            </div>
            <div className="tb-files-csv-scroll">
              <table className="tb-files-csv-table" aria-label="CSV preview table">
                {preview.csvRows[0] ? (
                  <thead>
                    <tr>
                      {preview.csvRows[0].map((cell, idx) => (
                        <th key={idx}>{cell}</th>
                      ))}
                    </tr>
                  </thead>
                ) : null}
                <tbody>
                  {preview.csvRows.slice(1).map((row, rIdx) => (
                    <tr key={rIdx}>
                      {row.map((cell, cIdx) => (
                        <td key={cIdx}>{cell}</td>
                      ))}
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
          </div>
        ) : preview.kind === 'markdown' && preview.htmlMarkup && !rawMode ? (
          <div className="tb-files-preview-code-wrap">
            <div className="tb-files-preview-code-bar">
              <Badge>.{ext || 'md'}</Badge>
              <Button size="sm" variant="ghost" onClick={() => setRawMode(true)}>
                Raw
              </Button>
            </div>
            <div
              className="tb-files-markdown"
              dangerouslySetInnerHTML={{ __html: preview.htmlMarkup }}
            />
          </div>
        ) : preview.kind === 'archive' && preview.archiveEntries ? (
          <div className="tb-files-preview-code-wrap">
            <div className="tb-files-preview-code-bar">
              <Badge>{preview.archiveEntries.length} entries</Badge>
            </div>
            <div className="tb-files-archive-list">
              {preview.archiveEntries.map((entry) => (
                <div key={entry.name} className="tb-files-archive-row">
                  <span className="tb-files-mono" title={entry.name}>
                    {entry.name}
                  </span>
                  {!entry.isDir ? <span>{formatBytes(entry.size)}</span> : null}
                </div>
              ))}
            </div>
          </div>
        ) : preview.kind === 'text' ||
          preview.kind === 'json' ||
          preview.kind === 'markdown' ||
          preview.kind === 'csv' ? (
          <div className="tb-files-preview-code-wrap">
            <div className="tb-files-preview-code-bar">
              <Badge>.{ext || 'txt'}</Badge>
              {hasFormattedToggle ? (
                <Button size="sm" variant="ghost" onClick={() => setRawMode((v) => !v)}>
                  {rawMode ? 'Formatted' : 'Raw'}
                </Button>
              ) : null}
            </div>
            <pre className="tb-files-code-pre">
              {(() => {
                const body = !rawMode && preview.formattedText ? preview.formattedText : preview.text || '';
                return body.length > 0 ? body : 'This file is empty.';
              })()}
            </pre>
          </div>
        ) : (
          <div className="tb-files-preview-placeholder">
            <FileTypeIcon name={item.name} kind={item.mimeType || 'file'} size={42} />
            <div className="tb-files-preview-placeholder-title">{item.name}</div>
            <div className="tb-files-preview-placeholder-sub">
              Preview is not available for this file format ({formatBytes(item.size)}).
            </div>
            <div style={{ display: 'flex', gap: 8 }}>
              <Button size="sm" variant="primary" onClick={() => onOpen(item)}>
                Open
              </Button>
              <Button size="sm" onClick={() => onDownload(item)}>
                Download
              </Button>
            </div>
          </div>
        )}
      </div>

      <div className="tb-files-preview-foot">
        <Button size="sm" variant="primary" onClick={() => onOpen(item)}>
          {item.kind === 'directory' ? 'Open Folder' : 'Open'}
        </Button>
        {item.kind === 'file' ? (
          <Button size="sm" onClick={() => onDownload(item)}>
            Download
          </Button>
        ) : null}
      </div>
    </aside>
  );
}
