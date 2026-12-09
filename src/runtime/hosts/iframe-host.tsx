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
  onPortReady,
}: SandboxFrameProps) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const portRef = useRef<MessagePort | null>(null);
  const initialThemeRef = useRef(theme);
  const bridgeRef = useRef(bridge);
  bridgeRef.current = bridge;

  const onIntentResponseRef = useRef(onIntentResponse);
  onIntentResponseRef.current = onIntentResponse;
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
        onIntentResponseRef.current?.(msg as unknown as RpcAppIntentResponse);
        return;
      }

      if (msg.kind === 'tb:rpc-req') {
        const req = msg as unknown as RpcRequest;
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
    new Map<number, { resolve: (v: unknown) => void; reject: (e: Error) => void }>(),
  );

  useEffect(() => {
    const handles = instance.manifest.intents?.handles || [];
    if (!handles.length || !instance.manifest.permissions.includes('intents:receive')) return;

    const unsubs = handles.map((h) =>
      runtime.interop.registerIntentHandler(
        instance.instanceId,
        instance.appId,
        h.action,
        async (payload) => {
          const port = portRef.current;
          if (!port) throw new Error('Application sandbox channel is not ready.');
          const id = pendingIntentCounter.current++;
          return new Promise((resolve, reject) => {
            pendingIntents.current.set(id, { resolve, reject });
            port.postMessage({
              kind: 'tb:host-intent',
              id,
              action: h.action,
              payload,
            });
          });
        },
      ),
    );
    return () => {
      for (const unsub of unsubs) unsub();
    };
  }, [instance, runtime]);

  useEffect(() => {
    return () => {
      for (const [, waiter] of pendingIntents.current) {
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

  const legacySlug = getVerifiedLegacySlug(instance.manifest);
  if (legacySlug) {
    return (
      <LegacyMainToolFrame
        manifest={instance.manifest}
        slug={legacySlug}
        bridge={instance.bridge}
        theme={theme}
      />
    );
  }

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
      onIntentResponse={(res) => {
        const wait = pendingIntents.current.get(res.id);
        if (wait) {
          pendingIntents.current.delete(res.id);
          if (res.ok) wait.resolve(res.result);
          else wait.reject(new Error(res.error || 'Intent failed'));
        }
      }}
    />
  );
}

const VERIFIED_LEGACY_SLUGS = new Set([
  'study',
  'container-planner',
  'notes',
  'mail',
  'mind',
  'tech-device-comparisons',
  'video-editor',
]);

function getVerifiedLegacySlug(manifest: AppManifest): string | null {
  if (
    manifest.developer.id !== 'madselkie' ||
    !manifest.developer.verified ||
    !manifest.runtime.entry.startsWith('legacy:')
  ) {
    return null;
  }
  const slug = manifest.runtime.entry.slice('legacy:'.length);
  return VERIFIED_LEGACY_SLUGS.has(slug) ? slug : null;
}

function LegacyMainToolFrame({
  manifest,
  slug,
  bridge,
  theme,
}: {
  manifest: AppManifest;
  slug: string;
  bridge: HostBridge;
  theme: 'light' | 'dark';
}) {
  const iframeRef = useRef<HTMLIFrameElement>(null);
  const initialThemeRef = useRef(theme);
  const src = useMemo(
    () => `/legacy-tool.html?tool=${encodeURIComponent(slug)}&theme=${initialThemeRef.current}`,
    [slug],
  );

  useEffect(() => {
    try {
      iframeRef.current?.contentWindow?.postMessage(
        { kind: 'tb:legacy-theme', theme },
        window.location.origin,
      );
    } catch {
      // ignore cross-frame messaging errors while loading
    }
  }, [theme]);

  return (
    <iframe
      ref={iframeRef}
      title={manifest.name}
      src={src}
      onLoad={() => {
        void bridge.dispatchRpc('lifecycle.ready');
        try {
          iframeRef.current?.contentWindow?.postMessage(
            { kind: 'tb:legacy-theme', theme },
            window.location.origin,
          );
        } catch {
          // ignore
        }
      }}
      style={{
        width: '100%',
        height: '100%',
        border: 0,
        display: 'block',
        background: 'var(--tb-surface)',
      }}
    />
  );
}
