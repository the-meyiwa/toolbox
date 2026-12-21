import { useCallback, useEffect, useRef, useState } from 'react';
import { FitAddon } from '@xterm/addon-fit';
import { SearchAddon } from '@xterm/addon-search';
import { WebLinksAddon } from '@xterm/addon-web-links';
import { Terminal } from '@xterm/xterm';
import '@xterm/xterm/css/xterm.css';
import { Badge, Button, Icon, Input } from '@design/index';
import {
  EnvironmentsError,
  type LinuxSessionInfo,
  type RemoteLinuxExecutionProvider,
} from '@kernel/execution/execution-service';
import type { ToolboxSDK } from '@sdk/types';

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
      background: '#171819',
      foreground: '#f1f1ef',
      cursor: '#f1f1ef',
      cursorAccent: '#171819',
      selectionBackground: 'rgba(241, 241, 239, 0.22)',
    };
  }
  return {
    background: '#ffffff',
    foreground: '#202123',
    cursor: '#202123',
    cursorAccent: '#ffffff',
    selectionBackground: 'rgba(32, 33, 35, 0.16)',
  };
}

export interface LinuxTerminalPaneProps {
  sdk: ToolboxSDK;
  linux: RemoteLinuxExecutionProvider;
  envId?: string;
  sessionId: string;
  active: boolean;
  onTerminate: (sessionId: string) => void;
  onSessionRecovered?: (oldSessionId: string, nextSession: LinuxSessionInfo) => void;
  onSessionUpdate?: (info: { status?: 'running' | 'exited'; pid?: number; tty?: string; isolation?: string }) => void;
}

type ConnState = 'connecting' | 'connected' | 'reconnecting' | 'disconnected' | 'exited';

export function LinuxTerminalPane({
  sdk,
  linux,
  envId,
  sessionId,
  active,
  onTerminate,
  onSessionRecovered,
  onSessionUpdate,
}: LinuxTerminalPaneProps) {
  const hostRef = useRef<HTMLDivElement>(null);
  const termRef = useRef<Terminal | null>(null);
  const fitRef = useRef<FitAddon | null>(null);
  const searchRef = useRef<SearchAddon | null>(null);
  const wsRef = useRef<WebSocket | null>(null);

  const [connState, setConnState] = useState<ConnState>('connecting');
  const [connDetail, setConnDetail] = useState<string>('Connecting to shell...');
  const [rttMs, setRttMs] = useState<number | null>(null);
  const [reconnectSeq, setReconnectSeq] = useState(0);
  const [searchOpen, setSearchOpen] = useState(false);
  const [searchQuery, setSearchQuery] = useState('');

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
      fontFamily: "'Geist Mono', 'JetBrains Mono Variable', 'JetBrains Mono', ui-monospace, monospace",
      fontSize: 12.5,
      lineHeight: 1.4,
      scrollback: 5000,
      theme: xtermTheme(sdk.theme.get()),
    });
    const fitAddon = new FitAddon();
    const searchAddon = new SearchAddon();
    const webLinksAddon = new WebLinksAddon();
    term.loadAddon(fitAddon);
    term.loadAddon(searchAddon);
    term.loadAddon(webLinksAddon);

    try {
      term.open(container);
      fitAddon.fit();
    } catch {
      /* ignore headless environment layout limits */
    }

    termRef.current = term;
    fitRef.current = fitAddon;
    searchRef.current = searchAddon;

    const offTheme = sdk.theme.onChange((next) => {
      term.options.theme = xtermTheme(next);
    });

    const dataDisposable = term.onData((chunk) => {
      const ws = wsRef.current;
      if (ws && ws.readyState === WebSocket.OPEN) {
        ws.send(JSON.stringify({ type: 'input', data: chunk }));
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
      searchRef.current = null;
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
    let retryTimer: ReturnType<typeof setTimeout> | null = null;
    let pingTimer: ReturnType<typeof setInterval> | null = null;
    let attempt = 0;
    let exited = false;

    const scheduleReconnect = (reason: string) => {
      if (cancelled || exited) return;
      attempt += 1;
      if (attempt > 6) {
        setConnState('disconnected');
        setConnDetail(`${reason}. Click Reconnect to try again.`);
        return;
      }
      const delayMs = Math.min(15_000, 1000 * 2 ** (attempt - 1));
      setConnState('reconnecting');
      setConnDetail(`${reason}. Reconnecting in ${Math.round(delayMs / 1000)}s...`);
      retryTimer = setTimeout(() => {
        if (!cancelled && !exited) void connect();
      }, delayMs);
    };

    const connect = async () => {
      if (cancelled || exited) return;
      setConnState(attempt === 0 ? 'connecting' : 'reconnecting');
      setConnDetail(attempt === 0 ? 'Connecting to shell...' : `Reconnecting (attempt ${attempt})...`);

      try {
        const ticket = await linux.createWsTicket(sessionId, envId);
        if (cancelled) return;
        const wsUrl = linux.buildWsUrl(ticket);
        socket = new WebSocket(wsUrl);
        wsRef.current = socket;

        socket.onopen = () => {
          if (cancelled) return;
          attempt = 0;
          setConnState('connected');
          setConnDetail('Connected');
          sendResize();
          // Measure real round-trip latency via ping/pong
          try {
            socket?.send(JSON.stringify({ type: 'ping', at: Date.now() }));
          } catch {
            /* ignore */
          }
          if (pingTimer) clearInterval(pingTimer);
          pingTimer = setInterval(() => {
            if (socket && socket.readyState === WebSocket.OPEN) {
              try {
                socket.send(JSON.stringify({ type: 'ping', at: Date.now() }));
              } catch {
                /* ignore */
              }
            }
          }, 15_000);
        };

        socket.onmessage = (ev) => {
          if (cancelled) return;
          let frame: {
            type?: string;
            data?: string;
            code?: number;
            at?: number;
            message?: string;
            session?: { pid?: number; tty?: string; isolation?: string; status?: 'running' | 'exited' };
          };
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
            exited = true;
            setConnState('exited');
            setConnDetail(`Shell exited (code ${frame.code ?? 0})`);
            onSessionUpdate?.({ status: 'exited' });
          } else if (frame.type === 'ping') {
            socket?.send(JSON.stringify({ type: 'pong', at: frame.at }));
          } else if (frame.type === 'pong' && typeof frame.at === 'number') {
            const delta = Math.max(0, Date.now() - frame.at);
            setRttMs(delta);
          } else if (frame.type === 'error' && frame.message) {
            setConnDetail(frame.message);
          }
        };

        socket.onclose = () => {
          if (cancelled) return;
          wsRef.current = null;
          if (pingTimer) {
            clearInterval(pingTimer);
            pingTimer = null;
          }
          if (!exited) {
            scheduleReconnect('Connection closed (session preserved)');
          }
        };

        socket.onerror = () => {
          if (cancelled) return;
          setConnDetail('Connection interrupted');
        };
      } catch (err) {
        if (cancelled) return;
        if (
          err instanceof EnvironmentsError &&
          err.code === 'not_found' &&
          onSessionRecovered
        ) {
          try {
            setConnDetail('Session expired on server. Starting fresh shell...');
            const fresh = await linux.createSession({ name: 'Linux', envId });
            if (!cancelled) {
              onSessionRecovered(sessionId, fresh);
              return;
            }
          } catch {
            /* fall through to standard reconnect message */
          }
        }
        const msg = err instanceof Error ? err.message : 'Unable to attach shell session';
        scheduleReconnect(msg);
      }
    };

    void connect();

    return () => {
      cancelled = true;
      if (retryTimer) clearTimeout(retryTimer);
      if (pingTimer) clearInterval(pingTimer);
      if (socket && socket.readyState <= WebSocket.OPEN) {
        socket.close(1000, 'Detached terminal view');
      }
      wsRef.current = null;
    };
  }, [envId, linux, onSessionUpdate, reconnectSeq, sendResize, sessionId]);

  const badgeTone =
    connState === 'connected' ? 'ok' : connState === 'exited' || connState === 'reconnecting' ? 'warn' : 'neutral';

  return (
    <div
      className="tb-linux-term-wrap"
      style={{ display: active ? 'flex' : 'none' }}
      aria-label={`Linux terminal ${sessionId}`}
    >
      <div className="tb-linux-term-bar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 6, minWidth: 0 }}>
          <Badge tone={badgeTone}>{connState}</Badge>
          <span
            style={{
              fontSize: 11,
              color: 'var(--tb-text-secondary)',
              overflow: 'hidden',
              textOverflow: 'ellipsis',
              whiteSpace: 'nowrap',
            }}
            title={connDetail}
          >
            {connDetail}
          </span>
          {connState === 'connected' && rttMs !== null && (
            <span
              style={{ fontSize: 10.5, color: 'var(--tb-text-muted)', fontVariantNumeric: 'tabular-nums' }}
              title="Measured WebSocket round-trip latency"
            >
              {rttMs} ms
            </span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
          {searchOpen && (
            <div style={{ display: 'flex', alignItems: 'center', gap: 4 }}>
              <Input
                value={searchQuery}
                onChange={(e) => {
                  const q = e.target.value;
                  setSearchQuery(q);
                  if (q) searchRef.current?.findNext(q);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') {
                    if (e.shiftKey) searchRef.current?.findPrevious(searchQuery);
                    else searchRef.current?.findNext(searchQuery);
                  } else if (e.key === 'Escape') {
                    setSearchOpen(false);
                    termRef.current?.focus();
                  }
                }}
                aria-label="Find in terminal"
                style={{ width: 130, height: 24, fontSize: 11 }}
              />
            </div>
          )}
          <Button
            size="sm"
            variant="ghost"
            title="Find in terminal"
            aria-label="Find in terminal"
            onClick={() => setSearchOpen((o) => !o)}
          >
            <Icon name="search" size={13} />
          </Button>
          {connState === 'connected' ? (
            <Button
              size="sm"
              variant="ghost"
              title="Send interrupt (Ctrl+C)"
              onClick={() => wsRef.current?.send(JSON.stringify({ type: 'signal', sig: 'SIGINT' }))}
            >
              Ctrl+C
            </Button>
          ) : (
            <Button size="sm" onClick={() => setReconnectSeq((n) => n + 1)}>
              Reconnect
            </Button>
          )}
          <Button
            size="sm"
            variant="danger"
            title="Close terminal session"
            aria-label="Close terminal session"
            onClick={() => onTerminate(sessionId)}
          >
            <Icon name="close" size={13} />
          </Button>
        </div>
      </div>
      <div ref={hostRef} className="tb-xterm-host" />
    </div>
  );
}
