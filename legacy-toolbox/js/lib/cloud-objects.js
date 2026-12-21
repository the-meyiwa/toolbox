import { uploadProgress } from './upload-progress.js';
export function objectAddress(bucket, path, user) {
  const safe = path.startsWith(`${user.id}/`) ? path : `${user.id}/${path.replace(/^\/+/, '')}`;
  const parts = safe.split('/');
  if (!/^[a-z0-9_-]+$/i.test(bucket) || parts.some(p => !p || p === '.' || p === '..' || /[\\\u0000-\u001f]/.test(p))) throw new Error('Invalid storage path.');
  return `/api/storage/objects/${bucket}/${parts.map(encodeURIComponent).join('/')}`;
}
export async function uploadObject(bucket, path, blob, user, currentUser, onProgress) {
  const address = objectAddress(bucket, path, user);
  const progress = uploadProgress('Uploading to cloud', [blob], { silent: true });
  try {
    progress.processing('Uploading file');
    const res = await new Promise((resolve, reject) => {
      if (typeof XMLHttpRequest === 'undefined') { fetch(address, { method: 'PUT', headers: { Authorization: `Bearer ${user.token}`, 'Content-Type': blob.type || 'application/octet-stream' }, body: blob }).then(resolve, reject); return; }
      const xhr = new XMLHttpRequest(); xhr.open('PUT', address); xhr.timeout = 180000;
      xhr.setRequestHeader('Authorization', `Bearer ${user.token}`);
      xhr.setRequestHeader('Content-Type', blob.type || 'application/octet-stream');
      xhr.upload.onprogress = e => { progress.update(e.loaded, e.lengthComputable ? e.total : 0); onProgress?.(e.loaded, e.lengthComputable ? e.total : 0); };
      xhr.upload.onload = () => progress.processing('Saving file');
      xhr.onload = () => resolve({ ok: xhr.status >= 200 && xhr.status < 300, json: async () => JSON.parse(xhr.responseText || '{}') });
      xhr.onerror = () => reject(new Error('Cloud upload connection failed.'));
      xhr.ontimeout = () => reject(new Error('Cloud upload timed out.'));
      xhr.onabort = () => reject(new Error('Cloud upload cancelled.'));
      xhr.send(blob);
    });
    const data = await res.json().catch(() => ({}));
    if (!res.ok) throw new Error(data.error || 'Cloud upload failed.');
    if (currentUser()?.id !== user.id) throw new Error('The account changed during upload.');
    progress.complete(blob);
    return { path: decodeURIComponent(address.split('/').slice(5).join('/')), url: address };
  } catch (error) { progress.fail(); throw error; } finally { progress.finish(); }
}
export function isObjectAddress(value) {
  if (typeof value !== 'string') return false;
  if (value.startsWith('/api/storage/objects/')) return !value.startsWith('//');
  if (typeof location === 'undefined') return false;
  try { const u = new URL(value); return u.origin === location.origin && u.pathname.startsWith('/api/storage/objects/'); } catch { return false; }
}
export async function signObject(value, user, currentUser) {
  if (!user) throw new Error('Sign in to open this cloud file.');
  const address = new URL(value, typeof location === 'undefined' ? 'http://localhost' : location.origin);
  address.search = '?sign';
  const res = await fetch(address.pathname + address.search, { method: 'POST', headers: { Authorization: `Bearer ${user.token}` }, redirect: 'error' });
  const data = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(data.error || 'You do not have access to this cloud file.');
  if (currentUser()?.id !== user.id) throw new Error('The account changed while opening this file.');
  const signed = new URL(data.url, address.origin);
  const allowedOrigin = signed.origin === address.origin || signed.origin === 'https://tlbox.app' || signed.origin === 'https://www.tlbox.app';
  if (!allowedOrigin || signed.pathname !== address.pathname || !signed.searchParams.has('signature')) throw new Error('Invalid file download address.');
  return `${address.origin}${signed.pathname}${signed.search}`;
}
