import { useCallback, useEffect, useRef, useState } from 'react';
import { FitAddon } from '@xterm/addon-fit';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { Badge, Button } from '@design/index';
import type { RemoteLinuxExecutionProvider } from '@kernel/execution/execution-service';
import type { ToolboxSDK } from '@sdk/types';

function encodeBase64Utf8(text: string): string {
  const bytes = new TextEncoder().encode(text);
  let bin = '';
  const chunk = 0x8000;
  for (let i = 0; i < bytes.length; i += chunk) {
    bin += String.fromCharCode(...bytes.subarray(i, i + chunk));
  }
  return btoa(bin);
}

function decodeBase64Bytes(b64: string): Uint8Array {
  if (!b64) return new Uint8Array(0);
  const bin = atob(b64);
  const bytes = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) {
    bytes[i] = bin.charCodeAt(i);
  }
  return bytes;
}

function xtermTheme(mode: 'light' | 'dark') {
  if (mode === 'dark') {
    return {
      background: '#141413',
      foreground: '#f2f1ed',
      cursor: '#f2f1ed',
      cursorAccent: '#141413',
      selectionBackground: 'rgba(242, 241, 237, 0.22)',
    };
  }
  return {
    background: '#ffffff',
    foreground: '#141413',
    cursor: '#141413',
    cursorAccent: '#ffffff',
    selectionBackground: 'rgba(20, 20, 19, 0.16)',
  };
}

export interface LinuxTerminalPaneProps {
  sdk: ToolboxSDK;
  linux: RemoteLinuxExecutionProvider;
  sessionId: string;
  active: boolean;
  onTerminate: (sessionId: string) => void;
  onSessionUpdate?: (info: { status?: 'running' | 'exited'; pid?: number; tty?: string; isolation?: string }) => void;
}

export function LinuxTerminalPane({
  sdk,
  linux,
  sessionId,
  active,
  onTerminate,
  onSessionUpdate,
}: LinuxTerminalPaneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const [connState, setConnState] = useState<'connecting' | 'connected' | 'disconnected' | 'exited'>(
    'connecting',
  );
  const [connDetail, setConnDetail] = useState<string>('Establishing PTY stream...');
  const [reconnectSeq, setReconnectSeq] = useState(0);

  const sendResize = useCallback(() => {
    const fit = fitRef.current;
    const term = termRef.current;
    if (!fit || !term) return;
    try {
      fit.fit();
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'resize', cols: term.cols, rows: term.rows }));
      }
    } catch {
      /* ignore fit errors on hidden containers */
    }
  }, []);

  useEffect(() => {
    const container = hostRef.current;
    if (!container) return;

    const term = new Terminal({
      cursorBlink: true,
      fontFamily: "'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, monospace",
      fontSize: 12.5,
      lineHeight: 1.35,
      scrollback: 3000,
      theme: xtermTheme(sdk.theme.get()),
    });
    const fitAddon = new FitAddon();
    term.loadAddon(fitAddon);

    try {
      term.open(container);
      fitAddon.fit();
    } catch {
      /* ignore headless environment layout limits */
    }

    termRef.current = term;
    fitRef.current = fitAddon;

    const offTheme = sdk.theme.onChange((next) => {
      term.options.theme = xtermTheme(next);
    });

    const dataDisposable = term.onData((chunk) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'input', data: encodeBase64Utf8(chunk) }));
      }
    });

    let observer: ResizeObserver | null = null;
    if (typeof ResizeObserver !== 'undefined') {
      observer = new ResizeObserver(() => sendResize());
      observer.observe(container);
    }

    return () => {
      offTheme();
      dataDisposable.dispose();
      observer?.disconnect();
      termRef.current = null;
      fitRef.current = null;
      term.dispose();
    };
  }, [sdk.theme, sendResize]);

  useEffect(() => {
    if (active) {
      window.requestAnimationFrame(() => {
        sendResize();
        termRef.current?.focus();
      });
    }
  }, [active, sendResize]);

  useEffect(() => {
    let cancelled = false;
    let socket: WebSocket | null = null;
    setConnState('connecting');
    setConnDetail('Requesting session ticket...');

    const connect = async () => {
      try {
        const ticket = await linux.createWsTicket(sessionId);
        if (cancelled) return;
        const wsUrl = linux.buildWsUrl(ticket);
        socket = new WebSocket(wsUrl);
        wsRef.current = socket;

        socket.onopen = () => {
          if (cancelled) return;
          setConnState('connected');
          setConnDetail('Connected to Linux PTY');
          sendResize();
        };

        socket.onmessage = (ev) => {
          if (cancelled) return;
          let frame: { type?: string; data?: string; code?: number; session?: { pid?: number; tty?: string; isolation?: string; status?: 'running' | 'exited' } };
          try {
            frame = JSON.parse(typeof ev.data === 'string' ? ev.data : '');
          } catch {
            return;
          }
          if (frame.type === 'ready' && frame.session) {
            onSessionUpdate?.({
              pid: frame.session.pid,
              tty: frame.session.tty,
              isolation: frame.session.isolation,
              status: frame.session.status,
            });
          } else if (frame.type === 'replay' && frame.data) {
            termRef.current?.reset();
            termRef.current?.write(decodeBase64Bytes(frame.data));
          } else if (frame.type === 'output' && frame.data) {
            termRef.current?.write(decodeBase64Bytes(frame.data));
          } else if (frame.type === 'exit') {
            setConnState('exited');
            setConnDetail(`Shell exited (code ${frame.code ?? 0})`);
            onSessionUpdate?.({ status: 'exited' });
          } else if (frame.type === 'ping') {
            socket?.send(JSON.stringify({ type: 'pong' }));
          }
        };

        socket.onclose = () => {
          if (cancelled) return;
          wsRef.current = null;
          setConnState((prev) => (prev === 'exited' ? 'exited' : 'disconnected'));
          setConnDetail((prev) =>
            prev.startsWith('Shell exited') ? prev : 'Detached (session preserved on backend)',
          );
        };

        socket.onerror = () => {
          if (cancelled) return;
          setConnState('disconnected');
          setConnDetail('WebSocket connection error');
        };
      } catch (err) {
        if (cancelled) return;
        setConnState('disconnected');
        setConnDetail(err instanceof Error ? err.message : 'Unable to attach Linux PTY session');
      }
    };

    void connect();

    return () => {
      cancelled = true;
      if (socket && socket.readyState <= WebSocket.OPEN) {
        socket.close(1000, 'Detached terminal view');
      }
      wsRef.current = null;
    };
  }, [linux, onSessionUpdate, reconnectSeq, sendResize, sessionId]);

  return (
    <div
      className="tb-linux-term-wrap"
      style={{ display: active ? 'flex' : 'none' }}
      aria-label={`Linux PTY terminal ${sessionId}`}
    >
      <div className="tb-linux-term-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          <Badge tone={connState === 'connected' ? 'ok' : connState === 'exited' ? 'warn' : 'neutral'}>
            {connState}
          </Badge>
          <span style={{ fontSize: 11, color: 'var(--tb-text-secondary)' }}>{connDetail}</span>
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
          {connState === 'connected' ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => wsRef.current?.send(JSON.stringify({ type: 'signal', sig: 'SIGINT' }))}
            >
              Ctrl+C
            </Button>
          ) : (
            <Button size="sm" onClick={() => setReconnectSeq((n) => n + 1)}>
              Reconnect
            </Button>
          )}
          <Button size="sm" variant="danger" onClick={() => onTerminate(sessionId)}>
            Terminate
          </Button>
        </div>
      </div>
      <div ref={hostRef} className="tb-xterm-host" />
    </div>
  );
}
