/* ============================================================
   TOOLBOX — Private tools and Toolbox Admin access

   Some tools are private (`admin: true` in the registry). They show
   up only for the Toolbox owner and for the Toolbox users the owner
   has given them to in Toolbox Admin; for everyone else they do not
   exist (grid, search, Spotlight, the Assistant, links).

   The database decides (supabase/admin.sql): it checks the caller's
   own verified session for every admin read and every grant. What
   this module keeps is only the answer, so the right tools are on
   screen at once on the next visit.
   ============================================================ */

import { getCurrentUser, getSupabaseConfig, refreshUserSession, MADSELKIE_EMAILS } from './supabase.js';
import { setToolGate, setToolVisibilityGate } from '../registry/index.js';

const KEY = 'toolbox_admin_access_v1';
const EMPTY = Object.freeze({ owner: false, trusted: false, tools: Object.freeze([]), deniedTools: Object.freeze([]), userId: null });
let access = EMPTY;
let inflight = null;
let visibility = Object.freeze({});
let refreshVersion=0;

export const isOwnerEmail = (email) => MADSELKIE_EMAILS.includes(String(email || '').toLowerCase().trim());

/** The owner, as far as this browser can tell. The database re-checks every admin action. */
export function isOwner(user = getCurrentUser()) {
  return !!user && (isOwnerEmail(user.email) || (access.userId === user.id && access.owner));
}

export function adminAccess() { return access; }

/** True when the signed-in person may open this private tool. */
export function canUseAdminTool(id) {
  const user = getCurrentUser();
  if (!user) return false;
  if (isOwner(user)) return true;
  if (id === 'toolbox-admin') return false;
  return access.userId === user.id && !access.deniedTools.includes(id) && (access.trusted || access.tools.includes(id));
}

function set(next) {
  const before = JSON.stringify(access);
  access = Object.freeze({ owner: !!next.owner, trusted: !!next.trusted, tools: Object.freeze([...new Set(next.tools || [])].sort()), deniedTools: Object.freeze([...new Set(next.deniedTools || [])].sort()), userId: next.userId || null });
  try { if (access.userId) localStorage.setItem(KEY, JSON.stringify(access)); else localStorage.removeItem(KEY); } catch { /* storage off */ }
  if (JSON.stringify(access) !== before && typeof window !== 'undefined') {
    window.dispatchEvent(new CustomEvent('toolbox:admin-access', { detail: access }));
  }
}

function restore() {
  const user = getCurrentUser();
  if (!user) return;
  try {
    const saved = JSON.parse(localStorage.getItem(KEY) || 'null');
    if (saved?.userId === user.id) access = Object.freeze({ owner: !!saved.owner, trusted: false, tools: Object.freeze([]), deniedTools: Object.freeze([]), userId: saved.userId });
  } catch { /* ignore */ }
}

export class AdminError extends Error {
  constructor(message, { status = 0, setup = false } = {}) { super(message); this.status = status; this.setup = setup; }
}

/** Calls one of the admin database functions as the signed-in person. */
export async function adminRpc(name, args = {}, {signal} = {}) {
  const { url, anonKey } = getSupabaseConfig();
  let user = getCurrentUser();
  if (!user?.token) throw new AdminError('Sign in to Toolbox first.', { status: 401 });
  for (let attempt = 0; attempt < 2; attempt++) {
    const res = await fetch(`${url}/rest/v1/rpc/${name}`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json', apikey: anonKey, Authorization: `Bearer ${user.token}` },
      body: JSON.stringify(args),
      signal,
    });
    if (res.ok) return res.status === 204 ? null : res.json();
    const body = await res.json().catch(() => ({}));
    if (res.status === 401 && attempt === 0 && user.refreshToken) { user = (await refreshUserSession().catch(() => null)) || user; continue; }
    // PostgREST: the function does not exist yet.
    if (res.status === 404 || body.code === 'PGRST202' || body.code === '42883') {
      throw new AdminError('Toolbox Admin is not set up in the database yet. Run supabase/admin.sql in the Supabase SQL editor.', { status: 404, setup: true });
    }
    throw new AdminError(body.message || body.hint || `The database answered ${res.status}.`, { status: res.status });
  }
  throw new AdminError('Your session has expired. Sign in again.', { status: 401 });
}

/** Public policy contains tool IDs and visibility only; it never exposes people. */
export async function readToolVisibility() {
  const {url,anonKey}=getSupabaseConfig();
  const res=await fetch(`${url}/rest/v1/rpc/tool_visibility`,{method:'POST',cache:'no-store',headers:{'Content-Type':'application/json',apikey:anonKey},body:'{}',signal:AbortSignal.timeout(10000)});
  if(!res.ok){const body=await res.json().catch(()=>({}));throw new AdminError(res.status===404||body.code==='PGRST202'?'Tool visibility needs supabase/tool-access.sql to be installed.':body.message||'Tool visibility could not be checked.',{status:res.status,setup:res.status===404||body.code==='PGRST202'});}
  const data=await res.json();
  return Object.freeze(Object.fromEntries(Object.entries(data||{}).filter(([id,value])=>id!=='toolbox-admin'&&/^[a-z0-9][a-z0-9-]{0,63}$/.test(id)&&typeof value==='boolean')));
}
function setVisibility(next,notify=true){
  const changed=JSON.stringify(visibility)!==JSON.stringify(next);visibility=next;
  if(notify&&changed&&typeof window!=='undefined')window.dispatchEvent(new CustomEvent('toolbox:admin-access',{detail:access}));
  return changed;
}
export function toolVisibilityDecision(id){
  if(id==='toolbox-admin'||!Object.hasOwn(visibility,id))return undefined;
  return visibility[id]||canUseAdminTool(id);
}

/** Recheck both public publishing and the current account's private grants. */
export function refreshAdminAccess() {
  const user=getCurrentUser(),account=user?.id||null;
  if(inflight?.account===account)return inflight.promise;
  const version=++refreshVersion;
  if(!user)set(EMPTY);
  else if(isOwnerEmail(user.email)&&access.userId!==user.id)set({owner:true,tools:[],userId:user.id});
  const promise=Promise.allSettled([readToolVisibility(),user?adminRpc('my_admin_access',{}, {signal:AbortSignal.timeout(10000)}):Promise.resolve(null)])
    .then(([published,personal])=>{
      if(version!==refreshVersion||getCurrentUser()?.id!==user?.id)return access;
      const changed=published.status==='fulfilled'&&setVisibility(published.value,false);
      if(user){const r=personal.status==='fulfilled'?personal.value:null;set({owner:!!r?.owner||isOwnerEmail(user.email),trusted:!!r?.trusted,tools:Array.isArray(r?.tools)?r.tools:[],deniedTools:Array.isArray(r?.deniedTools)?r.deniedTools:[],userId:user.id});}
      if(changed&&typeof window!=='undefined')window.dispatchEvent(new CustomEvent('toolbox:admin-access',{detail:access}));
      return access;
    }).finally(()=>{if(inflight?.promise===promise)inflight=null;});
  inflight={account,promise};return promise;
}

export function installAdminAccess() {
  restore();setToolGate(canUseAdminTool);setToolVisibilityGate(toolVisibilityDecision);
  if(typeof window==='undefined')return;
  window.addEventListener('toolbox:authchange',()=>{access=EMPTY;restore();void refreshAdminAccess();window.dispatchEvent(new CustomEvent('toolbox:admin-access',{detail:access}));});
  document.addEventListener('visibilitychange',()=>{if(document.visibilityState==='visible')void refreshAdminAccess();});
  window.addEventListener('storage',e=>{if(e.key===KEY)void refreshAdminAccess();});
  setInterval(()=>{if(document.visibilityState==='visible')void refreshAdminAccess();},60000);
  return refreshAdminAccess();
}
