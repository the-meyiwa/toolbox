import type { AppMenuSection, ToolboxSDK } from '@sdk/types';
import { StoreToolSurface } from './StoreToolSurface';

const loadModule = () => import('../../../legacy-toolbox/js/tools/notes.js');
const loadStyle = () => import('../../../legacy-toolbox/css/notes.css');

const MENUS: AppMenuSection[] = [
  {
    id: 'notes',
    label: 'Notes',
    items: [
      { id: 'notes:new', label: 'New Note', shortcut: 'Ctrl+N' },
      { id: 'notes:search', label: 'Search Notes', shortcut: 'Ctrl+F' },
    ],
  },
];

function handleMenu(actionId: string, root: HTMLElement): void {
  if (actionId === 'notes:new') {
    (root.querySelector('[data-act="new"], .nt-new') as HTMLElement | null)?.click();
  } else if (actionId === 'notes:search') {
    (root.querySelector('input[type="search"], .nt-search input') as HTMLElement | null)?.focus();
  }
}

export default function NotesApp({ sdk }: { sdk: ToolboxSDK }) {
  return (
    <StoreToolSurface
      sdk={sdk}
      toolId="notes"
      loadModule={loadModule}
      loadStyle={loadStyle}
      menus={MENUS}
      onMenuAction={handleMenu}
    />
  );
}
