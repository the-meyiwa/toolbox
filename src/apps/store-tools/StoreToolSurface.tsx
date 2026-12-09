import { useEffect, useRef, useState } from 'react';
import { Button, Icon } from '@design/index';
import type { AppMenuSection, ToolboxSDK } from '@sdk/types';
import './rebirth-bridge.css';

interface LegacyToolModule {
  render: (container: HTMLElement) => void | Promise<void>;
  destroy?: () => void;
}

export interface StoreToolSurfaceProps {
  sdk: ToolboxSDK;
  toolId: string;
  loadModule: () => Promise<{ default?: LegacyToolModule } & Partial<LegacyToolModule>>;
  loadStyle?: () => Promise<unknown>;
  menus?: AppMenuSection[];
  onMenuAction?: (actionId: string, root: HTMLElement) => void;
}

export function StoreToolSurface({
  sdk,
  toolId,
  loadModule,
  loadStyle,
  menus,
  onMenuAction,
}: StoreToolSurfaceProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const [error, setError] = useState<string | null>(null);
  const [loading, setLoading] = useState(true);
  const [reloadNonce, setReloadNonce] = useState(0);

  useEffect(() => {
    if (!menus || !menus.length) return;
    void sdk.menus.setMenus(menus);
    const unsub = sdk.menus.onAction((actionId) => {
      if (hostRef.current && onMenuAction) {
        onMenuAction(actionId, hostRef.current);
      }
    });
    return () => {
      unsub();
    };
  }, [sdk, menus, onMenuAction]);

  useEffect(() => {
    let cancelled = false;
    let instance: LegacyToolModule | null = null;
    const el = hostRef.current;
    if (!el) return;

    setLoading(true);
    setError(null);
    el.innerHTML = '';

    (async () => {
      try {
        if (loadStyle) {
          await loadStyle();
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
          setLoading(false);
          sdk.lifecycle.ready();
        }
      } catch (err) {
        if (!cancelled) {
          setLoading(false);
          setError(err instanceof Error ? err.message : 'Unable to load tool.');
        }
      }
    })();

    return () => {
      cancelled = true;
      try {
        instance?.destroy?.();
      } catch {
        // ignore cleanup errors on unmount
      }
      if (el) el.innerHTML = '';
    };
  }, [sdk, toolId, loadModule, loadStyle, reloadNonce]);

  if (error) {
    return (
      <div className="tb-app tb-rebirth-tool-host" data-rebirth-tool={toolId}>
        <div className="tb-rebirth-tool-error" role="alert">
          <div style={{ display: 'flex', alignItems: 'center', gap: 8, color: 'var(--tb-text)' }}>
            <Icon name="alert" size={16} />
            <strong>{sdk.app.name} could not load</strong>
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

  return (
    <div className="tb-app tb-rebirth-tool-host" data-rebirth-tool={toolId}>
      {loading ? (
        <div className="tb-rebirth-tool-loading" role="status">
          Loading {sdk.app.name}...
        </div>
      ) : null}
      <div
        ref={hostRef}
        style={{
          width: '100%',
          height: '100%',
          minHeight: 0,
          display: loading ? 'none' : 'contents',
        }}
      />
    </div>
  );
}
