import type { AppMenuSection, ToolboxSDK } from '@sdk/types';
import { StoreToolSurface } from './StoreToolSurface';

const loadModule = () => import('../../../legacy-toolbox/js/tools/tech-device-comparisons.js');

const MENUS: AppMenuSection[] = [
  {
    id: 'compare',
    label: 'Compare',
    items: [{ id: 'dc:search', label: 'Find Device', shortcut: 'Ctrl+F' }],
  },
];

function handleMenu(actionId: string, root: HTMLElement): void {
  if (actionId === 'dc:search') {
    (root.querySelector('input[type="search"], input[type="text"]') as HTMLElement | null)?.focus();
  }
}

export default function DeviceComparisonsApp({ sdk }: { sdk: ToolboxSDK }) {
  return (
    <StoreToolSurface
      sdk={sdk}
      toolId="tech-device-comparisons"
      loadModule={loadModule}
      menus={MENUS}
      onMenuAction={handleMenu}
    />
  );
}
