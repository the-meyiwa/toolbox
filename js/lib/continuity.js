import { getCurrentUser, getStorageMode } from './supabase.js';
import { getSetting } from './settings.js';
import { getToolSettings } from './tool-settings.js';
import { OWN_STATE } from './tool-state.js';
const key=()=>`toolbox_activities_v1:${getCurrentUser()?.id||'anon'}`;
export function localActivities() { try { const rows=JSON.parse(localStorage.getItem(key())||'[]');return Array.isArray(rows)?rows.filter(r=>r&&typeof r.toolId==='string'&&typeof r.route==='string'&&Date.now()-r.at<30*86400000):[]; } catch { return []; } }
export function rememberActivity(tool, resume = {}) {
  if(getSetting('keepToolWork')===false||['file-drop','mail','messaging','toolbox-admin'].includes(tool.id))return;
  const params=new URLSearchParams(location.hash.split('?')[1]||''),safe=new URLSearchParams();
  for(const name of ['workspace','note','date']) { const value=params.get(name);if(value&&/^[\w-]{1,100}$/.test(value))safe.set(name,value); }
  for(const name of ['workspace','note','date']) { const value=resume[name];if(typeof value==='string'&&/^[\w-]{1,100}$/.test(value))safe.set(name,value); }
  const row={toolId:tool.id,title:tool.name,route:`#${tool.id}${safe.size?'?'+safe:''}`,at:Date.now(),device:'This device'};
  try { localStorage.setItem(key(),JSON.stringify([row,...localActivities().filter(x=>x.toolId!==tool.id)].slice(0,12)));window.dispatchEvent(new CustomEvent('toolbox:activitieschange')); } catch {}
  const account=getCurrentUser()?.id;
  const canResumeRemotely = !OWN_STATE.has(tool.id) || ['assistant','study'].includes(tool.id) || (tool.id==='code-playground' && getToolSettings(tool.id).workspaceStorage==='online');
  if(account && canResumeRemotely)import('./workspace-sync.js').then(m=>m.queueWorkspace(account,'tool',`activity:${tool.id}`,tool.name,row,false,{explicit:tool.id==='code-playground'})).catch(()=>{});
}
export async function activities() {
  const own=localActivities(),account=getCurrentUser()?.id;
  if(!account||getSetting('keepToolWork')===false)return own;
  try {
    const {pullWorkspace}=await import('./workspace-sync.js');
    const explicit=getStorageMode()!=='supabase';
    const remote=(await pullWorkspace(account,'tool',explicit?'activity:code-playground':null,{prefix:'activity:',explicit})).filter(x=>!x.deleted&&x.value).map(x=>({...x.value,device:'Your account'}));
    if(getCurrentUser()?.id!==account)return [];
    const merged=new Map();for(const row of [...own,...remote])if(row.toolId&&row.route===`#${row.toolId}`||row.toolId&&row.route?.startsWith(`#${row.toolId}?`)) { if(!merged.has(row.toolId)||row.at>merged.get(row.toolId).at)merged.set(row.toolId,row); }
    return [...merged.values()].filter(r=>Date.now()-r.at<30*86400000).sort((a,b)=>b.at-a.at).slice(0,12);
  } catch {return own;}
}
