import type { ToolboxKernel } from '@kernel/kernel';
import type { AppRuntime } from '@runtime/lifecycle';
import { DesktopShell } from './DesktopShell';
import { FirstTimeSetup } from './FirstTimeSetup';
import { StandardShell } from './StandardShell';
import { useStore } from './useStore';

export interface ToolboxAppProps {
  kernel: ToolboxKernel;
  runtime: AppRuntime;
}

export function ToolboxApp({ kernel, runtime }: ToolboxAppProps) {
  const settings = useStore(kernel.settings.store);

  if (!settings.setupCompleted) {
    return <FirstTimeSetup kernel={kernel} />;
  }

  if (settings.environmentMode === 'standard') {
    return <StandardShell kernel={kernel} runtime={runtime} />;
  }

  return <DesktopShell kernel={kernel} runtime={runtime} />;
}
