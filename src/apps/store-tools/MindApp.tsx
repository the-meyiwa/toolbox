import type { AppMenuSection, ToolboxSDK } from '@sdk/types';
import { StoreToolSurface } from './StoreToolSurface';

const loadModule = () => import('../../../legacy-toolbox/js/tools/mind.js');
const loadStyle = () => import('../../../legacy-toolbox/css/mind.css');

const MENUS: AppMenuSection[] = [
  {
    id: 'mind',
    label: 'Mind',
    items: [
      { id: 'mind:space', label: 'Space View' },
      { id: 'mind:map', label: 'Map View' },
      { id: 'mind:sense', label: 'Sense View' },
    ],
  },
];

function handleMenu(actionId: string, root: HTMLElement): void {
  const mode = actionId.replace('mind:', '');
  (root.querySelector(`[data-mode="${mode}"]`) as HTMLElement | null)?.click();
}

export default function MindApp({ sdk }: { sdk: ToolboxSDK }) {
  return (
    <StoreToolSurface
      sdk={sdk}
      toolId="mind"
      loadModule={loadModule}
      loadStyle={loadStyle}
      menus={MENUS}
      onMenuAction={handleMenu}
    />
  );
}
