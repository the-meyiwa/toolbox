import './legacy-tool-foundation.css';
import '../../../legacy-toolbox/css/kit.css';
import './rebirth-bridge.css';
import { useEffect, useRef, useState } from 'react';
import { Button, Icon } from '@design/index';
import { AppIconView } from '@shell/AppIconView';
import type { AppIcon } from '@runtime/manifest';
import type { AppMenuSection, ToolboxSDK } from '@sdk/types';
import { giveToTool, toItem } from '../../../legacy-toolbox/js/lib/interop.js';
import { acknowledgeHandoff, takeHandoff } from '../../../legacy-toolbox/js/lib/artifacts.js';
import { keepToolWork, startFresh } from '../../../legacy-toolbox/js/lib/tool-state.js';
import { setContextSource } from '../../../legacy-toolbox/js/lib/assistant-context.js';
import { observeToolOutputs } from '../../../legacy-toolbox/js/lib/output-cleanup.js';
import { TOOL_SETTINGS } from '../../../legacy-toolbox/js/registry/tool-settings.js';
import {
  canAccessLegacyTool,
  getLegacyToolDefById,
} from './legacy-tool-catalog';

export interface LegacyToolModule {
  render: (container: HTMLElement) => void | Promise<void>;
  destroy?: () => void;
  setArtifact?: (item: Record<string, unknown>) => void | Promise<void>;
}

export interface StoreToolSurfaceProps {
  sdk: ToolboxSDK;
  toolId: string;
  toolName?: string;
  toolDescription?: string;
  toolIcon?: AppIcon;
  fullBleed?: boolean;
  loadModule: () => Promise<{ default?: LegacyToolModule } & Partial<LegacyToolModule>>;
  loadStyle?: () => Promise<unknown>;
  loadStyles?: Array<() => Promise<unknown>>;
  menus?: AppMenuSection[];
  onMenuAction?: (actionId: string, root: HTMLElement) => void;
  resolveToolAppId?: (legacyToolId: string) => string | undefined;
}

const DEFAULT_TOOL_MENUS: AppMenuSection[] = [
  {
    id: 'tool',
    label: 'Tool',
    items: [
      { id: 'tool:focus-input', label: 'Focus Primary Input', shortcut: 'Ctrl+L' },
      { id: 'tool:copy-output', label: 'Copy Output' },
      { id: 'tool:preferences', label: 'Tool Preferences…', separator: true },
      { id: 'tool:start-fresh', label: 'Start Fresh' },
      { id: 'tool:reload', label: 'Reload Tool' },
    ],
  },
];

const consumedLaunchQueryByInstance = new Map<string, string>();

async function handoffVfsFileToTool(
  sdk: ToolboxSDK,
  filePath: string,
  root: HTMLElement,
  instance: LegacyToolModule | null,
): Promise<void> {
  try {
    const bytes = await sdk.fs.readFile(filePath);
    const stat = await sdk.fs.stat(filePath);
    const copy = new Uint8Array(bytes.byteLength);
    copy.set(bytes);
    const file = new File([copy.buffer], stat.name, {
      type: stat.mimeType || 'application/octet-stream',
      lastModified: stat.updatedAt,
    });

    // Prefer main's universal interop delivery (`instance.setArtifact` or file input)
    const item = await toItem(file, { from: 'files' });
    if (item && (await giveToTool(instance as Record<string, unknown> | null, root, item))) {
      return;
    }

    const dropzone = root.querySelector('.fz, [data-dropzone]') as HTMLElement | null;
    if (dropzone && typeof DataTransfer !== 'undefined') {
      const dt = new DataTransfer();
      dt.items.add(file);
      const ev = new DragEvent('drop', { bubbles: true, cancelable: true, dataTransfer: dt });
      dropzone.dispatchEvent(ev);
    }
  } catch {
    /* file handoff is best-effort if the tool does not declare a file input */
  }
}

export function StoreToolSurface({
  sdk,
  toolId,
  toolName,
  toolDescription,
  toolIcon,
  fullBleed = false,
  loadModule,
  loadStyle,
  loadStyles,
  menus,
  onMenuAction,
  resolveToolAppId,
}: StoreToolSurfaceProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [showLoader, setShowLoader] = useState(false);
  const [reloadNonce, setReloadNonce] = useState(0);

  const effectiveMenus = menus && menus.length > 0 ? menus : DEFAULT_TOOL_MENUS;
  const displayName = toolName || sdk.app.name;
  const hasPrefs = Object.prototype.hasOwnProperty.call(TOOL_SETTINGS, toolId);
  const relatedTools = (getLegacyToolDefById(toolId)?.related || [])
    .map((id) => getLegacyToolDefById(id))
    .filter((d): d is NonNullable<typeof d> => Boolean(d && !d.hidden && canAccessLegacyTool(d.legacyId)));

  const handleOpenToolPrefs = () => {
    window.dispatchEvent(
      new CustomEvent('toolbox:open-settings', { detail: { section: 'tools', toolId } }),
    );
  };

  const handleStartFresh = () => {
    void Promise.resolve(startFresh(toolId))
      .catch(() => {})
      .finally(() => setReloadNonce((n) => n + 1));
  };

  useEffect(() => {
    void sdk.menus.setMenus(effectiveMenus).catch(() => {});
    const unsub = sdk.menus.onAction((actionId) => {
      if (actionId === 'tool:reload') {
        setReloadNonce((n) => n + 1);
        return;
      }
      if (actionId === 'tool:preferences') {
        handleOpenToolPrefs();
        return;
      }
      if (actionId === 'tool:start-fresh') {
        handleStartFresh();
        return;
      }
      const root = hostRef.current;
      if (!root) return;
      if (actionId === 'tool:focus-input') {
        const el = root.querySelector(
          'textarea, input[type="search"], input[type="text"], input:not([type="hidden"]):not([type="file"])',
        ) as HTMLElement | null;
        el?.focus();
        return;
      }
      if (actionId === 'tool:copy-output') {
        const copyBtn = root.querySelector('.copy-btn, [data-act="copy"]') as HTMLElement | null;
        if (copyBtn) {
          copyBtn.click();
          return;
        }
        const out = root.querySelector('.kit-pre, .tool-output, pre, output') as HTMLElement | null;
        const text = out?.textContent?.trim();
        if (text) {
          void sdk.clipboard.writeText(text).catch(() => {});
        }
        return;
      }
      onMenuAction?.(actionId, root);
    });
    return () => {
      unsub();
    };
  }, [sdk, effectiveMenus, onMenuAction]);

  // Intercept legacy cross-tool hash links (#tool/<id>) and open them inside Rebirth
  useEffect(() => {
    const el = hostRef.current;
    if (!el || !resolveToolAppId) return;
    const onClick = (ev: MouseEvent) => {
      const anchor = (ev.target as HTMLElement | null)?.closest('a[href^="#"]') as HTMLAnchorElement | null;
      if (!anchor) return;
      const href = anchor.getAttribute('href') || '';
      const match = /^#(?:tool\/)?([a-z0-9-]+)(?:\?.*)?$/i.exec(href);
      if (!match) return;
      const targetAppId = resolveToolAppId(match[1]!);
      if (!targetAppId) return;
      ev.preventDefault();
      ev.stopPropagation();
      void sdk.system?.launchApp?.(targetAppId).catch(() => {});
    };
    el.addEventListener('click', onClick);
    return () => el.removeEventListener('click', onClick);
  }, [sdk, resolveToolAppId]);

  useEffect(() => {
    let cancelled = false;
    let instance: LegacyToolModule | null = null;
    let toolWorkHandle: { detach?: () => Promise<void> | void; flush?: () => Promise<void> | void } | null = null;
    let outputObserver: MutationObserver | null = null;
    const el = hostRef.current;
    if (!el) return;

    const prevBodyToolId = typeof document !== 'undefined' ? document.body.dataset.toolId : undefined;
    if (typeof document !== 'undefined') {
      document.body.dataset.toolId = toolId;
    }

    // If launched with query params (e.g., from a merged route like #json-formatter -> ?mode=format),
    // consume them once per instance so returning to this tool later restores saved work via keepToolWork.
    const rawLaunchQuery =
      typeof sdk.app.launchArgs?.query === 'string' && sdk.app.launchArgs.query
        ? sdk.app.launchArgs.query
        : '';
    const launchQuery =
      rawLaunchQuery && consumedLaunchQueryByInstance.get(sdk.app.instanceId) !== rawLaunchQuery
        ? rawLaunchQuery
        : '';
    if (launchQuery) {
      consumedLaunchQueryByInstance.set(sdk.app.instanceId, launchQuery);
    }
    const mergedFrom = launchQuery
      ? new URLSearchParams(launchQuery.startsWith('?') ? launchQuery.slice(1) : launchQuery).get('mergedFrom')
      : null;
    if (launchQuery && typeof window !== 'undefined') {
      try {
        const q = launchQuery.startsWith('?') ? launchQuery : `?${launchQuery}`;
        window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}#${toolId}${q}`);
      } catch {
        /* ignore */
      }
    }

    const onIncomingWork = async (ev: Event) => {
      const detail = (ev as CustomEvent<{ toolId?: string }>).detail;
      if (detail?.toolId !== toolId || !instance) return;
      const incoming = takeHandoff(toolId);
      if (!incoming) return;
      try {
        await toolWorkHandle?.detach?.();
        const accepted = await giveToTool(instance as unknown as Record<string, unknown>, el, incoming);
        if (!accepted) throw new Error('The tool did not accept this input.');
        acknowledgeHandoff(incoming);
      } catch (err) {
        acknowledgeHandoff(incoming, err);
      }
    };
    window.addEventListener('toolbox:incomingwork', onIncomingWork);

    // Ensure document viewport is never offset by an earlier scroll or body modal
    if (typeof window !== 'undefined' && (window.scrollY !== 0 || window.scrollX !== 0)) {
      window.scrollTo(0, 0);
    }

    setLoading(true);
    setShowLoader(false);
    setError(null);
    el.innerHTML = '';

    // Only surface subtle spinner if mount takes > 140ms (avoids flash on preloaded tools)
    const loaderTimer = window.setTimeout(() => {
      if (!cancelled) setShowLoader(true);
    }, 140);

    (async () => {
      try {
        const styleLoaders: Array<() => Promise<unknown>> = [];
        if (loadStyle) styleLoaders.push(loadStyle);
        if (loadStyles) styleLoaders.push(...loadStyles);
        if (styleLoaders.length > 0) {
          await Promise.all(styleLoaders.map((fn) => fn()));
        }
        const mod = await loadModule();
        if (cancelled) return;
        const tool = (mod.default || mod) as LegacyToolModule;
        if (!tool || typeof tool.render !== 'function') {
          throw new Error('Tool module does not provide a render() entry point.');
        }
        instance = tool;
        await tool.render(el);
        if (!cancelled) {
          try {
            outputObserver = observeToolOutputs(el);
          } catch {
            outputObserver = null;
          }
          window.clearTimeout(loaderTimer);
          setLoading(false);
          setShowLoader(false);
          sdk.lifecycle.ready();
          try {
                setContextSource(() => ({
                  page: 'tool',
                  tool: { id: toolId, name: displayName, description: toolDescription ?? '' },
                  instance,
                  root: el,
                }));
          } catch {
            /* ignore */
          }
          if (typeof window !== 'undefined' && (window.scrollY !== 0 || window.scrollX !== 0)) {
            window.scrollTo(0, 0);
          }

          // Deliver any pending interop handoff from another tool or Assistant
          const pendingHandoff = takeHandoff(toolId);
          if (pendingHandoff) {
            try {
              const accepted = await giveToTool(instance as unknown as Record<string, unknown>, el, pendingHandoff);
              acknowledgeHandoff(pendingHandoff, accepted ? undefined : new Error('Tool did not accept input'));
            } catch (err) {
              acknowledgeHandoff(pendingHandoff, err);
            }
          } else {
            const filePath =
              typeof sdk.app.launchArgs?.filePath === 'string' && sdk.app.launchArgs.filePath
                ? sdk.app.launchArgs.filePath
                : null;
            if (filePath) {
              await handoffVfsFileToTool(sdk, filePath, el, instance);
            } else {
              // Restore and keep tool work across switches (synchronous handle registration)
              try {
                toolWorkHandle =
                  keepToolWork({
                    toolId,
                    root: el,
                    instance: instance as unknown as Record<string, unknown>,
                    skipRestore: Boolean(launchQuery),
                    mergedFrom,
                  }) ?? null;
              } catch {
                toolWorkHandle = null;
              }
            }
          }
          // Clean up temporary query hash after the tool has read its preset params
          if (launchQuery && typeof window !== 'undefined') {
            try {
              window.history.replaceState(null, '', `${window.location.pathname}${window.location.search}`);
            } catch {
              /* ignore */
            }
          }
        }
      } catch (err) {
        if (!cancelled) {
          window.clearTimeout(loaderTimer);
          setLoading(false);
          setShowLoader(false);
          setError(err instanceof Error ? err.message : 'Unable to load tool.');
        }
      }
    })();

    return () => {
      cancelled = true;
      window.clearTimeout(loaderTimer);
      window.removeEventListener('toolbox:incomingwork', onIncomingWork);
      try {
        outputObserver?.disconnect();
      } catch {
        /* ignore */
      }
      if (typeof document !== 'undefined' && document.body.dataset.toolId === toolId) {
        if (prevBodyToolId) document.body.dataset.toolId = prevBodyToolId;
        else delete document.body.dataset.toolId;
      }
      try {
        void toolWorkHandle?.detach?.();
      } catch {
        /* ignore */
      }
      try {
        setContextSource(null);
      } catch {
        /* ignore */
      }
      try {
        instance?.destroy?.();
      } catch {
        // ignore cleanup errors on unmount
      }
      // Clean up any orphaned legacy body-mounted dialogs when leaving a tool
      if (typeof document !== 'undefined') {
        document.querySelectorAll('.custom-dialog-backdrop').forEach((node) => node.remove());
      }
      if (el) el.innerHTML = '';
    };
  }, [sdk, toolId, loadModule, loadStyle, loadStyles, reloadNonce]);

  if (error) {
    return (
      <div
        className="tb-app tb-rebirth-tool-host"
        data-rebirth-tool={toolId}
        data-rebirth-fullbleed={fullBleed ? 'true' : undefined}
      >
        <div className="tb-rebirth-tool-error" role="alert">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--tb-text)' }}>
            <Icon name="alert" size={16} />
            <strong>{displayName} could not load</strong>
          </div>
          <p style={{ margin: 0, maxWidth: 440 }}>{error}</p>
          <Button size="sm" variant="primary" onClick={() => setReloadNonce((n) => n + 1)}>
            <Icon name="refresh" size={13} />
            <span>Retry</span>
          </Button>
        </div>
      </div>
    );
  }

  const innerBody = (
    <>
      {loading && showLoader ? (
        <div className="tb-rebirth-tool-loading" role="status">
          <span className="tb-rebirth-tool-spinner" aria-hidden="true" />
          <span>Opening {displayName}…</span>
        </div>
      ) : null}
      <div
        ref={hostRef}
        className="tb-rebirth-tool-body"
        style={{
          display: loading ? 'none' : undefined,
        }}
      />
    </>
  );

  return (
    <div
      className="tb-app tb-rebirth-tool-host"
      data-rebirth-tool={toolId}
      data-rebirth-fullbleed={fullBleed ? 'true' : undefined}
    >
      {fullBleed ? (
        innerBody
      ) : (
        <div className="tb-rebirth-tool-shell">
          <header className="tb-rebirth-tool-header">
            {toolIcon ? (
              <span className="tb-rebirth-tool-header-icon" aria-hidden="true">
                <AppIconView appId={sdk.app.id} icon={toolIcon} size={22} />
              </span>
            ) : null}
            <div className="tb-rebirth-tool-header-copy">
              <h1 className="tb-rebirth-tool-header-title">{displayName}</h1>
              {toolDescription ? (
                <p className="tb-rebirth-tool-header-desc">{toolDescription}</p>
              ) : null}
            </div>
            <div className="tb-rebirth-tool-header-actions">
              {hasPrefs ? (
                <button
                  type="button"
                  className="tb-rebirth-tool-action-btn"
                  title={`${displayName} preferences`}
                  aria-label={`${displayName} preferences`}
                  onClick={handleOpenToolPrefs}
                >
                  <Icon name="settings" size={14} />
                  <span>Preferences</span>
                </button>
              ) : null}
              <button
                type="button"
                className="tb-rebirth-tool-action-btn"
                title="Reset inputs and start fresh"
                aria-label="Start fresh"
                onClick={handleStartFresh}
              >
                <Icon name="refresh" size={13} />
                <span>Start fresh</span>
              </button>
            </div>
          </header>
          {innerBody}
          {relatedTools.length > 0 ? (
            <aside className="tb-rebirth-tool-related" aria-label="Related tools">
              <span className="tb-rebirth-tool-related-label">Related tools</span>
              <div className="tb-rebirth-tool-related-chips">
                {relatedTools.map((rel) => (
                  <button
                    key={rel.legacyId}
                    type="button"
                    className="tb-rebirth-tool-related-chip"
                    onClick={() => {
                      window.dispatchEvent(
                        new CustomEvent('toolbox:open-tool', { detail: { toolId: rel.legacyId } }),
                      );
                    }}
                  >
                    <AppIconView appId={rel.appId} icon={{ kind: 'svg', svg: rel.svgIcon }} size={16} />
                    <span>{rel.name}</span>
                  </button>
                ))}
              </div>
            </aside>
          ) : null}
        </div>
      )}
    </div>
  );
}
