import { getCurrentUser, getSupabaseConfig, updateUserProfile } from './supabase.js';
import { communityRequest, communityRpc } from './community-api.js';

export const AVATAR_MANAGERS = Object.freeze(['meyigbenee@gmail.com', 'meyigbenee@icloud.com']);
// Presentation only. Every read, upload and write is independently checked by the database.
export const canManageAvatars = (user = getCurrentUser()) => AVATAR_MANAGERS.includes(String(user?.email || '').trim().toLowerCase());
export const listAssignedAvatars = (userId = getCurrentUser()?.id, options) => communityRpc('list_assigned_avatars', { p_user_id: userId }, options);
export async function selectAvatar(id, options) {
  const result = await communityRpc('select_profile_avatar', { p_avatar: id }, options);
  updateUserProfile({ profilePicture: result.profile_picture, avatarUrl: result.avatar_url || '' }, { remote: false });
  return result;
}
export const updateAvatarCaption = (id, caption, options) => communityRpc('update_assigned_avatar', { p_id: id, p_caption: caption }, options);
export const revokeAvatar = (id, options) => communityRpc('revoke_assigned_avatar', { p_id: id }, options);

export async function prepareAvatar(file) {
  if (!['image/jpeg', 'image/png', 'image/webp'].includes(file?.type) || file.size > 12 * 1024 * 1024) throw new Error('Choose a JPEG, PNG or WebP image up to 12 MB.');
  let image, objectUrl;
  try {
    if (typeof createImageBitmap === 'function') image = await createImageBitmap(file);
    else { objectUrl = URL.createObjectURL(file); image = await new Promise((resolve, reject) => { const img = new Image(); img.onload = () => resolve(img); img.onerror = () => reject(new Error('This image could not be opened.')); img.src = objectUrl; }); }
    const canvas = document.createElement('canvas'); canvas.width = canvas.height = 512;
    const width = image.width, height = image.height, edge = Math.min(width, height);
    if (!edge || width * height > 80_000_000) throw new Error('Choose a smaller image.');
    canvas.getContext('2d').drawImage(image, (width - edge) / 2, (height - edge) / 2, edge, edge, 0, 0, 512, 512);
    const blob = await new Promise(resolve => canvas.toBlob(resolve, 'image/webp', .88));
    canvas.width = canvas.height = 0;
    if (!blob) throw new Error('This image could not be prepared.');
    return blob;
  } finally { image?.close?.(); if (objectUrl) URL.revokeObjectURL(objectUrl); }
}

export async function assignAvatar(userId, file, caption, { ownerId = getCurrentUser()?.id, signal } = {}) {
  if (!canManageAvatars()) throw new Error('Only the two avatar-manager accounts can assign avatars.');
  const blob = await prepareAvatar(file);
  const id = crypto.randomUUID(), path = `${ownerId}/${id}.${blob.type === 'image/webp' ? 'webp' : 'png'}`;
  await communityRequest(`/storage/v1/object/toolbox-avatars/${path}`, { body: blob, ownerId, signal, headers: { 'Content-Type': blob.type, 'x-upsert': 'false' } });
  try {
    return await communityRpc('assign_user_avatar', { p_id: id, p_user_id: userId, p_object_path: path, p_name: file.name.replace(/\.[^.]+$/, '').slice(0, 80), p_caption: caption,
      p_public_url: `${getSupabaseConfig().url}/storage/v1/object/public/toolbox-avatars/${path}` }, { ownerId, signal });
  } catch (error) {
    // A failed assignment must not retain an orphaned upload.
    if (error.status >= 400 && error.status < 500) await communityRequest('/storage/v1/object/toolbox-avatars', { method: 'DELETE', body: { prefixes: [path] }, ownerId }).catch(() => {});
    throw error;
  }
}
