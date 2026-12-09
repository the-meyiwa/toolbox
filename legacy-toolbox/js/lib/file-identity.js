import { noteVersion } from './notes-store.js';

// Identity and content revision survive a rename. Paths are navigation hints.
export const fileOwner = record => record.onlineOwner || record.fileOwner || null;
export const fileVersion = record => record.contentVersion || record.remoteVersion || noteVersion({ id: record.id, size: record.size, mimeType: record.mimeType, updatedAt: record.updatedAt });
export const canReadFile = (record, owner) => !fileOwner(record) || fileOwner(record) === (owner || 'anonymous');
