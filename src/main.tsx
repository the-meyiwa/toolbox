import '@fontsource-variable/geist';
import '@fontsource-variable/manrope';
import '@fontsource-variable/jetbrains-mono';
import '@design/index';
import './design-system/language.css';
import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { registerSystemApps } from '@apps/register-system-apps';
import { createKernel } from '@kernel/kernel';
import { createRuntime } from '@runtime/index';
import { installLegacyRuntimeBridges } from '@runtime/legacy-bridge/index';
import { ToolboxApp } from '@shell/ToolboxApp';

registerSystemApps();

const kernel = createKernel();
const runtime = createRuntime(kernel);

async function bootstrap() {
  const bootStart = performance.now();
  await kernel.boot();
  const tLegacy = performance.now();
  installLegacyRuntimeBridges(kernel);
  kernel.perf.recordBootPhase('legacy-bridges', performance.now() - tLegacy);
  const tRuntime = performance.now();
  await runtime.boot({ restoreSession: true });
  kernel.perf.recordBootPhase('runtime', performance.now() - tRuntime);
  const rootEl = document.getElementById('root');
  if (!rootEl) {
    throw new Error('Root mount element #root not found.');
  }
  const tMount = performance.now();
  createRoot(rootEl).render(
    <StrictMode>
      <ToolboxApp kernel={kernel} runtime={runtime} />
    </StrictMode>,
  );
  kernel.perf.recordBootPhase('react-mount', performance.now() - tMount);
  kernel.perf.recordBootPhase('total', performance.now() - bootStart);
  if (typeof window !== 'undefined') {
    (window as unknown as { __TOOLBOX_PERF__?: unknown }).__TOOLBOX_PERF__ = kernel.perf;
  }
}

void bootstrap().catch((err) => {
  console.error('[Toolbox] Boot failed:', err);
  const rootEl = document.getElementById('root');
  if (!rootEl) return;
  rootEl.innerHTML =
    '<div role="alert" style="display:flex;flex-direction:column;align-items:center;justify-content:center;min-height:100vh;gap:12px;padding:24px;text-align:center;font-family:system-ui,sans-serif">' +
    '<h1 style="margin:0;font-size:20px">Toolbox could not start</h1>' +
    '<p style="margin:0;opacity:.7;max-width:420px">Storage may be unavailable in this browser. Reload to try again.</p>' +
    '<button type="button" onclick="location.reload()" style="padding:8px 16px;border-radius:999px;border:1px solid currentColor;background:transparent;cursor:pointer">Reload Toolbox</button>' +
    '</div>';
});
