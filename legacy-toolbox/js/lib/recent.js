/* ============================================================
   Recent work: the last results any tool made, in this session.

   Every file a tool produces lands here, so the next tool can take it
   without a download and re-upload, the Assistant can say "that PDF"
   and mean the one just made, and the split pane can pass work across.
   It is memory only and bounded; Save to Files is what keeps things.
   ============================================================ */

import { getCurrentUser } from './supabase.js';
const owner = () => getCurrentUser()?.id || 'anonymous';
const MAX = 24;
const MAX_BYTES = 400 * 1024 * 1024;
let items = [];
let seq = 0;

const sizeOf = (i) => i.blob?.size ?? (i.text ? i.text.length * 2 : 0);

/** Add a work item ({ name, kind, text|blob, from }). Returns it with an id and time. */
export function remember(item) {
  if (!item || (!item.blob && item.text == null)) return null;
  const entry = { ...item, owner: owner(), id: `r${Date.now().toString(36)}${(seq++).toString(36)}`, at: Date.now() };
  items = [entry, ...items.filter((i) => !(i.name === entry.name && i.from === entry.from && sizeOf(i) === sizeOf(entry)))];
  while (items.length > MAX || (items.length > 1 && items.reduce((n, i) => n + sizeOf(i), 0) > MAX_BYTES)) items.pop();
  if (typeof window !== 'undefined') window.dispatchEvent(new CustomEvent('toolbox:recent', { detail: entry }));
  return entry;
}

/** Newest first; optionally only these kinds. */
export function recent(kinds = null) {
  const set = kinds ? new Set([].concat(kinds)) : null;
  const available = items.filter(item => item.owner === owner());
  return set ? available.filter((i) => set.has(i.kind)) : available;
}

export const latest = (kinds = null) => recent(kinds)[0] || null;
export const getRecent = (id) => items.find((i) => i.id === id && i.owner === owner()) || null;
export function forget(id) { items = items.filter((i) => i.id !== id); }
export function clearRecent() { items = []; }

// Recoverable unsaved work belongs to Recent, never to the user's Files list.
// IndexedDB holds Blob bytes; the in-memory list remains the bounded quick view.
const DRAFT_TTL = 7 * 86400000, DRAFT_COUNT = 100, DRAFT_BYTES = 100 * 1024 * 1024;
let draftConnection;
async function draftDb() {
  if (typeof indexedDB === 'undefined') return null;
  return draftConnection ||= new Promise((resolve, reject) => {
    const request = indexedDB.open('toolbox_recent_drafts_v1', 1);
    request.onupgradeneeded = () => request.result.createObjectStore('drafts', { keyPath: 'id' });
    request.onsuccess = () => resolve(request.result);
    request.onerror = () => { draftConnection = null; reject(request.error); };
  });
}
async function draftOperation(mode, run) {
  const db = await draftDb();
  if (!db) return null;
  const transaction = db.transaction('drafts', mode), request = run(transaction.objectStore('drafts'));
  return new Promise((resolve,reject) => { transaction.oncomplete=()=>resolve(request?.result); transaction.onerror=()=>reject(transaction.error); transaction.onabort=()=>reject(transaction.error); });
}
const draftKey = id => `toolbox_recent_draft_v1:${id}`;
async function draftEntries() {
  if (await draftDb()) return draftOperation('readonly', store=>store.getAll());
  const entries=[];
  for(let i=0;i<(globalThis.localStorage?.length||0);i++) {
    const key=localStorage.key(i);
    if(key?.startsWith('toolbox_recent_draft_v1:')) try { entries.push(JSON.parse(localStorage.getItem(key))); } catch {}
  }
  return entries;
}
export async function retainRecentDraft(entry) {
  if (entry.owner !== owner()) throw new Error('The account changed while retaining the preview.');
  if (sizeOf(entry) > DRAFT_BYTES) throw new Error('This preview is too large to retain. Download it or save it directly.');
  const draft = { ...entry, expiresAt: Date.now()+DRAFT_TTL };
  entry.expiresAt = draft.expiresAt;
  if (await draftDb()) await draftOperation('readwrite', store=>store.put(draft));
  else {
    if (!globalThis.localStorage) throw new Error('Recoverable preview storage is unavailable.');
    // Small-file fallback only: do not turn large binary documents into localStorage JSON.
    if (sizeOf(entry) > 1024*1024) throw new Error('Recoverable preview storage needs IndexedDB for this file.');
    let encoded;
    if (entry.blob) { const bytes=new Uint8Array(await entry.blob.arrayBuffer()); let binary=''; for(let i=0;i<bytes.length;i+=8192) binary+=String.fromCharCode(...bytes.subarray(i,i+8192)); encoded=btoa(binary); }
    localStorage.setItem(draftKey(entry.id),JSON.stringify({...draft,blob:undefined,encoded,type:entry.blob?.type}));
  }
  const entries=(await draftEntries()).sort((a,b)=>b.at-a.at); let count=0, bytes=0;
  for(const item of entries) {
    if(item.owner!==owner()) continue;
    if(item.expiresAt>Date.now()) { count++; bytes+=item.blob?.size ?? (item.encoded ? item.encoded.length*.75 : sizeOf(item)); }
    if(item.expiresAt<=Date.now() || count>DRAFT_COUNT || bytes>DRAFT_BYTES) {
      if(await draftDb()) await draftOperation('readwrite',store=>store.delete(item.id));
      else localStorage.removeItem(draftKey(item.id));
    }
  }
  return draft;
}
export async function recoverRecentDraft(id) {
  let draft;
  if(await draftDb()) draft=await draftOperation('readonly',store=>store.get(id));
  else try { draft=JSON.parse(globalThis.localStorage?.getItem(draftKey(id))||'null'); } catch {}
  if(!draft || draft.owner!==owner() || draft.expiresAt<=Date.now()) return null;
  if(draft.encoded) draft.blob=new Blob([Uint8Array.from(atob(draft.encoded),c=>c.charCodeAt(0))],{type:draft.type});
  return draft;
}
export async function restoreRecentDrafts() {
  const account=owner(); const drafts=await draftEntries();
  for(const draft of drafts.filter(item=>item.owner===account&&item.expiresAt>Date.now()).sort((a,b)=>b.at-a.at).slice(0,MAX).reverse()) {
    if(items.some(item=>item.id===draft.id)) continue;
    const item=await recoverRecentDraft(draft.id);
    if(owner()!==account) return;
    if(item&&!items.some(i=>i.id===item.id)) items.unshift(item);
  }
  items=items.slice(0,MAX);
  if(typeof window!=='undefined') window.dispatchEvent(new CustomEvent('toolbox:recent'));
}
if(typeof window!=='undefined'&&window.addEventListener) {
  window.addEventListener('toolbox:authchange',()=>void restoreRecentDrafts().catch(()=>{}));
  void restoreRecentDrafts().catch(()=>{});
}
