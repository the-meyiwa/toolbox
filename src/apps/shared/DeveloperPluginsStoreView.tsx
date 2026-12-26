import './stores.css';
import { useMemo, useRef, useState } from 'react';
import { Badge, Button, Dialog, Icon } from '@design/index';
import {
  PLUGIN_PERMISSION_META,
  type PluginCatalogEntry,
  type PluginCategory,
  type PluginRegistryService,
} from '@runtime/plugins';
import { AppIconView } from '@shell/AppIconView';
import { useOptionalStore } from './useExternalStore';

const PLUGIN_CATEGORIES: Array<'all' | PluginCategory> = [
  'all',
  'engine',
  'audio',
  'graphics',
  'creative',
];

export interface DeveloperPluginsStoreViewProps {
  plugins?: PluginRegistryService;
  query?: string;
  compact?: boolean;
  onTryInAssistant?: (plugin: PluginCatalogEntry) => void;
}

export function DeveloperPluginsStoreView({
  plugins,
  query = '',
  compact = false,
  onTryInAssistant,
}: DeveloperPluginsStoreViewProps) {
  const pluginState = useOptionalStore(plugins?.store, { records: {}, version: 0 });
  const [category, setCategory] = useState<'all' | PluginCategory>('all');
  const [busyId, setBusyId] = useState<string | null>(null);
  const busyRef = useRef<Set<string>>(new Set());
  const [feedback, setFeedback] = useState<{ tone: 'ok' | 'error'; text: string } | null>(null);
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmRemove, setConfirmRemove] = useState<PluginCatalogEntry | null>(null);

  const allCatalog = useMemo(() => {
    void pluginState.version;
    return plugins ? plugins.listCatalog() : [];
  }, [plugins, pluginState.version]);

  const activeCount = useMemo(
    () => allCatalog.filter((entry) => entry.enabled).length,
    [allCatalog],
  );

  const catalog = useMemo(() => {
    const q = query.trim().toLowerCase();
    return allCatalog.filter((entry) => {
      if (category !== 'all' && entry.manifest.category !== category) return false;
      if (!q) return true;
      return (
        entry.manifest.name.toLowerCase().includes(q) ||
        entry.manifest.description.toLowerCase().includes(q) ||
        entry.manifest.id.toLowerCase().includes(q) ||
        entry.manifest.capabilities.some((c) => c.name.toLowerCase().includes(q))
      );
    });
  }, [allCatalog, category, query]);

  if (!plugins) {
    return (
      <div className="tb-store-empty">
        Developer Plugins Registry is unavailable in this environment.
      </div>
    );
  }

  const handleInstall = async (entry: PluginCatalogEntry) => {
    const id = entry.manifest.id;
    if (busyRef.current.has(id)) return;
    busyRef.current.add(id);
    setBusyId(id);
    setFeedback(null);
    try {
      await plugins.install(id);
      setFeedback({ tone: 'ok', text: `Installed & enabled ${entry.manifest.name}.` });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to install plugin.',
      });
    } finally {
      busyRef.current.delete(id);
      setBusyId(null);
    }
  };

  const handleToggle = async (entry: PluginCatalogEntry) => {
    const id = entry.manifest.id;
    if (busyRef.current.has(id)) return;
    busyRef.current.add(id);
    setBusyId(id);
    setFeedback(null);
    try {
      const nextEnabled = !entry.enabled;
      await plugins.setEnabled(id, nextEnabled);
      setFeedback({
        tone: 'ok',
        text: `${nextEnabled ? 'Enabled' : 'Disabled'} ${entry.manifest.name}.`,
      });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to update plugin state.',
      });
    } finally {
      busyRef.current.delete(id);
      setBusyId(null);
    }
  };

  const handleUninstall = async (entry: PluginCatalogEntry) => {
    const id = entry.manifest.id;
    if (busyRef.current.has(id)) return;
    busyRef.current.add(id);
    setBusyId(id);
    setFeedback(null);
    try {
      await plugins.uninstall(id);
      setFeedback({ tone: 'ok', text: `Removed ${entry.manifest.name}.` });
    } catch (err) {
      setFeedback({
        tone: 'error',
        text: err instanceof Error ? err.message : 'Failed to uninstall plugin.',
      });
    } finally {
      busyRef.current.delete(id);
      setBusyId(null);
    }
  };

  return (
    <div
      className={`tb-plugin-store ${compact ? 'is-compact' : ''}`}
      aria-label="Developer Plugins Store"
    >
      <div className="tb-plugin-hero">
        <div className="tb-plugin-hero-top">
          <div>
            <div className="tb-plugin-hero-title-row">
              <span className="tb-plugin-hero-icon" aria-hidden="true">
                <Icon name="code" size={15} />
              </span>
              <span className="tb-plugin-hero-title">Developer Plugins Store</span>
            </div>
            <p className="tb-plugin-hero-sub">
              Modular engines and capabilities discovered automatically by Toolbox and Toolbox
              Assistant—independently versioned, permission-scoped, and replaceable.
            </p>
          </div>
          <div className="tb-store-banner-stats">
            <span className="tb-store-stat-chip">
              <span className="tb-store-stat-dot" aria-hidden="true" />
              {activeCount} Active
            </span>
            <span className="tb-store-stat-chip">{allCatalog.length} Engines</span>
          </div>
        </div>

        <div className="tb-plugin-cat-row" role="tablist" aria-label="Plugin engine categories">
          {PLUGIN_CATEGORIES.map((cat) => (
            <button
              key={cat}
              type="button"
              role="tab"
              aria-selected={category === cat}
              className={`tb-plugin-cat-chip ${category === cat ? 'is-active' : ''}`}
              onClick={() => setCategory(cat)}
            >
              {cat === 'all' ? 'All Engines' : cat[0]!.toUpperCase() + cat.slice(1)}
            </button>
          ))}
        </div>
      </div>

      {feedback ? (
        <div
          role={feedback.tone === 'error' ? 'alert' : 'status'}
          className="tb-plugin-feedback"
          style={
            feedback.tone === 'error'
              ? {
                  borderColor: 'var(--tb-danger-border)',
                  background: 'var(--tb-danger-bg)',
                  color: 'var(--tb-danger)',
                }
              : undefined
          }
        >
          <Icon name={feedback.tone === 'error' ? 'info' : 'check'} size={13} />
          <span>{feedback.text}</span>
        </div>
      ) : null}

      {catalog.length === 0 ? (
        <div className="tb-store-empty">No developer plugins match your current filter.</div>
      ) : (
        <div className="tb-plugin-grid">
          {catalog.map((entry) => {
            const { manifest } = entry;
            const isBusy = busyId === manifest.id;
            const isExpanded = expandedId === manifest.id;

            return (
              <article
                key={manifest.id}
                data-plugin-id={manifest.id}
                className={`tb-plugin-card ${entry.enabled ? 'is-enabled' : ''}`}
              >
                <div className="tb-plugin-card-head">
                  <span className="tb-plugin-icon">
                    <AppIconView icon={manifest.icon} size={23} />
                    {entry.enabled ? <span className="tb-plugin-live-dot" aria-hidden="true" /> : null}
                  </span>
                  <div className="tb-plugin-title-col">
                    <div className="tb-plugin-title-row">
                      <span className="tb-plugin-name">{manifest.name}</span>
                      <Badge tone={entry.enabled ? 'ok' : entry.installed ? 'warn' : 'neutral'}>
                        {entry.enabled ? 'Active' : entry.installed ? 'Disabled' : 'Available'}
                      </Badge>
                    </div>
                    <div className="tb-plugin-meta-line">
                      <span>{manifest.author.name}</span>
                      <span>·</span>
                      <span className="tb-plugin-meta-mono">v{manifest.version}</span>
                      <span>·</span>
                      <span>
                        {entry.toolCount} Assistant tool{entry.toolCount === 1 ? '' : 's'}
                      </span>
                    </div>
                  </div>
                </div>

                <p className="tb-plugin-desc">{manifest.description}</p>

                <div className="tb-plugin-caps">
                  {manifest.capabilities.map((cap) => (
                    <span
                      key={cap.id}
                      className={`tb-plugin-cap-pill ${cap.status === 'active' ? 'is-active' : ''}`}
                      title={`${cap.name} (${cap.status}): ${cap.description}`}
                    >
                      <span className="tb-plugin-cap-dot" aria-hidden="true" />
                      <span>{cap.name}</span>
                    </span>
                  ))}
                </div>

                {isExpanded ? (
                  <div className="tb-plugin-specs">
                    <div className="tb-plugin-spec-row">
                      <span className="tb-plugin-spec-label">Plugin ID</span>
                      <code className="tb-plugin-spec-code">{manifest.id}</code>
                    </div>
                    <div className="tb-plugin-spec-row">
                      <span className="tb-plugin-spec-label">Capabilities</span>
                      <ul className="tb-plugin-spec-list">
                        {manifest.capabilities.map((c) => (
                          <li key={c.id}>
                            <div className="tb-plugin-spec-cap-head">
                              <span>{c.name}</span>
                              <Badge tone={c.status === 'active' ? 'ok' : 'neutral'}>
                                {c.status}
                              </Badge>
                            </div>
                            <span>{c.description}</span>
                          </li>
                        ))}
                      </ul>
                    </div>
                    <div className="tb-plugin-spec-row">
                      <span className="tb-plugin-spec-label">Permissions</span>
                      <div className="tb-plugin-perm-pills">
                        {manifest.permissions.map((p) => (
                          <Badge key={p}>{PLUGIN_PERMISSION_META[p]?.label || p}</Badge>
                        ))}
                      </div>
                    </div>
                    <div className="tb-plugin-spec-row">
                      <span className="tb-plugin-spec-label">Dependencies</span>
                      <span>
                        {manifest.dependencies.length > 0
                          ? manifest.dependencies.map((d) => `${d.id} (${d.versionRange})`).join(', ')
                          : 'None (self-contained)'}
                      </span>
                    </div>
                  </div>
                ) : null}

                <div className="tb-plugin-card-foot">
                  <button
                    type="button"
                    className={`tb-plugin-specs-toggle ${isExpanded ? 'is-open' : ''}`}
                    onClick={() => setExpandedId(isExpanded ? null : manifest.id)}
                  >
                    <span>{isExpanded ? 'Hide specs' : 'Capabilities & specs'}</span>
                    <Icon name="chevronDown" size={12} />
                  </button>

                  <div className="tb-plugin-actions">
                    {entry.enabled && onTryInAssistant ? (
                      <button
                        type="button"
                        className="tb-store-pill-btn is-ghost"
                        onClick={() => onTryInAssistant(entry)}
                      >
                        <Icon name="assistant" size={12} />
                        <span>Use in Assistant</span>
                      </button>
                    ) : null}
                    {entry.installed ? (
                      <>
                        <button
                          type="button"
                          className={`tb-store-pill-btn ${entry.enabled ? '' : 'is-primary'}`}
                          disabled={isBusy}
                          onClick={() => void handleToggle(entry)}
                        >
                          {entry.enabled ? 'Disable' : 'Enable'}
                        </button>
                        <button
                          type="button"
                          className="tb-store-pill-btn is-ghost"
                          disabled={isBusy}
                          onClick={() => setConfirmRemove(entry)}
                        >
                          Remove
                        </button>
                      </>
                    ) : (
                      <button
                        type="button"
                        className="tb-store-pill-btn is-primary"
                        disabled={isBusy}
                        onClick={() => void handleInstall(entry)}
                      >
                        {isBusy ? 'Installing…' : 'Install Plugin'}
                      </button>
                    )}
                  </div>
                </div>
              </article>
            );
          })}
        </div>
      )}

      <Dialog
        open={Boolean(confirmRemove)}
        title="Remove Developer Plugin"
        onClose={() => setConfirmRemove(null)}
        footer={
          <>
            <Button onClick={() => setConfirmRemove(null)}>Cancel</Button>
            <Button
              variant="danger"
              onClick={() => {
                if (!confirmRemove) return;
                const target = confirmRemove;
                setConfirmRemove(null);
                void handleUninstall(target);
              }}
            >
              Remove Plugin
            </Button>
          </>
        }
      >
        <p style={{ margin: 0, lineHeight: 1.55 }}>
          Remove <strong>{confirmRemove?.manifest.name}</strong>? Any Assistant capabilities or tools
          relying on this engine will become unavailable until it is reinstalled.
        </p>
      </Dialog>
    </div>
  );
}
