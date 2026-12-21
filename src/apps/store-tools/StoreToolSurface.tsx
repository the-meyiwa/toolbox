import './legacy-tool-foundation.css';
import '../../../legacy-toolbox/css/kit.css';
import './rebirth-bridge.css';
import { useEffect, useRef, useState } from 'react';
import { Button, Icon } from '@design/index';
import { AppIconView } from '@shell/AppIconView';
import type { AppIcon } from '@runtime/manifest';
import type { AppMenuSection, ToolboxSDK } from '@sdk/types';

export interface LegacyToolModule {
  render: (container: HTMLElement) => void | Promise<void>;
  destroy?: () => void;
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
      { id: 'tool:reload', label: 'Reload Tool', separator: true },
    ],
  },
];

async function handoffVfsFileToTool(
  sdk: ToolboxSDK,
  filePath: string,
  root: HTMLElement,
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

    const input = root.querySelector('input[type="file"]') as HTMLInputElement | null;
    if (input && typeof DataTransfer !== 'undefined') {
      const dt = new DataTransfer();
      dt.items.add(file);
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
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

  useEffect(() => {
    void sdk.menus.setMenus(effectiveMenus).catch(() => {});
    const unsub = sdk.menus.onAction((actionId) => {
      if (actionId === 'tool:reload') {
        setReloadNonce((n) => n + 1);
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
    const el = hostRef.current;
    if (!el) return;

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
          window.clearTimeout(loaderTimer);
          setLoading(false);
          setShowLoader(false);
          sdk.lifecycle.ready();
          if (typeof window !== 'undefined' && (window.scrollY !== 0 || window.scrollX !== 0)) {
            window.scrollTo(0, 0);
          }
          const filePath =
            typeof sdk.app.launchArgs?.filePath === 'string' && sdk.app.launchArgs.filePath
              ? sdk.app.launchArgs.filePath
              : null;
          if (filePath) {
            void handoffVfsFileToTool(sdk, filePath, el);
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
                <AppIconView icon={toolIcon} size={22} />
              </span>
            ) : null}
            <div className="tb-rebirth-tool-header-copy">
              <h1 className="tb-rebirth-tool-header-title">{displayName}</h1>
              {toolDescription ? (
                <p className="tb-rebirth-tool-header-desc">{toolDescription}</p>
              ) : null}
            </div>
          </header>
          {innerBody}
        </div>
      )}
    </div>
  );
}
