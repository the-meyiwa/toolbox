let database;
async function db() {
  if (!globalThis.indexedDB) throw new Error('Local project storage is unavailable. Save a project file to keep your edit.');
  database ??= new Promise((resolve, reject) => {
    const request = indexedDB.open('toolbox-video-editor', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('draft');
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { database = null; reject(request.error); };
  });
  return database;
}
export async function draft(action, value) {
  const database = await db();
  return new Promise((resolve, reject) => {
    const tx = database.transaction('draft', action === 'get' ? 'readonly' : 'readwrite');
    const store = tx.objectStore('draft');
    const request = action === 'get' ? store.get('current') : store.put(value, 'current');
    tx.oncomplete = () => resolve(request.result);
    tx.onerror = () => reject(tx.error);
    tx.onabort = () => reject(tx.error || new Error('Local save was interrupted.'));
  });
}
