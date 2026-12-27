import type { InstalledAppRecord } from '@runtime/manifest';
import type { MarketplaceListing } from '@runtime/marketplace';
import type { MobileSuggestionPill, StagedAttachmentMeta } from '@runtime/task-router';
import { MobileSearchActionBar } from './MobileSearchActionBar';

export interface MobileHomeViewProps {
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
  suggestions: MobileSuggestionPill[];
  onSelectSuggestion: (pill: MobileSuggestionPill) => void;
  installedApps: Record<string, InstalledAppRecord>;
  storeListings: MarketplaceListing[];
  signedIn: boolean;
  onOpenTool: (appId: string) => void;
  onInstallAndOpenTool: (listing: MarketplaceListing) => void;
  onPreloadTool?: (appId: string) => void;
  busyInstallId: string | null;
}

export function MobileHomeView({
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
  suggestions,
  onSelectSuggestion,
  installedApps,
  storeListings,
  signedIn,
  onOpenTool,
  onInstallAndOpenTool,
  onPreloadTool,
  busyInstallId,
}: MobileHomeViewProps) {
  const showSuggestions = (!focused || query.trim().length === 0) && suggestions.length > 0;
  // Enforce hard maximum of 4 pills on one horizontal line (never padded)
  const visibleSuggestions = suggestions.slice(0, 4);

  return (
    <section
      className={`tb-mob-home ${focused ? 'is-focused' : ''}`}
      aria-label="Mobile Home"
    >
      {!focused ? (
        <header className="tb-mob-topbar" style={{ paddingInline: 0 }}>
          <div className="tb-mob-brand">
            <span className="tb-mob-brand-mark" aria-hidden="true">
              <svg width="14" height="14" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.1" strokeLinecap="round" strokeLinejoin="round">
                <rect x="3" y="7" width="18" height="13" rx="3" />
                <path d="M8 7V5a2 2 0 0 1 2-2h4a2 2 0 0 1 2 2v2" />
                <path d="M3 13h18" />
              </svg>
            </span>
            <span>Toolbox</span>
          </div>
        </header>
      ) : null}

      <div className="tb-mob-home-center">
        <MobileSearchActionBar
          query={query}
          onQueryChange={onQueryChange}
          focused={focused}
          onFocusChange={onFocusChange}
          attachments={attachments}
          attachError={attachError}
          onDismissError={onDismissError}
          onAttachFiles={onAttachFiles}
          onRemoveAttachment={onRemoveAttachment}
          onSubmitTask={onSubmitTask}
          installedApps={installedApps}
          storeListings={storeListings}
          signedIn={signedIn}
          onOpenTool={onOpenTool}
          onInstallAndOpenTool={onInstallAndOpenTool}
          onPreloadTool={onPreloadTool}
          busyInstallId={busyInstallId}
        />

        {showSuggestions ? (
          <div className="tb-mob-pills-row" aria-label="Suggested actions">
            {visibleSuggestions.map((pill) => (
              <button
                key={pill.id}
                type="button"
                className="tb-mob-pill"
                onPointerDown={() => {
                  if (pill.appId) onPreloadTool?.(pill.appId);
                }}
                onClick={() => onSelectSuggestion(pill)}
              >
                {pill.label}
              </button>
            ))}
          </div>
        ) : null}
      </div>
    </section>
  );
}
