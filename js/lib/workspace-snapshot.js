// JSON representation for tool drafts containing files. Used only for cloud
// snapshots; the existing IndexedDB state remains in its native representation.
export async function encodeSnapshot(value) {
  if (ArrayBuffer.isView(value)) {
    const encoded = await encodeSnapshot(new Blob([value]));
    return { $toolboxBytes: true, data: encoded.data };
  }
  if (value instanceof Blob) {
    const bytes = new Uint8Array(await value.arrayBuffer()); let binary = '';
    for (let i = 0; i < bytes.length; i += 0x8000) binary += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
    return { $toolboxBlob: true, type: value.type, data: btoa(binary) };
  }
  if (Array.isArray(value)) return Promise.all(value.map(encodeSnapshot));
  if (value && typeof value === 'object') return Object.fromEntries(await Promise.all(Object.entries(value).map(async ([key, v]) => [key, await encodeSnapshot(v)])));
  return value;
}
export function decodeSnapshot(value) {
  if (value?.$toolboxBytes === true && typeof value.data === 'string') return Uint8Array.from(atob(value.data), c => c.charCodeAt(0));
  if (value?.$toolboxBlob === true && typeof value.data === 'string') return new Blob([Uint8Array.from(atob(value.data), c => c.charCodeAt(0))], { type: value.type || '' });
  if (Array.isArray(value)) return value.map(decodeSnapshot);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([key, v]) => [key, decodeSnapshot(v)]));
  return value;
}
