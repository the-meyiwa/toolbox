import type { AppMenuSection, ToolboxSDK } from '@sdk/types';
import { StoreToolSurface } from './StoreToolSurface';

const loadStudyModule = () => import('../../../legacy-toolbox/js/tools/study.js');
const loadStudyStyle = () => import('../../../legacy-toolbox/css/study.css');

const STUDY_MENUS: AppMenuSection[] = [
  {
    id: 'study',
    label: 'Study',
    items: [
      { id: 'study:new-lesson', label: 'New Learning Session', shortcut: 'Ctrl+N' },
      { id: 'study:new-session', label: 'New Practice Session' },
      { id: 'sep-1', label: '', separator: true },
      { id: 'study:lessons', label: 'Lessons' },
      { id: 'study:progress', label: 'Progress' },
      { id: 'study:curriculum', label: 'Software Engineering Curriculum' },
    ],
  },
];

function handleStudyMenu(actionId: string, root: HTMLElement): void {
  const actMap: Record<string, string> = {
    'study:new-lesson': '[data-act="new-lesson"]',
    'study:new-session': '[data-act="new"]',
    'study:lessons': '[data-act="objectives"]',
    'study:progress': '[data-act="progress"]',
    'study:curriculum': '[data-act="curriculum"]',
  };
  const sel = actMap[actionId];
  if (sel) {
    (root.querySelector(sel) as HTMLElement | null)?.click();
  }
}

export default function StudyApp({ sdk }: { sdk: ToolboxSDK }) {
  return (
    <StoreToolSurface
      sdk={sdk}
      toolId="study"
      loadModule={loadStudyModule}
      loadStyle={loadStudyStyle}
      menus={STUDY_MENUS}
      onMenuAction={handleStudyMenu}
    />
  );
}
