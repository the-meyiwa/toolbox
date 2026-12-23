import type { ToolboxKernel } from '@kernel/kernel';
import type {
  AssistantOpenTo,
  AssistantPersona,
  AssistantVoiceId,
  EditorFontSize,
  EnvironmentSettings,
  NotificationSoundName,
  UnitSystem,
} from '@kernel/settings/settings-service';
import {
  getSettings as getLegacySettings,
  onSettingsChange as onLegacySettingsChange,
  updateSettings as updateLegacySettings,
} from '../../../legacy-toolbox/js/lib/settings.js';

/**
 * Bidirectionally syncs Rebirth's `kernel.settings` (`toolbox.v2.settings`) with
 * `legacy-toolbox/js/lib/settings.js` (`toolbox_settings`) and `toolbox_theme`,
 * so every legacy tool receives live settings changes (units, editor wrap/font size,
 * auto-save, keepToolWork, assistant persona/voice/autoSpeak/learns, notifications,
 * displayName, profilePicture, theme) without duplicating state.
 */
const REBIRTH_TO_LEGACY_PERSONA: Record<AssistantPersona, string> = {
  balanced: 'zero-shot-executor',
  executor: 'zero-shot-executor',
  debugger: 'socratic-debugger',
  deescalator: 'empathetic-de-escalator',
  advocate: 'cynical-advocate',
  guardrail: 'guardrail-bureaucrat',
};

const LEGACY_TO_REBIRTH_PERSONA: Record<string, AssistantPersona> = {
  'zero-shot-executor': 'executor',
  'socratic-debugger': 'debugger',
  'empathetic-de-escalator': 'deescalator',
  'cynical-advocate': 'advocate',
  'guardrail-bureaucrat': 'guardrail',
};

export function installSettingsBridge(kernel: ToolboxKernel): () => void {
  let syncing = false;

  const pushRebirthToLegacy = (s: EnvironmentSettings, resolvedTheme: 'light' | 'dark') => {
    if (syncing) return;
    syncing = true;
    try {
      const legacyTheme = resolvedTheme === 'dark' ? 'dark' : 'default';
      if (typeof document !== 'undefined') {
        const metaTheme = document.querySelector('meta[name="theme-color"]');
        if (metaTheme) {
          metaTheme.setAttribute('content', resolvedTheme === 'dark' ? '#0a0a0c' : '#e9e9e7');
        }
        const metaApple = document.querySelector('meta[name="apple-mobile-web-app-status-bar-style"]');
        if (metaApple) {
          metaApple.setAttribute('content', resolvedTheme === 'dark' ? 'black-translucent' : 'default');
        }
      }
      if (typeof localStorage !== 'undefined') {
        try {
          localStorage.setItem('toolbox_theme', legacyTheme);
        } catch {
          /* ignore */
        }
      }
      updateLegacySettings({
        theme: legacyTheme,
        unitSystem: s.unitSystem,
        autoSave: s.autoSave,
        editorWrap: s.editorWrap,
        editorFontSize: s.editorFontSize,
        keepToolWork: s.keepToolWork,
        usageLearning: s.usageLearning,
        learnTextSuggestions: s.learnTextSuggestions,
        hapticAudio: s.hapticAudio,
        swipeGestures: s.swipeGestures,
        notificationsEnabled: s.notificationsEnabled,
        notificationSound: s.notificationSound,
        notificationSoundName: s.notificationSoundName,
        assistantPersona: REBIRTH_TO_LEGACY_PERSONA[s.assistantPersona] || 'zero-shot-executor',
        assistantVoice: s.assistantVoice,
        assistantAutoSpeak: s.assistantAutoSpeak,
        assistantSpeechRate: s.assistantSpeechRate,
        assistantAnim: s.assistantAnim,
        assistantLearns: s.assistantLearns,
        assistantPopup: s.assistantPopup,
        assistantOpenTo: s.assistantOpenTo,
        displayName: s.displayName,
        profilePicture: s.profileAvatar,
      });
    } catch {
      /* ignore in non-browser tests */
    } finally {
      syncing = false;
    }
  };

  const pullLegacyToRebirth = (legacy: Record<string, unknown>) => {
    if (syncing) return;
    syncing = true;
    try {
      const cur = kernel.settings.store.getState();
      if (
        (legacy.unitSystem === 'metric' || legacy.unitSystem === 'imperial') &&
        legacy.unitSystem !== cur.unitSystem
      ) {
        kernel.settings.setUnitSystem(legacy.unitSystem as UnitSystem);
      }
      if (typeof legacy.autoSave === 'boolean' && legacy.autoSave !== cur.autoSave) {
        kernel.settings.setAutoSave(legacy.autoSave);
      }
      if (typeof legacy.editorWrap === 'boolean' && legacy.editorWrap !== cur.editorWrap) {
        kernel.settings.setEditorWrap(legacy.editorWrap);
      }
      if (
        typeof legacy.editorFontSize === 'number' &&
        [12, 13, 14, 16].includes(legacy.editorFontSize) &&
        legacy.editorFontSize !== cur.editorFontSize
      ) {
        kernel.settings.setEditorFontSize(legacy.editorFontSize as EditorFontSize);
      }
      if (typeof legacy.keepToolWork === 'boolean' && legacy.keepToolWork !== cur.keepToolWork) {
        kernel.settings.setKeepToolWork(legacy.keepToolWork);
      }
      if (typeof legacy.usageLearning === 'boolean' && legacy.usageLearning !== cur.usageLearning) {
        kernel.settings.setUsageLearning(legacy.usageLearning);
      }
      if (
        typeof legacy.learnTextSuggestions === 'boolean' &&
        legacy.learnTextSuggestions !== cur.learnTextSuggestions
      ) {
        kernel.settings.setLearnTextSuggestions(legacy.learnTextSuggestions);
      }
      if (typeof legacy.hapticAudio === 'boolean' && legacy.hapticAudio !== cur.hapticAudio) {
        kernel.settings.setHapticAudio(legacy.hapticAudio);
      }
      if (typeof legacy.swipeGestures === 'boolean' && legacy.swipeGestures !== cur.swipeGestures) {
        kernel.settings.setSwipeGestures(legacy.swipeGestures);
      }
      if (
        typeof legacy.notificationsEnabled === 'boolean' &&
        legacy.notificationsEnabled !== cur.notificationsEnabled
      ) {
        kernel.settings.setNotificationsEnabled(legacy.notificationsEnabled);
      }
      if (
        typeof legacy.notificationSound === 'boolean' &&
        legacy.notificationSound !== cur.notificationSound
      ) {
        kernel.settings.setNotificationSound(legacy.notificationSound);
      }
      if (
        typeof legacy.notificationSoundName === 'string' &&
        ['chime', 'pulse', 'soft', 'bell', 'custom'].includes(legacy.notificationSoundName) &&
        legacy.notificationSoundName !== cur.notificationSoundName
      ) {
        kernel.settings.setNotificationSoundName(
          legacy.notificationSoundName as NotificationSoundName,
        );
      }
      if (typeof legacy.assistantPersona === 'string') {
        const mapped = LEGACY_TO_REBIRTH_PERSONA[legacy.assistantPersona];
        if (mapped && mapped !== cur.assistantPersona && !(mapped === 'executor' && cur.assistantPersona === 'balanced')) {
          kernel.settings.setAssistantPersona(mapped);
        }
      }
      if (
        typeof legacy.assistantVoice === 'string' &&
        ['gb-female', 'gb-male', 'us-female', 'us-male'].includes(legacy.assistantVoice) &&
        legacy.assistantVoice !== cur.assistantVoice
      ) {
        kernel.settings.setAssistantVoice(legacy.assistantVoice as AssistantVoiceId);
      }
      if (
        typeof legacy.assistantAutoSpeak === 'boolean' &&
        legacy.assistantAutoSpeak !== cur.assistantAutoSpeak
      ) {
        kernel.settings.setAssistantAutoSpeak(legacy.assistantAutoSpeak);
      }
      if (
        typeof legacy.assistantSpeechRate === 'number' &&
        Number.isFinite(legacy.assistantSpeechRate) &&
        Math.abs(legacy.assistantSpeechRate - cur.assistantSpeechRate) > 0.005
      ) {
        kernel.settings.setAssistantSpeechRate(legacy.assistantSpeechRate);
      }
      if (
        typeof legacy.assistantAnim === 'boolean' &&
        legacy.assistantAnim !== cur.assistantAnim
      ) {
        kernel.settings.setAssistantAnim(legacy.assistantAnim);
      }
      if (
        typeof legacy.assistantLearns === 'boolean' &&
        legacy.assistantLearns !== cur.assistantLearns
      ) {
        kernel.settings.setAssistantLearns(legacy.assistantLearns);
      }
      if (
        typeof legacy.assistantPopup === 'boolean' &&
        legacy.assistantPopup !== cur.assistantPopup
      ) {
        kernel.settings.setAssistantPopup(legacy.assistantPopup);
      }
      if (
        (legacy.assistantOpenTo === 'new' || legacy.assistantOpenTo === 'last') &&
        legacy.assistantOpenTo !== cur.assistantOpenTo
      ) {
        kernel.settings.setAssistantOpenTo(legacy.assistantOpenTo as AssistantOpenTo);
      }
      if (typeof legacy.displayName === 'string' && legacy.displayName !== cur.displayName) {
        kernel.settings.setProfileIdentity({ displayName: legacy.displayName });
      }
      if (
        typeof legacy.profilePicture === 'string' &&
        legacy.profilePicture &&
        legacy.profilePicture !== cur.profileAvatar
      ) {
        kernel.settings.setProfileIdentity({ profileAvatar: legacy.profilePicture });
      }
    } finally {
      syncing = false;
    }
  };

  // Seed initial legacy settings from Rebirth (or adopt legacy values if Rebirth hasn't customized them)
  try {
    const legacyInitial = getLegacySettings();
    const cur = kernel.settings.store.getState();
    if (!cur.displayName && typeof legacyInitial.displayName === 'string' && legacyInitial.displayName) {
      kernel.settings.setProfileIdentity({ displayName: legacyInitial.displayName });
    }
  } catch {
    /* ignore */
  }
  pushRebirthToLegacy(kernel.settings.store.getState(), kernel.settings.resolvedThemeStore.getState());

  const unsubSettings = kernel.settings.store.subscribe(() => {
    pushRebirthToLegacy(
      kernel.settings.store.getState(),
      kernel.settings.resolvedThemeStore.getState(),
    );
  });
  const unsubTheme = kernel.settings.resolvedThemeStore.subscribe(() => {
    pushRebirthToLegacy(
      kernel.settings.store.getState(),
      kernel.settings.resolvedThemeStore.getState(),
    );
  });
  const unsubLegacy = onLegacySettingsChange((current) => {
    pullLegacyToRebirth(current);
  });

  return () => {
    unsubSettings();
    unsubTheme();
    unsubLegacy();
  };
}
