import {randomUUID} from 'node:crypto';
import { isLocalDevelopmentRequest } from './server-security.js';
import { usesPinnedAssistantProviders } from './server-lib/account-policy.js';

export const OPENAI_MODELS = ['gpt-6-luna','gpt-6.1-sol','gpt-5-mini','gpt-4.1-mini','gpt-4.1-nano'];
export const OPENAI_CALL_USD = .05;
export const OPENAI_MAX_BYTES = 64_000;
export const OPENAI_MAX_OUTPUT = 4096;
export function paidRequestFits(body,creditMode=false){
  const serialized=JSON.stringify(body);
  if(!creditMode)return Buffer.byteLength(serialized,'utf8')<=OPENAI_MAX_BYTES;
  if(Buffer.byteLength(serialized,'utf8')>4_000_000)return false;
  let images=0;
  const text={...body,messages:(body.messages||[]).map(message=>({...message,content:Array.isArray(message.content)?message.content.map(part=>{
    if(part.type!=='image_url')return part;images++;return {type:'text',text:'[image]'};
  }):message.content}))};
  return images<=4&&Buffer.byteLength(JSON.stringify(text),'utf8')<=OPENAI_MAX_BYTES;
}
const localUsage = new Map();
let localSpend = {month:'',calls:0};
const owners = ['meyigbenee@gmail.com','meyigbenee@icloud.com','laoluwaabiodun1@gmail.com'];

// Match only the identity returned by server-side session verification.
export function accountAssistantProviders(user, mode) {
  const models = accountAssistantModels(user, mode);
  return models ? Object.keys(models) : null;
}
export function accountAssistantModels(user, mode) {
  if (mode === 'study') return {openai:'gpt-6.1-sol',gemini:process.env.ASSISTANT_ACCOUNT_GEMINI_MODEL || 'gemini-3.8-flash'};
  if (mode === 'code') return {gemini:process.env.ASSISTANT_CODE_GEMINI_MODEL || 'gemini-3.8-flash',openrouter:process.env.ASSISTANT_CODE_OPENROUTER_MODEL || 'openrouter/free'};
  return usesPinnedAssistantProviders(user) ? {openai:OPENAI_MODELS.includes(process.env.ASSISTANT_ACCOUNT_OPENAI_MODEL)?process.env.ASSISTANT_ACCOUNT_OPENAI_MODEL:'gpt-6-luna',gemini:process.env.ASSISTANT_ACCOUNT_GEMINI_MODEL || 'gemini-3.8-flash'} : null;
}

export function isComplexTask(payload) {
  const latest=[...payload.messages].reverse().find(m=>m.role==='user');
  const text=typeof latest?.content==='string'?latest.content:JSON.stringify(latest?.content||'');
  return text.length>900 || /\b(?:prove|derive|debug|implement|refactor|audit|root cause|system design|comprehensive|multi.step|end.to.end|analy[sz]e.*(?:data|document|file))\b/i.test(text);
}
async function rpc(request,name,args,service=false) {
  const url=(process.env.SUPABASE_URL||process.env.VITE_SUPABASE_URL||'').replace(/\/$/,'');
  const key=service?process.env.SUPABASE_SERVICE_ROLE_KEY:(process.env.SUPABASE_ANON_KEY||process.env.VITE_SUPABASE_ANON_KEY);
  if(!url||!key) throw new Error('Assistant policy database is unavailable.');
  const res=await fetch(`${url}/rest/v1/rpc/${name}`,{method:'POST',headers:{apikey:key,Authorization:service?`Bearer ${key}`:request.headers.authorization,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(8000)});
  if(!res.ok) { await res.body?.cancel(); const error=new Error('Assistant policy database is unavailable.'); error.status=res.status; throw error; }
  return res.json();
}
const local=request=>!process.env.SUPABASE_URL&&!process.env.VITE_SUPABASE_URL&&isLocalDevelopmentRequest(request);
export async function assistantPrivileges(user,request) {
  if(local(request)) return {owner:owners.includes(user.email),trusted:false,model:null};
  let value;
  try { value=await rpc(request,'my_assistant_access',{}); }
  catch (error) {
    // Authentication already verified the email with Supabase. Older databases must
    // not prevent the founder using free providers; paid calls still require the ledger.
    if(user.emailConfirmed&&owners.includes(String(user.email||'').toLowerCase())) return {owner:true,trusted:false,model:null,legacyPolicy:true};
    if(error.status===404)return {owner:false,trusted:false,model:null,legacyPolicy:true};
    throw error;
  }
  return {owner:value.owner===true,trusted:value.trusted===true,model:OPENAI_MODELS.includes(value.model)?value.model:null};
}
// Called immediately before EVERY upstream attempt, including schema retries and hedges.
// A lost connection remains charged: an interrupted stream can still be billed upstream.
export async function reserveProviderCall(user,request,provider,mode) {
  const allowed = accountAssistantProviders(user,mode);
  if (allowed && !allowed.includes(provider)) return false;
  if(local(request)) {
    const now=new Date(), day=now.toISOString().slice(0,10), month=day.slice(0,7);
    const key=`${user.id}:${day}:${provider}`, count=localUsage.get(key)||0;
    if(!owners.includes(user.email)&&count>=5) return false;
    if(localSpend.month!==month) localSpend={month,calls:0};
    if(provider==='openai'&&localSpend.calls>=200) return false;
    localUsage.set(key,count+1); if(provider==='openai') localSpend.calls++;
    if(localUsage.size>2000) for(const k of localUsage.keys()) if(!k.includes(day)) localUsage.delete(k);
    return true;
  }
  const service=Boolean(process.env.SUPABASE_SERVICE_ROLE_KEY);
  return (await rpc(request,'assistant_reserve_provider',service?{p_user:user.id,p_provider:provider}:{p_provider:provider},service))===true;
}
export function clearProviderPolicyForTests(){localUsage.clear();localSpend={month:'',calls:0};}

// Only a missing new RPC permits compatibility mode. The gateway ALWAYS keeps
// its existing general turn reservation. Additional atomic reservations count
// every free upstream attempt, with a conservative five-attempt global cap.
export async function reserveLegacyFreeCall(user,request,provider,privileges,mode){
  const providers = accountAssistantProviders(user,mode);
  if (providers && !providers.includes(provider)) return false;
  if(!['groq','gemini','openrouter'].includes(provider))return false;
  if(privileges.owner)return true;
  const id=randomUUID();
  const value=await rpc(request,'toolbox_assistant_quota',{p_action:'reserve',p_reservation_id:id,p_turn_key:null});
  if(!value?.allowed||value.reservationId!==id)return false;
  const attempts=value.summary?.requestsUsed;
  const allowed=Number.isInteger(attempts)&&attempts>0&&attempts<=5;
  try{await rpc(request,'toolbox_assistant_quota_settle',{p_reservation_id:id,p_success:allowed});}catch{/* attempts remain charged */}
  return allowed;
}
