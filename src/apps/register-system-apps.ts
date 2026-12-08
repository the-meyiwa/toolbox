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
  registerNativeApp('com.toolbox.monitor', () => import('./system-monitor/SystemMonitorApp'));
  registerNativeApp('com.toolbox.assistant', () => import('./assistant/AssistantApp'));
  registerNativeApp('com.toolbox.settings', () => import('./settings/SettingsApp'));
}
