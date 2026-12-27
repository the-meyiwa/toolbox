import { useMemo, useRef, type FormEvent, type ReactElement } from 'react';
import { Icon } from '@design/index';
import type { AppManifest, InstalledAppRecord } from '@runtime/manifest';
import type { MarketplaceListing } from '@runtime/marketplace';
import {
  formatFileSize,
  MOBILE_MAX_ATTACHMENTS,
  type FileKindGroup,
  type StagedAttachmentMeta,
} from '@runtime/task-router';
import { isLegacyToolListedInDirectory } from '@apps/store-tools/legacy-tool-catalog';
import { AppIconView } from '../AppIconView';

export interface MobileSearchActionBarProps {
  query: string;
  onQueryChange: (next: string) => void;
  focused: boolean;
  onFocusChange: (focused: boolean) => void;
  attachments: StagedAttachmentMeta[];
  attachError: string | null;
  onDismissError: () => void;
  onAttachFiles: (files: FileList | File[]) => void;
  onRemoveAttachment: (id: string) => void;
  onSubmitTask: (prompt: string) => void;
  installedApps: Record<string, InstalledAppRecord>;
  storeListings: MarketplaceListing[];
  signedIn: boolean;
  onOpenTool: (appId: string) => void;
  onInstallAndOpenTool: (listing: MarketplaceListing) => void;
  onPreloadTool?: (appId: string) => void;
  busyInstallId: string | null;
}

function fileIconSvg(kind: FileKindGroup): ReactElement {
  if (kind === 'image') {
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="3" />
        <circle cx="8.5" cy="8.5" r="1.5" />
        <path d="m21 15-5-5L5 21" />
      </svg>
    );
  }
  if (kind === 'pdf' || kind === 'document') {
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
        <polyline points="14 2 14 8 20 8" />
        <line x1="8" y1="13" x2="16" y2="13" />
        <line x1="8" y1="17" x2="13" y2="17" />
      </svg>
    );
  }
  if (kind === 'spreadsheet') {
    return (
      <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        <rect x="3" y="3" width="18" height="18" rx="2" />
        <line x1="3" y1="9" x2="21" y2="9" />
        <line x1="9" y1="9" x2="9" y2="21" />
      </svg>
    );
  }
  return (
    <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.9" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
      <path d="M14 2H6a2 2 0 0 0-2 2v16a2 2 0 0 0 2 2h12a2 2 0 0 0 2-2V8z" />
      <polyline points="14 2 14 8 20 8" />
    </svg>
  );
}

function scoreMatch(manifest: AppManifest, q: string): number {
  const name = manifest.name.toLowerCase();
  const short = (manifest.shortName || '').toLowerCase();
  const desc = (manifest.description || '').toLowerCase();
  if (name === q || short === q) return 1000;
  if (name.startsWith(q)) return 750;
  if (short.startsWith(q)) return 680;
  if (name.split(/[\s\-_/&]+/).some((w) => w.startsWith(q))) return 460;
  if (q.length >= 2 && (name.includes(q) || short.includes(q))) return 240;
  if (q.length >= 3 && desc.includes(q)) return 80;
  return 0;
}

const EXCLUDED_MOBILE_SEARCH_IDS = new Set([
  'com.toolbox.studio',
  'com.toolbox.environments',
  'com.toolbox.monitor',
]);

export function MobileSearchActionBar({
  query,
  onQueryChange,
  focused,
  onFocusChange,
  attachments,
  attachError,
  onDismissError,
  onAttachFiles,
  onRemoveAttachment,
  onSubmitTask,
  installedApps,
  storeListings,
  signedIn,
  onOpenTool,
  onInstallAndOpenTool,
  onPreloadTool,
  busyInstallId,
}: MobileSearchActionBarProps) {
  const fileInputRef = useRef<HTMLInputElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);
  const trimmed = query.trim();
  const lower = trimmed.toLowerCase();

  const matches = useMemo(() => {
    if (!lower) return [];
    const seen = new Set<string>();
    const results: Array<{
      appId: string;
      manifest: AppManifest;
      installed: boolean;
      listing?: MarketplaceListing;
      score: number;
    }> = [];

    for (const rec of Object.values(installedApps)) {
      if (!rec.enabled || EXCLUDED_MOBILE_SEARCH_IDS.has(rec.manifest.id)) continue;
      if (!isLegacyToolListedInDirectory(rec.manifest.id, { mobile: true, signedIn })) continue;
      const sc = scoreMatch(rec.manifest, lower);
      if (sc > 0) {
        seen.add(rec.manifest.id);
        results.push({ appId: rec.manifest.id, manifest: rec.manifest, installed: true, score: sc + 20 });
      }
    }

    for (const listing of storeListings) {
      if (seen.has(listing.appId)) continue;
      if (!isLegacyToolListedInDirectory(listing.appId, { mobile: true, signedIn })) continue;
      const sc = scoreMatch(listing.manifest, lower);
      if (sc > 0) {
        seen.add(listing.appId);
        results.push({
          appId: listing.appId,
          manifest: listing.manifest,
          installed: false,
          listing,
          score: sc,
        });
      }
    }

    return results.sort((a, b) => b.score - a.score).slice(0, 6);
  }, [installedApps, storeListings, lower, signedIn]);

  const canSubmit =
    trimmed.length > 0 || attachments.some((a) => a.status === 'ready');

  const handleSubmit = (e: FormEvent) => {
    e.preventDefault();
    if (!canSubmit) return;
    onSubmitTask(trimmed);
  };

  return (
    <div style={{ width: '100%' }}>
      <form className="tb-mob-search-shell" onSubmit={handleSubmit} role="search" aria-label="Search tools or describe a task">
        {attachments.length > 0 ? (
          <div className="tb-mob-attach-tray" aria-label="Attached files">
            {attachments.map((att) => (
              <span
                key={att.id}
                className={`tb-mob-attach-chip ${att.status === 'error' ? 'is-error' : ''}`}
              >
                {fileIconSvg(att.kind)}
                <span className="tb-mob-attach-name">{att.name}</span>
                <span className="tb-mob-attach-meta">
                  {att.status === 'reading'
                    ? 'Reading…'
                    : att.status === 'processing'
                      ? 'Working…'
                      : att.status === 'error'
                        ? 'Error'
                        : formatFileSize(att.size)}
                </span>
                <button
                  type="button"
                  className="tb-mob-attach-remove"
                  aria-label={`Remove ${att.name}`}
                  onClick={() => onRemoveAttachment(att.id)}
                >
                  <Icon name="close" size={12} />
                </button>
              </span>
            ))}
          </div>
        ) : null}

        <div className="tb-mob-search-row">
          {focused ? (
            <button
              type="button"
              className="tb-mob-icon-btn"
              aria-label="Close search"
              onClick={() => {
                onFocusChange(false);
                inputRef.current?.blur();
              }}
            >
              <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
                <path d="m15 18-6-6 6-6" />
              </svg>
            </button>
          ) : null}

          <button
            type="button"
            className="tb-mob-icon-btn"
            aria-label="Attach files"
            title={`Attach files (up to ${MOBILE_MAX_ATTACHMENTS})`}
            disabled={attachments.length >= MOBILE_MAX_ATTACHMENTS}
            onClick={() => fileInputRef.current?.click()}
          >
            <svg width="18" height="18" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="1.95" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="m21.44 11.05-9.19 9.19a6 6 0 0 1-8.49-8.49l8.57-8.57A4 4 0 1 1 18 8.84l-8.59 8.57a2 2 0 0 1-2.83-2.83l8.49-8.48" />
            </svg>
          </button>

          <input
            ref={fileInputRef}
            type="file"
            multiple
            hidden
            aria-label="Upload files"
            onChange={(e) => {
              if (e.target.files && e.target.files.length > 0) {
                onAttachFiles(e.target.files);
              }
              e.currentTarget.value = '';
            }}
          />

          <input
            ref={inputRef}
            type="search"
            className="tb-mob-search-input"
            placeholder="What would you like to do?"
            aria-label="What would you like to do?"
            value={query}
            onFocus={() => onFocusChange(true)}
            onChange={(e) => {
              const val = e.target.value;
              onQueryChange(val);
              if (!focused) onFocusChange(true);
            }}
          />

          {trimmed.length > 0 ? (
            <button
              type="button"
              className="tb-mob-icon-btn"
              aria-label="Clear search"
              onClick={() => {
                onQueryChange('');
                inputRef.current?.focus();
              }}
            >
              <Icon name="close" size={16} />
            </button>
          ) : null}

          <button
            type="submit"
            className="tb-mob-icon-btn is-submit"
            aria-label="Run task or search"
            disabled={!canSubmit}
          >
            <svg width="17" height="17" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.2" strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
              <path d="M5 12h14" />
              <path d="m12 5 7 7-7 7" />
            </svg>
          </button>
        </div>
      </form>

      {attachError ? (
        <div className="tb-mob-inline-error" role="alert">
          <span>{attachError}</span>
          <button
            type="button"
            className="tb-mob-attach-remove"
            aria-label="Dismiss error"
            onClick={onDismissError}
          >
            <Icon name="close" size={14} />
          </button>
        </div>
      ) : null}

      {focused && trimmed.length > 0 ? (
        <div className="tb-mob-results" role="listbox" aria-label="Search results">
          {matches.length > 0 ? (
            <>
              <div className="tb-mob-section-lbl">Tools</div>
              {matches.map((m) => (
                <button
                  key={m.appId}
                  type="button"
                  role="option"
                  className="tb-mob-row"
                  onPointerDown={() => onPreloadTool?.(m.appId)}
                  onClick={() => {
                    if (m.installed) {
                      onOpenTool(m.appId);
                    } else if (m.listing) {
                      onInstallAndOpenTool(m.listing);
                    }
                  }}
                >
                  <span className="tb-mob-row-left">
                    <span className="tb-mob-tool-icon">
                      <AppIconView appId={m.appId} icon={m.manifest.icon} size={20} />
                    </span>
                    <span className="tb-mob-row-text">
                      <span className="tb-mob-row-title">{m.manifest.name}</span>
                      <span className="tb-mob-row-sub">{m.manifest.description}</span>
                    </span>
                  </span>
                  <span className={`tb-mob-action-pill ${m.installed ? '' : 'is-primary'}`}>
                    {busyInstallId === m.appId ? 'Installing…' : m.installed ? 'Open' : 'Get'}
                  </span>
                </button>
              ))}
            </>
          ) : null}

          <div className="tb-mob-section-lbl">Task</div>
          <button
            type="button"
            role="option"
            className="tb-mob-row"
            onClick={() => onSubmitTask(trimmed)}
          >
            <span className="tb-mob-row-left">
              <span className="tb-mob-tool-icon">
                <AppIconView appId="com.toolbox.assistant" icon={{ kind: 'builtin', name: 'assistant' }} size={20} />
              </span>
              <span className="tb-mob-row-text">
                <span className="tb-mob-row-title">{trimmed}</span>
                <span className="tb-mob-row-sub">
                  {attachments.length > 0
                    ? `Run with ${attachments.length} attached ${attachments.length === 1 ? 'file' : 'files'}`
                    : 'Ask Toolbox to handle this task'}
                </span>
              </span>
            </span>
            <span className="tb-mob-action-pill is-primary">Run</span>
          </button>
        </div>
      ) : null}
    </div>
  );
}
