/* ============================================================
   Avatars: one resolution rule everywhere, and cloud sync
   ============================================================ */

import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';

setupDOMEnvironment();
const { avatarSrcOf, getUserAvatarHtml } = await import('../../js/lib/profile-pictures.js');
const SB = await import('../../js/lib/supabase.js');

test('Avatars: only defaults and assigned artwork render across account and Messages rows', () => {
  assert.equal(avatarSrcOf({ profilePicture: 'default', avatarUrl: 'https://lh3.googleusercontent.com/a/x' }), null);
  assert.match(avatarSrcOf({ profilePicture: 'Lara.jpg', avatarUrl: 'https://old.example/x.png' }), /small\/Lara.webp/);
  assert.match(avatarSrcOf({ profile_picture: 'Lara.jpg', avatar_url: null }), /Lara/, 'profile rows (snake_case)');
  assert.equal(avatarSrcOf({ other_profile_picture: 'assigned:asset', other_avatar_url: 'https://x/y.png' }), 'https://x/y.png', 'Messages assigned rows');
  assert.equal(avatarSrcOf({ user_metadata: { picture: 'https://g/p.jpg' } }), null);
  assert.equal(avatarSrcOf({ profilePicture: 'unknown' }), null);
  assert.equal(avatarSrcOf({ profilePicture: 'default' }), null);
  assert.equal(avatarSrcOf(null), null);
  assert.doesNotMatch(getUserAvatarHtml({ profilePicture: 'default', avatarUrl: 'https://g/p.jpg' }, 40), /<img/);
});

test('Avatars: cloud selection and revocation replace local identity', async () => {
  const session = { id: 'u1', email: 'a@b.c', token: 'jwt.real.token', displayName: 'A', avatarUrl: 'https://g/p.jpg', profilePicture: 'default', user_metadata: {} };
  localStorage.setItem('toolbox_supabase_session', JSON.stringify(session));
  localStorage.setItem('supabase_auth_session', JSON.stringify(session));
  SB.saveSupabaseConfig?.('https://proj.supabase.co', 'anon-key');
  const realFetch = globalThis.fetch;
  let row = { display_name: 'A', avatar_url: null, profile_picture: 'default' };
  globalThis.fetch = async () => ({ ok: true, json: async () => [row] });
  try {
    let u = await SB.syncProfileFromCloud({ force: true });
    assert.equal(u.avatarUrl, '', 'the curated default clears an arbitrary account photo');
    row = { display_name: 'A', avatar_url: '/profile-pictures/small/Lara.webp', profile_picture: 'Lara.jpg' };
    u = await SB.syncProfileFromCloud({ force: true });
    assert.equal(u.profilePicture, 'Lara.jpg');
    assert.match(avatarSrcOf(SB.getCurrentUser()), /Lara/);
    row = { display_name: 'A', avatar_url: null, profile_picture: 'default' };
    u = await SB.syncProfileFromCloud({ force: true });
    assert.equal(avatarSrcOf(SB.getCurrentUser()), null, 'choosing no picture on another device clears it here');
  } finally {
    globalThis.fetch = realFetch;
  }
});
