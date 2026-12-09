import type { AppMenuSection, ToolboxSDK } from '@sdk/types';
import { StoreToolSurface } from './StoreToolSurface';

const loadModule = () => import('../../../legacy-toolbox/js/tools/mail.js');
const loadStyle = () => import('../../../legacy-toolbox/css/mail.css');

const MENUS: AppMenuSection[] = [
  {
    id: 'mailbox',
    label: 'Mailbox',
    items: [
      { id: 'mail:compose', label: 'New Message', shortcut: 'Ctrl+N' },
      { id: 'mail:sync', label: 'Refresh Mailbox' },
    ],
  },
];

function handleMenu(actionId: string, root: HTMLElement): void {
  if (actionId === 'mail:compose') {
    (root.querySelector('[data-act="compose"], .ml-compose-btn') as HTMLElement | null)?.click();
  } else if (actionId === 'mail:sync') {
    (root.querySelector('[data-act="sync"], [data-act="refresh"]') as HTMLElement | null)?.click();
  }
}

export default function MailApp({ sdk }: { sdk: ToolboxSDK }) {
  return (
    <StoreToolSurface
      sdk={sdk}
      toolId="mail"
      loadModule={loadModule}
      loadStyle={loadStyle}
      menus={MENUS}
      onMenuAction={handleMenu}
    />
  );
}
