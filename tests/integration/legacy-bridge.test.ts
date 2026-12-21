import { beforeEach, describe, expect, it } from 'vitest';
import { createKernel } from '@kernel/kernel';
import { AuthService } from '@kernel/auth/auth-service';
import {
  getCurrentUser,
  signOut as legacySignOut,
} from '../../legacy-toolbox/js/lib/supabase.js';
import {
  getSettings as getLegacySettings,
  updateSettings as updateLegacySettings,
} from '../../legacy-toolbox/js/lib/settings.js';
import { fs as legacyFs } from '../../legacy-toolbox/js/lib/filesystem.js';
import {
  installAuthBridge,
  installFilesystemBridge,
  installSettingsBridge,
  legacyPathToVfs,
  parseLegacyRouteHash,
  tryLegacyInstantAnswer,
  vfsPathToLegacy,
} from '@runtime/legacy-bridge/index';

describe('Legacy Toolbox Direct Bridge Integration', () => {
  beforeEach(() => {
    localStorage.clear();
  });

  it('unifies AuthService with legacy supabase.js getCurrentUser() bidirectionally', () => {
    // 1. Legacy session already present before AuthService boots -> Rebirth adopts it automatically
    const legacyPayload = {
      id: 'user-123',
      email: 'alex@example.com',
      token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJleHAiOjQxMDI0NDQ4MDB9.sig',
      refreshToken: 'ref-abc',
      username: 'alexdev',
      displayName: 'Alex Dev',
    };
    localStorage.setItem('toolbox_supabase_session', JSON.stringify(legacyPayload));

    const auth = new AuthService();
    expect(auth.store.getState().status).toBe('authenticated');
    expect(auth.store.getState().user?.userId).toBe('user-123');
    expect(auth.store.getState().user?.username).toBe('alexdev');

    // Legacy getCurrentUser() stays valid
    const legacyUser = getCurrentUser();
    expect(legacyUser?.id).toBe('user-123');
    expect(legacyUser?.token).toBe(legacyPayload.token);

    // 2. Signing out in Rebirth clears legacy getCurrentUser() too
    auth.signOut();
    expect(auth.store.getState().status).toBe('guest');
    expect(getCurrentUser()).toBeNull();

    // 3. Signing in via legacy event updates Rebirth AuthService immediately
    localStorage.setItem('toolbox_supabase_session', JSON.stringify(legacyPayload));
    window.dispatchEvent(new CustomEvent('toolbox:authchange', { detail: { user: legacyPayload } }));
    expect(auth.store.getState().status).toBe('authenticated');
    expect(auth.store.getState().user?.email).toBe('alex@example.com');

    // 4. Signing out via legacy supabase.js signs out Rebirth AuthService immediately
    legacySignOut();
    expect(auth.store.getState().status).toBe('guest');
  });

  it('bridges Rebirth SettingsService and legacy settings.js bidirectionally', async () => {
    const kernel = createKernel({ inMemoryVfs: true });
    await kernel.boot();
    const unsub = installSettingsBridge(kernel);

    kernel.settings.setUnitSystem('imperial');
    kernel.settings.setEditorWrap(true);
    kernel.settings.setEditorFontSize(16);
    kernel.settings.setAssistantPersona('debugger');

    const legacy = getLegacySettings();
    expect(legacy.unitSystem).toBe('imperial');
    expect(legacy.editorWrap).toBe(true);
    expect(legacy.editorFontSize).toBe(16);
    expect(legacy.assistantPersona).toBe('socratic-debugger');

    // Reverse direction: a legacy tool updating settings.js updates Rebirth kernel.settings
    updateLegacySettings({ unitSystem: 'metric', editorWrap: false });
    expect(kernel.settings.store.getState().unitSystem).toBe('metric');
    expect(kernel.settings.store.getState().editorWrap).toBe(false);

    unsub();
    kernel.dispose();
  });

  it('maps offline paths cleanly between VFS and legacy filesystem.js and mirrors writes', async () => {
    expect(legacyPathToVfs('/Home/notes.md')).toBe('/home/notes.md');
    expect(legacyPathToVfs('/Documents/spec.pdf')).toBe('/home/Documents/spec.pdf');
    expect(legacyPathToVfs('/Projects/app/index.js')).toBe('/home/Projects/app/index.js');
    expect(legacyPathToVfs('/Online/cloud.png')).toBeNull();

    expect(vfsPathToLegacy('/home/notes.md')).toBe('/Home/notes.md');
    expect(vfsPathToLegacy('/home/Documents/spec.pdf')).toBe('/Documents/spec.pdf');
    expect(vfsPathToLegacy('/home/.Trash/old.txt')).toBeNull();

    const kernel = createKernel({ inMemoryVfs: true });
    await kernel.boot();
    const stopFs = installFilesystemBridge(kernel);

    await kernel.vfs.writeFile('/home/Documents/bridge-test.txt', 'hello from rebirth');
    // Wait a tick for async mirror
    await new Promise((r) => setTimeout(r, 80));
    const mirrored = await legacyFs.readFile('/Documents/bridge-test.txt', {
      encoding: 'utf-8',
      storage: 'offline',
    });
    expect(mirrored).toBe('hello from rebirth');

    stopFs();
    kernel.dispose();
  });

  it('parses legacy hash routes into Rebirth navigation targets', () => {
    expect(parseLegacyRouteHash('#files')).toEqual({ kind: 'files', appId: 'com.toolbox.files' });
    expect(parseLegacyRouteHash('#saved')).toEqual({ kind: 'files', appId: 'com.toolbox.files' });
    expect(parseLegacyRouteHash('#assistant')).toEqual({
      kind: 'assistant',
      appId: 'com.toolbox.assistant',
    });
    expect(parseLegacyRouteHash('#account')).toEqual({
      kind: 'account',
      appId: 'com.toolbox.settings',
      args: { section: 'account' },
    });
    expect(parseLegacyRouteHash('#pdf-editor')?.appId).toBe('dev.madselkie.pdf-editor');
    expect(parseLegacyRouteHash('#tool/notes')?.appId).toBe('dev.madselkie.notes');
  });

  it('answers deterministic math and unit prompts instantly via legacy instantAnswer', async () => {
    const mathRes = await tryLegacyInstantAnswer('25 * 40');
    expect(mathRes?.text).toContain('1,000');

    const unitRes = await tryLegacyInstantAnswer('10 km to miles');
    expect(unitRes?.text).toMatch(/6\.21/);
  });

  it('hydrates entitlements when auth bridge installs', async () => {
    localStorage.setItem(
      'toolbox_supabase_session',
      JSON.stringify({
        id: 'user-ent-1',
        email: 'dev@example.com',
        token: 'eyJhbGciOiJIUzI1NiIsInR5cCI6IkpXVCJ9.eyJleHAiOjQxMDI0NDQ4MDB9.sig',
        displayName: 'Dev User',
      }),
    );
    const kernel = createKernel({ inMemoryVfs: true });
    await kernel.boot();
    const stopAuth = installAuthBridge(kernel);

    expect(kernel.auth.store.getState().status).toBe('authenticated');
    expect(kernel.entitlements.store.getState().user.authenticated).toBe(true);
    expect(kernel.entitlements.store.getState().user.accountId).toBe('user-ent-1');

    stopAuth();
    kernel.dispose();
  });
});
