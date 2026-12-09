import { useCallback, useEffect, useState } from 'react';
import { Badge, Button, Icon, Input } from '@design/index';
import type { PreviewEntry, RemoteLinuxExecutionProvider } from '@kernel/execution/execution-service';

export interface EnvironmentPreviewPanelProps {
  linux?: RemoteLinuxExecutionProvider;
  onOpenEnvironments?: () => void;
}

export function EnvironmentPreviewPanel({ linux, onOpenEnvironments }: EnvironmentPreviewPanelProps) {
  const [portInput, setPortInput] = useState('5173');
  const [previews, setPreviews] = useState<PreviewEntry[]>([]);
  const [detectedPorts, setDetectedPorts] = useState<number[]>([]);
  const [activePort, setActivePort] = useState<number | null>(null);
  const [iframeKey, setIframeKey] = useState(0);
  const [loading, setLoading] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const detect = useCallback(async () => {
    if (!linux) return;
    setLoading(true);
    setError(null);
    try {
      const res = await linux.listPreviews();
      const list = res.previews || [];
      setPreviews(list);
      setDetectedPorts(res.detectedPorts || []);
      const first = list[0];
      if (first && activePort === null) {
        setActivePort(first.port);
      }
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not inspect running ports.');
    } finally {
      setLoading(false);
    }
  }, [activePort, linux]);

  useEffect(() => {
    void detect();
  }, [detect]);

  const openPort = async (portNum: number) => {
    if (!linux) return;
    setLoading(true);
    setError(null);
    try {
      const created = await linux.createPreview(portNum);
      setPreviews((prev) => [...prev.filter((p) => p.port !== created.port), created]);
      setActivePort(created.port);
      setIframeKey((k) => k + 1);
    } catch (err) {
      setError(err instanceof Error ? err.message : 'Could not open preview for that port.');
    } finally {
      setLoading(false);
    }
  };

  const activePreview = previews.find((p) => p.port === activePort) || null;

  if (!linux) {
    return (
      <div className="tb-app-empty" style={{ gap: 8 }}>
        <Icon name="alert" size={22} />
        <div style={{ fontWeight: 600, fontSize: 13 }}>Development environment unavailable</div>
        <div style={{ fontSize: 12, maxWidth: 320 }}>
          Start a Linux development environment to preview Vite, Next.js, or Python servers.
        </div>
      </div>
    );
  }

  return (
    <div style={{ display: 'flex', flexDirection: 'column', height: '100%', minHeight: 0 }}>
      <div
        style={{
          display: 'flex',
          alignItems: 'center',
          flexWrap: 'wrap',
          gap: 6,
          padding: '8px 10px',
          borderBottom: '1px solid var(--tb-border)',
          background: 'var(--tb-surface-secondary)',
        }}
      >
        <Input
          value={portInput}
          onChange={(e) => setPortInput(e.target.value)}
          placeholder="Port (e.g. 5173)"
          aria-label="Development server port"
          style={{ width: 110, height: 26, fontSize: 12 }}
        />
        <Button
          size="sm"
          variant="primary"
          disabled={loading}
          onClick={() => {
            const p = Number.parseInt(portInput, 10);
            if (Number.isInteger(p)) void openPort(p);
            else setError('Enter a valid port number (1024–65535).');
          }}
        >
          Open Port
        </Button>
        <Button
          size="sm"
          variant="ghost"
          disabled={loading}
          title="Detect listening ports"
          aria-label="Detect listening ports"
          onClick={() => void detect()}
        >
          <Icon name="refresh" size={13} />
        </Button>
        {detectedPorts.length > 0 && (
          <div style={{ display: 'flex', alignItems: 'center', gap: 4, flexWrap: 'wrap' }}>
            <span style={{ fontSize: 11, color: 'var(--tb-text-muted)' }}>Listening:</span>
            {detectedPorts.map((p) => (
              <Button key={p} size="sm" variant="ghost" onClick={() => void openPort(p)}>
                :{p}
              </Button>
            ))}
          </div>
        )}
        {activePreview && (
          <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 4 }}>
            <Button
              size="sm"
              variant="ghost"
              title="Reload preview"
              aria-label="Reload preview"
              onClick={() => setIframeKey((k) => k + 1)}
            >
              <Icon name="refresh" size={13} />
            </Button>
            <Button
              size="sm"
              variant="ghost"
              title="Open in new browser tab"
              aria-label="Open in new browser tab"
              onClick={() => window.open(activePreview.url, '_blank', 'noopener,noreferrer')}
            >
              <Icon name="externalLink" size={13} />
            </Button>
          </div>
        )}
      </div>

      {previews.length > 0 && (
        <div
          style={{
            display: 'flex',
            alignItems: 'center',
            gap: 4,
            padding: '4px 10px',
            borderBottom: '1px solid var(--tb-border)',
            overflowX: 'auto',
          }}
        >
          {previews.map((p) => (
            <button
              key={p.port}
              type="button"
              onClick={() => setActivePort(p.port)}
              style={{
                display: 'inline-flex',
                alignItems: 'center',
                gap: 6,
                padding: '3px 8px',
                borderRadius: 'var(--tb-radius-sm)',
                border: activePort === p.port ? '1px solid var(--tb-accent)' : '1px solid var(--tb-border)',
                background: activePort === p.port ? 'var(--tb-surface-primary)' : 'transparent',
                color: 'var(--tb-text-primary)',
                fontSize: 11.5,
                cursor: 'pointer',
              }}
            >
              <span>:{p.port}</span>
              <Badge tone="ok">signed</Badge>
            </button>
          ))}
        </div>
      )}

      {error && (
        <div
          role="alert"
          style={{
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
            padding: '8px 10px',
            fontSize: 12,
            borderBottom: '1px solid var(--tb-border)',
            color: 'var(--tb-danger)',
          }}
        >
          <span>{error}</span>
          {onOpenEnvironments && (
            <Button size="sm" variant="ghost" onClick={onOpenEnvironments}>
              Open Environments
            </Button>
          )}
        </div>
      )}

      <div style={{ flex: 1, minHeight: 0, position: 'relative' }}>
        {activePreview ? (
          <iframe
            key={`${activePreview.port}-${iframeKey}`}
            src={activePreview.url}
            title={`Development preview on port ${activePreview.port}`}
            sandbox="allow-scripts allow-same-origin allow-forms allow-popups"
            style={{ width: '100%', height: '100%', border: 'none', background: '#ffffff' }}
          />
        ) : (
          <div className="tb-app-empty" style={{ gap: 8 }}>
            <Icon name="eye" size={22} />
            <div style={{ fontWeight: 600, fontSize: 13 }}>No active server preview</div>
            <div style={{ fontSize: 12, maxWidth: 340 }}>
              Start a dev server (for example Vite on port 5173 or Python HTTP on 8000) in your Linux environment, then open its port here.
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
