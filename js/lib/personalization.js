import { getSetting, onSettingsChange } from './settings.js';
import { getCurrentUser } from './supabase.js';
const key = () => 'toolbox_usage_v1:' + (getCurrentUser()?.id || 'anon');
const SECRET = /(?:password|passwd|secret|bearer|api[_ -]?key|token)\s*[:=]|eyJ[\w-]{8,}|[\w+/=-]{32,}|\b[\w.+-]+@[\w.-]+\.[a-z]{2,}\b/i;
const enabled = () => getSetting('usageLearning') !== false;
const blank = () => ({ tools: {}, searches: [], queries: {}, phrases: {}, dismissed: [] });
function read() { try { const p=JSON.parse(localStorage.getItem(key())); return p && p.tools && typeof p.tools === 'object' && Array.isArray(p.searches) && Array.isArray(p.dismissed) && p.phrases && typeof p.phrases==='object' ? { ...p, queries: p.queries && typeof p.queries==='object' ? p.queries : {} } : blank(); } catch { return blank(); } }
function write(p) { try { localStorage.setItem(key(),JSON.stringify(p)); window.dispatchEvent(new CustomEvent('toolbox:usagechange')); } catch {} }
export const decayedScore = (e,now=Date.now()) => Math.max(0,Number(e?.score)||0)*Math.pow(.5,Math.max(0,now-(e?.at||now))/(30*86400000));
export function usageScore(id) { if(!enabled())return 0; const p=read(); return p.dismissed.includes(id)?0:decayedScore(p.tools[id]); }
export function recordUsage(name,payload={}) {
  if(!enabled())return;
  const weights={tool_viewed:1,tool_completed:5,tool_result_generated:3,search_selected:3};
  const id=payload.toolId||payload.resultTop,p=read();
  if(weights[name] && typeof id==='string' && /^[a-z0-9-]{1,64}$/.test(id)) {
    p.tools[id]={score:Math.min(100,decayedScore(p.tools[id])+weights[name]),at:Date.now()};
    p.tools=Object.fromEntries(Object.entries(p.tools).sort((a,b)=>b[1].at-a[1].at).slice(0,100));
    if(name==='search_selected') learnQuery(p,payload.query,id);
  } else if(name!=='search_performed')return;
  if(name==='search_performed' && typeof payload.query==='string') {
    const q=payload.query.trim();
    if(q && q.length<=64 && q!=='[redacted]' && !SECRET.test(q))p.searches=[q,...p.searches.filter(x=>x!==q)].slice(0,12);
  }
  write(p);
}
const normQuery=q=>typeof q==='string'?q.toLowerCase().replace(/\s+/g,' ').trim():'';
function learnQuery(p,query,id) {
  const q=normQuery(query);
  if(!q||q.length>64||q==='[redacted]'||SECRET.test(q))return;
  const entry=p.queries[q]||{};
  const now=Date.now();
  entry[id]={score:Math.min(20,decayedScore(entry[id],now)+3),at:now};
  p.queries[q]=entry;
  p.queries=Object.fromEntries(Object.entries(p.queries).sort((a,b)=>Math.max(...Object.values(b[1]).map(e=>e.at))-Math.max(...Object.values(a[1]).map(e=>e.at))).slice(0,150));
}
/** How strongly past searches like this one ended at a given tool (0 when unlearned). */
export function queryAffinity(query,id,profile) {
  const q=normQuery(query);
  if(!q||!enabled())return 0;
  const p=profile||read(),now=Date.now();
  let best=0;
  for(const [past,targets] of Object.entries(p.queries||{})) {
    const e=targets[id];
    if(!e)continue;
    const weight=past===q?1:past.startsWith(q)||q.startsWith(past)?.6:0;
    if(weight)best=Math.max(best,decayedScore(e,now)*weight);
  }
  return best;
}
/** Searches the user has run before that continue what they are typing. */
export function suggestedQueries(prefix='',limit=4) {
  if(!enabled())return [];
  const q=normQuery(prefix);
  return read().searches.filter(s=>s.toLowerCase()!==q&&(!q||s.toLowerCase().startsWith(q))).slice(0,limit);
}
export const recentSearches=()=>enabled()?read().searches.slice():[];
export function dismissSuggestion(id) { const p=read(); p.dismissed=[...new Set([...p.dismissed,id])].slice(-100); write(p); }
export function clearLearning() { try{localStorage.removeItem(key());}catch{} window.dispatchEvent(new CustomEvent('toolbox:usagechange')); }
export const suggestionReason=id=>usageScore(id)>0?'Suggested from your use on this device':'';
function scoreSnapshot() {
  if (!enabled()) return () => 0;
  const profile = read(), dismissed = new Set(profile.dismissed), now = Date.now();
  return id => dismissed.has(id) ? 0 : decayedScore(profile.tools[id], now);
}
export function suggestedTools(tools, limit=3) { const score=scoreSnapshot(); return [...tools].filter(t=>!t.hidden&&t.id!=='assistant'&&score(t.id)>0).sort((a,b)=>score(b.id)-score(a.id)).slice(0,limit); }
export function rankForUser(results,query='') {
  const score=scoreSnapshot(),profile=enabled()?read():null;
  const boost=new Map(results.map(r=>[r.tool.id,Math.min(5,score(r.tool.id)/10)+(profile?Math.min(30,queryAffinity(query,r.tool.id,profile)*3):0)]));
  return [...results].sort((a,b)=>(b.score+boost.get(b.tool.id))-(a.score+boost.get(a.tool.id))||a.tool.name.localeCompare(b.tool.name));
}
export function installPlaceholderLearning(root=document) {
  const originals=new WeakMap();
  const restore=()=>{for(const el of root.querySelectorAll('textarea'))if(originals.has(el))el.placeholder=originals.get(el);};
  onSettingsChange(restore); window.addEventListener('toolbox:usagechange',restore);
  const allowed=el=>el instanceof HTMLTextAreaElement && !el.closest('[data-private],[data-sensitive],[data-native-selection]') && !/password|secret|token|key|mail|message|assistant|code/i.test(`${el.id} ${el.name}`) && !['mail','messaging','assistant','code-playground','toolbox-admin'].includes(document.body.dataset.toolId);
  const fieldKey=el=>`${document.body.dataset.toolId||'home'}:${el.id||el.name||el.getAttribute('aria-label')||'text'}`;
  root.addEventListener('focusout',e=>{
    const el=e.target;
    if(!enabled()||getSetting('learnTextSuggestions')!==true||!allowed(el))return;
    const phrase=el.value.trim().split(/\s+/).slice(-6).join(' ');
    if(phrase.length<8||phrase.length>80||SECRET.test(el.value))return;
    const p=read();p.phrases[fieldKey(el)]={text:phrase,at:Date.now()};
    p.phrases=Object.fromEntries(Object.entries(p.phrases).sort((a,b)=>b[1].at-a[1].at).slice(0,50));write(p);
  });
  root.addEventListener('focusin',e=>{
    const el=e.target;if(!allowed(el))return;
    if(!originals.has(el))originals.set(el,el.placeholder);
    el.placeholder=originals.get(el);
    if(!enabled()||getSetting('learnTextSuggestions')!==true||el.value)return;
    const phrase=read().phrases[fieldKey(el)];
    if(phrase && Date.now()-phrase.at<30*86400000) {
      if(!el.labels?.length && !el.hasAttribute('aria-label'))el.setAttribute('aria-label',originals.get(el)||'Text');
      el.placeholder=`Try: ${phrase.text}`;
    }
  });
}
