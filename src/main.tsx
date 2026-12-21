import '@fontsource-variable/geist';
import '@fontsource-variable/manrope';
import '@fontsource-variable/jetbrains-mono';
import '@design/index';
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
  await kernel.boot();
  installLegacyRuntimeBridges(kernel);
  await runtime.boot({ restoreSession: true });
  const rootEl = document.getElementById('root');
  if (!rootEl) {
    throw new Error('Root mount element #root not found.');
  }
  createRoot(rootEl).render(
    <StrictMode>
      <ToolboxApp kernel={kernel} runtime={runtime} />
    </StrictMode>,
  );
}

void bootstrap();
