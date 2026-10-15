import { randomUUID } from 'node:crypto';

export const creditsEnabled = () => process.env.ASSISTANT_CREDITS_ENABLED !== '0';
export const CREDIT_UNITS = 2000; // 1 credit = $0.000002 of standard-rate OpenAI usage.
export const MONTHLY_CREDITS = 60000;
const paidRates = Object.freeze({ 'gpt-6-luna': [100,500,10], 'gpt-6.1-sol': [2000,10000,100] }); // nano-USD per token
export function usageUnits(provider,model,usage) {
  const rates=provider==='openai'?paidRates[model]:paidRates['gpt-6-luna'];
  if(!rates)throw Object.assign(Error('This model has no approved credit rate.'),{code:'credit_rate_unavailable',policy:true});
  const input=Number(usage?.prompt_tokens??usage?.input_tokens),output=Number(usage?.completion_tokens??usage?.output_tokens);
  const cached=Number(usage?.prompt_tokens_details?.cached_tokens??usage?.input_tokens_details?.cached_tokens??0);
  if(![input,output,cached].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=10_000_000)||cached>input)return null;
  return (input-cached)*rates[0]+output*rates[1]+cached*rates[2];
}
export function reserveUnits(provider,model,body) {
  // UTF-8 bytes bound text token count conservatively. Reserve image input separately;
  // remote/dynamic images have no trustworthy client-reported dimensions.
  const images=(body.messages||[]).reduce((n,m)=>n+(Array.isArray(m.content)?m.content.filter(p=>p.type==='image_url').length:0),0);
  const text=JSON.stringify({...body,messages:(body.messages||[]).map(m=>({...m,content:Array.isArray(m.content)?m.content.map(p=>p.type==='image_url'?{type:'text',text:'[image]'}:p):m.content}))});
  return usageUnits(provider,model,{prompt_tokens:Buffer.byteLength(text,'utf8')+1024+images*50000,completion_tokens:body.max_completion_tokens??body.max_tokens??4096});
}
export async function creditRpc(name,args,{request,service=false,fetcher=fetch,env=process.env}={}) {
  const url=(env.SUPABASE_URL||env.VITE_SUPABASE_URL||'').replace(/\/$/,'');
  const key=service?env.SUPABASE_SERVICE_ROLE_KEY:(env.SUPABASE_ANON_KEY||env.VITE_SUPABASE_ANON_KEY);
  if(!url||!key||!service&&!request?.headers?.authorization)throw Object.assign(Error('Assistant credits are not configured. Please try again later.'),{status:503,code:'credits_unavailable',policy:true});
  for(let attempt=0;attempt<2;attempt++){
    try{
      const response=await fetcher(`${url}/rest/v1/rpc/${name}`,{method:'POST',headers:{apikey:key,Authorization:service?`Bearer ${key}`:request.headers.authorization,'Content-Type':'application/json'},body:JSON.stringify(args),signal:AbortSignal.timeout(8000)});
      if(!response.ok){await response.body?.cancel();throw Error('Credit service unavailable');}
      return await response.json();
    }catch(error){if(attempt)throw Object.assign(Error('Assistant credits could not be checked. Please try again shortly.'),{status:503,code:'credits_unavailable',policy:true});}
  }
}
export const creditSummary = (user,request) => creditRpc('assistant_credit_summary',{}, {request});
export function createCreditSession(user,request,{fetcher=fetch,env=process.env}={}) {
  const rpc=(name,args,service=true)=>creditRpc(name,args,{request,service,fetcher,env});
  return {
    async reserve(provider,model,body){
      const units=reserveUnits(provider,model,body),id=randomUUID();
      const value=await rpc('assistant_credit_reserve',{p_id:id,p_user:user.id,p_provider:provider,p_model:model,p_units:units,p_paid_units:provider==='openai'?units:0});
      if(!value?.allowed)throw Object.assign(Error(value?.reason||'Your Assistant credits are unavailable.'),{status:429,code:value?.code||'credits_exhausted',policy:true});
      if(value.id!==id)throw Object.assign(Error('Credit reservation was not verified.'),{status:503,code:'credits_unavailable',policy:true});
      let done=false;
      return {
        async settle(usage,{rejected=false}={}){
          if(done)return;done=true;
          const measured=rejected?0:usageUnits(provider,model,usage),actual=measured??units;
          try{await rpc('assistant_credit_settle',{p_id:id,p_units:actual,p_estimated:measured==null});}
          catch{console.warn('[assistant-credits] Settlement unavailable; the conservative reservation remains held.');}
        },
      };
    },
  };
}

// Observe every upstream attempt, including cancelled hedges and background jobs.
// Never trust usage numbers supplied by the browser.
export function meteredResponse(response,receipt) {
  const reader=response.body.getReader(),decoder=new TextDecoder();let pending='',usage=null,settled=false;
  const observe=bytes=>{
    pending+=decoder.decode(bytes,{stream:true});const lines=pending.split('\n');pending=lines.pop();
    for(const line of lines)if(line.startsWith('data:'))try{const event=JSON.parse(line.slice(5));if(event.usage)usage=event.usage;}catch{}
    if(pending.length>1_000_000)pending='';
  };
  const finish=async()=>{if(settled)return;settled=true;await receipt.settle(usage);};
  return new Response(new ReadableStream({
    async pull(controller){try{const {done,value}=await reader.read();if(done){observe(new TextEncoder().encode('\n'));await finish();controller.close();}else{observe(value);controller.enqueue(value);}}catch(error){await finish();controller.error(error);}},
    async cancel(reason){try{await reader.cancel(reason);}finally{await finish();}},
  }),{status:response.status,statusText:response.statusText,headers:response.headers});
}
