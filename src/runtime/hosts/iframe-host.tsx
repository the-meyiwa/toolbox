import { useEffect, useMemo, useRef } from 'react';
import { useStore } from '@shell/useStore';
import type { HostBridge } from '../bridge/host-bridge';
import type { RpcAppIntentResponse, RpcRequest, RpcResponse } from '../bridge/protocol';
import {
  buildSandboxSrcdoc,
  getSandboxThemeCss,
} from '../bridge/sandbox-bootstrap';
import type { AppInstance, AppRuntime } from '../lifecycle';
import type { AppManifest, AppSourceBundle } from '../manifest';

export interface SandboxFrameProps {
  manifest: AppManifest;
  source: AppSourceBundle;
  bridge: HostBridge;
  instanceId: string;
  theme: 'light' | 'dark';
  launchArgs?: Record<string, unknown>;
  reloadKey?: number;
  subscribeLifecycle?: (listener: (event: 'suspend' | 'resume' | 'before-close') => void) => () => void;
  onIntentResponse?: (res: RpcAppIntentResponse) => void;
  onBeforeCloseAck?: () => void;
  onPortReady?: (port: MessagePort | null) => void;
}

export function SandboxFrame({
  manifest,
  source,
  bridge,
  instanceId,
  theme,
  launchArgs,
  reloadKey = 0,
  subscribeLifecycle,
  onIntentResponse,
  onBeforeCloseAck,
  onPortReady,
}: SandboxFrameProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const portRef = useRef<MessagePort | null>(null);
  const initialThemeRef = useRef(theme);
  const bridgeRef = useRef(bridge);
  bridgeRef.current = bridge;

  const onIntentResponseRef = useRef(onIntentResponse);
  onIntentResponseRef.current = onIntentResponse;
  const onBeforeCloseAckRef = useRef(onBeforeCloseAck);
  onBeforeCloseAckRef.current = onBeforeCloseAck;
  const onPortReadyRef = useRef(onPortReady);
  onPortReadyRef.current = onPortReady;

  const nonce = useMemo(
    () =>
      `tb-${instanceId}-${reloadKey}-${Math.random().toString(36).slice(2)}-${Date.now().toString(36)}`,
    [instanceId, reloadKey],
  );

  const srcdoc = useMemo(() => {
    initialThemeRef.current = theme;
    return buildSandboxSrcdoc(
      manifest,
      source,
      theme,
      nonce,
      instanceId,
      launchArgs,
    );
    // Rebuilding srcdoc only when identity/bundle/reloadKey change keeps live theme changes CSS-injected without reload.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [manifest, source, instanceId, launchArgs, nonce]);

  useEffect(() => {
    const port = portRef.current;
    if (!port) return;
    port.postMessage({
      kind: 'tb:host-event',
      event: 'theme',
      payload: { theme, css: getSandboxThemeCss(theme) },
    });
  }, [theme]);

  useEffect(() => {
    if (!subscribeLifecycle) return;
    return subscribeLifecycle((event) => {
      portRef.current?.postMessage({ kind: 'tb:host-event', event });
    });
  }, [subscribeLifecycle]);

  const attachChannel = () => {
    const iframe = iframeRef.current;
    if (!iframe?.contentWindow) return;

    portRef.current?.close();
    const channel = new MessageChannel();
    portRef.current = channel.port1;
    onPortReadyRef.current?.(channel.port1);

    channel.port1.onmessage = async (ev: MessageEvent<unknown>) => {
      const msg = ev.data as Record<string, unknown> | null;
      if (!msg || typeof msg !== 'object') return;
      const activeBridge = bridgeRef.current;

      if (msg.kind === 'tb:app-log') {
        const level =
          msg.level === 'warn' || msg.level === 'error' ? msg.level : 'info';
        activeBridge.addLog(level, String(msg.message ?? ''));
        return;
      }

      if (msg.kind === 'tb:ready') {
        void activeBridge.dispatchRpc('lifecycle.ready');
        return;
      }

      if (msg.kind === 'tb:app-intent-res') {
        if (typeof msg.id !== 'number' || !Number.isFinite(msg.id) || typeof msg.ok !== 'boolean') {
          return;
        }
        onIntentResponseRef.current?.({
          kind: 'tb:app-intent-res',
          id: msg.id,
          ok: msg.ok,
          result: msg.result,
          error: typeof msg.error === 'string' ? msg.error.slice(0, 240) : undefined,
        });
        return;
      }

      if (msg.kind === 'tb:before-close-ack') {
        onBeforeCloseAckRef.current?.();
        return;
      }

      if (msg.kind === 'tb:rpc-req') {
        if (typeof msg.id !== 'number' || !Number.isFinite(msg.id)) {
          return;
        }
        if (typeof msg.method !== 'string' || !msg.method.trim() || msg.method.length > 80) {
          const invalidReply: RpcResponse = {
            kind: 'tb:rpc-res',
            id: msg.id,
            ok: false,
            error: {
              code: 'INVALID_PARAMS',
              message: 'Malformed RPC frame: method must be a non-empty string (<= 80 chars).',
            },
          };
          try {
            channel.port1.postMessage(invalidReply);
          } catch {
            /* channel already closed */
          }
          return;
        }
        const req: RpcRequest = {
          kind: 'tb:rpc-req',
          id: msg.id,
          method: msg.method,
          params: msg.params,
        };
        let reply: RpcResponse;
        try {
          const result = await activeBridge.dispatchRpc(req.method, req.params);
          reply = { kind: 'tb:rpc-res', id: req.id, ok: true, result };
        } catch (err) {
          reply = {
            kind: 'tb:rpc-res',
            id: req.id,
            ok: false,
            error: activeBridge.formatRpcError(err),
          };
        }
        try {
          channel.port1.postMessage(reply);
        } catch {
          /* channel already closed */
        }
      }
    };

    channel.port1.start();
    // Safe targetOrigin '*' required solely because sandboxed iframe without allow-same-origin has null origin;
    // receiver validates secret one-time instanceNonce and immediately detaches handshake listener.
    iframe.contentWindow.postMessage(
      { type: 'toolbox:handshake', nonce },
      '*',
      [channel.port2],
    );
  };

  useEffect(() => {
    return () => {
      portRef.current?.close();
      portRef.current = null;
      onPortReadyRef.current?.(null);
    };
  }, [nonce]);

  return (
    <iframe
      ref={iframeRef}
      key={nonce}
      title={manifest.name}
      sandbox="allow-scripts"
      referrerPolicy="no-referrer"
      srcDoc={srcdoc}
      onLoad={attachChannel}
      style={{
        display: 'block',
        width: '100%',
        height: '100%',
        border: 'none',
        background: 'var(--tb-surface)',
      }}
    />
  );
}

export function IframeHost({ runtime, instance }: { runtime: AppRuntime; instance: AppInstance }) {
  const portRef = useRef<MessagePort | null>(null);
  const theme = useStore(runtime.kernel.settings.resolvedThemeStore);
  const pendingIntentCounter = useRef(1);
  const pendingIntents = useRef(
    new Map<
      number,
      {
        resolve: (v: unknown) => void;
        reject: (e: Error) => void;
        timer: ReturnType<typeof setTimeout>;
      }
    >(),
  );

  const forwardIntentToSandbox = useMemo(
    () => (action: string, payload: unknown) => {
      const port = portRef.current;
      if (!port) return Promise.reject(new Error('Application sandbox channel is not ready.'));
      const id = pendingIntentCounter.current++;
      return new Promise((resolve, reject) => {
        const timer = globalThis.setTimeout(() => {
          if (pendingIntents.current.delete(id)) {
            reject(new Error(`Intent "${action}" timed out after 30s.`));
          }
        }, 30_000);
        pendingIntents.current.set(id, { resolve, reject, timer });
        port.postMessage({
          kind: 'tb:host-intent',
          id,
          action,
          payload,
        });
      });
    },
    [],
  );

  useEffect(() => {
    instance.bridge.setDynamicIntentForwarder(forwardIntentToSandbox);
    return () => {
      instance.bridge.setDynamicIntentForwarder(null);
    };
  }, [forwardIntentToSandbox, instance.bridge]);

  useEffect(() => {
    const handles = instance.manifest.intents?.handles || [];
    if (!handles.length || !instance.manifest.permissions.includes('intents:receive')) return;

    const unsubs = handles.map((h) =>
      runtime.interop.registerIntentHandler(
        instance.instanceId,
        instance.appId,
        h.action,
        (payload) => forwardIntentToSandbox(h.action, payload),
      ),
    );
    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [forwardIntentToSandbox, instance, runtime]);

  useEffect(() => {
    return () => {
      for (const [, waiter] of pendingIntents.current) {
        globalThis.clearTimeout(waiter.timer);
        waiter.reject(new Error('Sandbox terminated'));
      }
      pendingIntents.current.clear();
    };
  }, []);

  useEffect(() => {
    return runtime.kernel.menus.onAction(instance.instanceId, (actionId) => {
      portRef.current?.postMessage({
        kind: 'tb:host-event',
        event: 'menu-action',
        payload: { actionId },
      });
    });
  }, [instance.instanceId, runtime]);

  const subscribeLifecycle = useMemo(
    () => (listener: (event: 'suspend' | 'resume' | 'before-close') => void) =>
      runtime.onHostLifecycleEvent(instance.instanceId, listener),
    [instance.instanceId, runtime],
  );

  return (
    <SandboxFrame
      manifest={instance.manifest}
      source={instance.source || { html: '', css: '', js: '' }}
      bridge={instance.bridge}
      instanceId={instance.instanceId}
      theme={theme}
      launchArgs={instance.launchArgs}
      subscribeLifecycle={subscribeLifecycle}
      onPortReady={(port) => {
        portRef.current = port;
      }}
      onBeforeCloseAck={() => {
        runtime.acknowledgeBeforeClose(instance.instanceId);
      }}
      onIntentResponse={(res) => {
        const wait = pendingIntents.current.get(res.id);
        if (wait) {
          globalThis.clearTimeout(wait.timer);
          pendingIntents.current.delete(res.id);
          if (res.ok) wait.resolve(res.result);
          else wait.reject(new Error(res.error || 'Intent failed'));
        }
      }}
    />
  );
}
