import type { AppMenuSection, ToolboxSDK } from '@sdk/types';
import { StoreToolSurface } from './StoreToolSurface';

const loadModule = () => import('../../../legacy-toolbox/js/tools/video-editor.js');
const loadStyle = () => import('../../../legacy-toolbox/css/video-editor.css');

const MENUS: AppMenuSection[] = [
  {
    id: 'timeline',
    label: 'Timeline',
    items: [
      { id: 've:play', label: 'Play / Pause', shortcut: 'Space' },
      { id: 've:export', label: 'Export Video' },
    ],
  },
];

function handleMenu(actionId: string, root: HTMLElement): void {
  if (actionId === 've:play') {
    (root.querySelector('[data-act="play"], [data-action="play"]') as HTMLElement | null)?.click();
  } else if (actionId === 've:export') {
    (root.querySelector('[data-act="export"], [data-action="export"]') as HTMLElement | null)?.click();
  }
}

export default function VideoEditorApp({ sdk }: { sdk: ToolboxSDK }) {
  return (
    <StoreToolSurface
      sdk={sdk}
      toolId="video-editor"
      loadModule={loadModule}
      loadStyle={loadStyle}
      menus={MENUS}
      onMenuAction={handleMenu}
    />
  );
}
