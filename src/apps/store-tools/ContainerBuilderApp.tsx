import type { AppMenuSection, ToolboxSDK } from '@sdk/types';
import { StoreToolSurface } from './StoreToolSurface';

const loadModule = () => import('../../../legacy-toolbox/js/tools/container-planner.js');
const loadStyle = () => import('../../../legacy-toolbox/css/container-builder.css');

const MENUS: AppMenuSection[] = [
  {
    id: 'site',
    label: 'Site',
    items: [
      { id: 'cb:design', label: '3D Design' },
      { id: 'cb:spec', label: 'Specification' },
      { id: 'cb:quote', label: 'Quotation' },
      { id: 'cb:rates', label: 'Rates' },
    ],
  },
];

function handleMenu(actionId: string, root: HTMLElement): void {
  const tab = actionId.replace('cb:', '');
  (root.querySelector(`[data-tab="${tab}"]`) as HTMLElement | null)?.click();
}

export default function ContainerBuilderApp({ sdk }: { sdk: ToolboxSDK }) {
  return (
    <StoreToolSurface
      sdk={sdk}
      toolId="container-planner"
      loadModule={loadModule}
      loadStyle={loadStyle}
      menus={MENUS}
      onMenuAction={handleMenu}
    />
  );
}
