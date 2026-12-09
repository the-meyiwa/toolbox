import './apps.css';
import { registerNativeApp } from '@runtime/system-manifests';

let registered = false;

export function registerSystemApps(): void {
  if (registered) {
    // Allow tests that override a single app loader to reset back cleanly when called explicitly.
  }
  registered = true;

  registerNativeApp('com.toolbox.files', () => import('./file-manager/FileManagerApp'));
  registerNativeApp('com.toolbox.terminal', () => import('./terminal/TerminalApp'));
  registerNativeApp('com.toolbox.code', () => import('./code-editor/CodeEditorApp'));
  registerNativeApp('com.toolbox.text', () => import('./text-editor/TextEditorApp'));
  registerNativeApp('com.toolbox.calculator', () => import('./calculator/CalculatorApp'));
  registerNativeApp('com.toolbox.apps', () => import('./app-manager/AppManagerApp'));
  registerNativeApp('com.toolbox.studio', () => import('./developer-studio/DeveloperStudioApp'));
  registerNativeApp('com.toolbox.environments', () => import('./environments/EnvironmentsApp'));
  registerNativeApp('com.toolbox.monitor', () => import('./system-monitor/SystemMonitorApp'));
  registerNativeApp('com.toolbox.assistant', () => import('./assistant/AssistantApp'));
  registerNativeApp('com.toolbox.settings', () => import('./settings/SettingsApp'));

  // Native Rebirth surfaces for verified Store tools by madselkie (installable from Store, not pre-installed)
  registerNativeApp('dev.madselkie.study', () => import('./store-tools/StudyApp'));
  registerNativeApp('dev.madselkie.container-builder', () => import('./store-tools/ContainerBuilderApp'));
  registerNativeApp('dev.madselkie.notes', () => import('./store-tools/NotesApp'));
  registerNativeApp('dev.madselkie.mail', () => import('./store-tools/MailApp'));
  registerNativeApp('dev.madselkie.mind', () => import('./store-tools/MindApp'));
  registerNativeApp('dev.madselkie.device-comparisons', () => import('./store-tools/DeviceComparisonsApp'));
  registerNativeApp('dev.madselkie.video-editor', () => import('./store-tools/VideoEditorApp'));
}
