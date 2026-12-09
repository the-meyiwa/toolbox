import { assignAvatar, canManageAvatars, listAssignedAvatars, prepareAvatar, revokeAvatar, updateAvatarCaption } from './curated-avatars.js';
import { getCurrentUser, syncProfileFromCloud } from './supabase.js';
import { icon } from './icons.js';
import { showToast } from '../utils.js';
const esc = value => String(value ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function mountAvatarManager(host, user) {
  if (!canManageAvatars()) return () => {};
  const ownerId = getCurrentUser().id, controller = new AbortController(), { signal } = controller;
  let batch = [], busy = false, revision = 0;
  const panel = document.createElement('section'); panel.className = 'adm-avatar-manager adm-card';
  panel.innerHTML = `<header><div><h3>Avatars for ${esc(user.display_name || user.username || user.email)}</h3><p class="adm-muted">These join this person's default avatars. They choose which to use.</p></div><button class="adm-icon-btn" data-avatar-close aria-label="Close avatar manager">${icon('x')}</button></header>
    <label class="adm-field"><span>Add avatars · up to 8 at a time</span><input type="file" accept="image/png,image/jpeg,image/webp" multiple data-avatar-files></label>
    <div class="adm-avatar-batch"></div><button class="btn btn-primary" data-avatar-assign disabled>Assign avatars</button>
    <p class="adm-muted" role="status"></p><div class="adm-avatar-assigned"></div>`;
  host.appendChild(panel);
  const status = panel.querySelector('[role=status]'), assigned = panel.querySelector('.adm-avatar-assigned'), previews = panel.querySelector('.adm-avatar-batch'), submit = panel.querySelector('[data-avatar-assign]');
  const fileInput = panel.querySelector('[data-avatar-files]');
  const current = () => !signal.aborted && panel.isConnected && getCurrentUser()?.id === ownerId;
  const clearBatch = () => { for (const item of batch) URL.revokeObjectURL(item.url); batch = []; previews.replaceChildren(); submit.disabled = true; };
  const reload = async () => {
    const load = ++revision;
    try {
      const items = await listAssignedAvatars(user.id, { signal, ownerId });
      if (!current() || load !== revision) return;
      assigned.innerHTML = items.length ? `<h4>Assigned library</h4>${items.map(item => `<div class="adm-avatar-row" data-avatar-asset="${esc(item.asset_id)}"><img src="${esc(item.src)}" alt="" width="56" height="56" loading="lazy"><label><span>${esc(item.name)}</span><textarea maxlength="500" rows="2" aria-label="Caption for ${esc(item.name)}">${esc(item.caption)}</textarea></label><div><button class="btn btn-secondary" data-avatar-save>Save caption</button><button class="btn btn-ghost" data-avatar-revoke>Remove assignment</button></div></div>`).join('')}` : '<p class="adm-muted">No assigned avatars yet.</p>';
    } catch (error) { if (current()) status.textContent = error.message; }
  };
  panel.querySelector('[data-avatar-files]').addEventListener('change', async event => {
    if (busy) return;
    clearBatch(); busy = true; fileInput.disabled = true; const files = [...event.target.files].slice(0, 8); event.target.value = ''; status.textContent = 'Preparing avatars…';
    try {
      for (const file of files) {
        const blob = await prepareAvatar(file);
        if (!current()) break;
        const prepared = new File([blob], file.name, { type: blob.type }), url = URL.createObjectURL(blob);
        batch.push({ file: prepared, url });
      }
      if (!current()) return;
      previews.innerHTML = batch.map((item, index) => `<label class="adm-avatar-row"><img src="${esc(item.url)}" alt="" width="56" height="56"><span><strong>${esc(item.file.name)}</strong><textarea rows="2" maxlength="500" data-avatar-caption="${index}" aria-label="Caption for new avatar ${index + 1}"></textarea></span></label>`).join('');
      submit.disabled = !batch.length; status.textContent = 'Write a caption beneath each avatar, then assign.';
    } catch (error) { if (current()) { clearBatch(); status.textContent = error.message; } }
    finally { busy = false; if (current()) fileInput.disabled = false; }
  }, { signal });
  panel.addEventListener('click', async event => {
    if (event.target.closest('[data-avatar-close]')) { dispose(); return; }
    const row = event.target.closest('[data-avatar-asset]');
    const action = event.target.closest('[data-avatar-save],[data-avatar-revoke]');
    if (!row || !action || busy) return;
    action.disabled = true;
    try {
      if (action.hasAttribute('data-avatar-save')) await updateAvatarCaption(row.dataset.avatarAsset, row.querySelector('textarea').value, { ownerId, signal });
      else { await revokeAvatar(row.dataset.avatarAsset, { ownerId, signal }); if (user.id === ownerId && current()) await syncProfileFromCloud({ force: true }); }
      if (current()) { showToast(action.hasAttribute('data-avatar-save') ? 'Caption saved.' : 'Assignment removed.'); await reload(); }
    } catch (error) { if (current()) status.textContent = error.message; }
    finally { action.disabled = false; }
  }, { signal });
  submit.addEventListener('click', async () => {
    if (busy || !batch.length) return;
    busy = true; submit.disabled = true; fileInput.disabled = true;
    const items = batch.slice();
    try {
      for (let index = 0; index < items.length; index++) {
        if (items[index].assigned) continue;
        status.textContent = `Assigning ${index + 1} of ${items.length}…`;
        await assignAvatar(user.id, items[index].file, previews.querySelector(`[data-avatar-caption="${index}"]`).value, { ownerId, signal });
        items[index].assigned = true;
      }
      if (current()) { clearBatch(); status.textContent = 'Avatars assigned.'; await reload(); }
    } catch (error) { if (current()) { status.textContent = error.message; for (let index = 0; index < items.length; index++) if (items[index].assigned) previews.querySelector(`[data-avatar-caption="${index}"]`).disabled = true; await reload(); } }
    finally { busy = false; if (current()) { fileInput.disabled = false; submit.disabled = !batch.some(item => !item.assigned); } }
  }, { signal });
  function dispose() { controller.abort(); revision++; clearBatch(); panel.remove(); }
  void reload();
  return dispose;
}
