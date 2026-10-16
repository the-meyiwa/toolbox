import { randomUUID } from 'node:crypto';
import { creditRpc } from './server-assistant-credits.js';
import { accountAssistantProviders } from './server-assistant-policy.js';

// No image charges are enabled by merely having an OpenAI chat key. Operators must
// configure approved image rates and a conservative reservation for fixed low-quality output.
export function studyImageConfiguration(env=process.env){
 const textRate=Number(env.STUDY_IMAGE_TEXT_NANO_USD_PER_TOKEN),outputRate=Number(env.STUDY_IMAGE_OUTPUT_NANO_USD_PER_TOKEN),reservation=Number(env.STUDY_IMAGE_RESERVATION_NANO_USD);
 const rates=[textRate,outputRate,reservation].every(n=>Number.isSafeInteger(n)&&n>0&&n<=1e10);
 return {available:env.STUDY_IMAGE_ENABLED==='1'&&!!env.OPENAI_API_KEY&&!!env.SUPABASE_SERVICE_ROLE_KEY&&!!(env.SUPABASE_URL||env.VITE_SUPABASE_URL)&&!!(env.SUPABASE_ANON_KEY||env.VITE_SUPABASE_ANON_KEY)&&env.ASSISTANT_CREDITS_ENABLED!=='0'&&rates&&reservation>=10240*textRate+4096*outputRate,textRate,outputRate,reservation};
}
export async function generateStudyImage({prompt,user,request,signal,fetcher=fetch,env=process.env}){
 const config=studyImageConfiguration(env);
 if(!config.available)throw Object.assign(Error('Educational image generation is not configured. Structured lesson visuals remain available.'),{status:503});
 if(typeof prompt!=='string'||!prompt.trim()||prompt.length>1800)throw Object.assign(Error('Use a short educational illustration request.'),{status:400});
 const allowed=accountAssistantProviders(user,'study');if(allowed&&!allowed.includes('openai'))throw Object.assign(Error('This image provider is unavailable for this account.'),{status:403});
 const rpc=(name,args,service=false)=>creditRpc(name,args,{request,service,fetcher,env});
 const access=await rpc('study_access',{});if(access?.authorized!==true)throw Object.assign(Error('Study access is required.'),{status:403});
 const instruction='Create an accurate educational illustration, using clear readable labels only where needed. Do not invent anatomical structures, imply diagnostic reliability, or include personal identifying details. The image is illustrative and must be checked for errors. Subject: '+prompt;
 // Text UTF-8 bytes bound token count conservatively. 4096 image-output tokens
 // provide a conservative envelope for this one fixed low-quality square image.
 const ceiling=(Buffer.byteLength(instruction,'utf8')+1024)*config.textRate+4096*config.outputRate;
 if(ceiling>config.reservation)throw Object.assign(Error('The configured image reservation is too small for its approved rates.'),{status:503});
 const receipt=randomUUID();const reserved=await rpc('assistant_credit_reserve',{p_id:receipt,p_user:user.id,p_provider:'openai',p_model:'gpt-image-1',p_units:config.reservation,p_paid_units:config.reservation},true);
 if(!reserved?.allowed||reserved.id!==receipt)throw Object.assign(Error(reserved?.reason||'Image credits are unavailable.'),{status:429});
 let actual=config.reservation,estimated=true;
 try{
  const response=await fetcher('https://api.openai.com/v1/images/generations',{method:'POST',headers:{Authorization:`Bearer ${env.OPENAI_API_KEY}`,'Content-Type':'application/json'},signal,body:JSON.stringify({model:'gpt-image-1',prompt:instruction,n:1,size:'1024x1024',quality:'low',output_format:'png'})});
  if(!response.ok){if(response.status>=400&&response.status<500){actual=0;estimated=false;}throw Object.assign(Error('The illustration service could not create this image. Your lesson is saved.'),{status:503});}
  const raw=await response.text();if(raw.length>12_000_000)throw Error('The generated image is too large.');const data=JSON.parse(raw),image=data.data?.[0]?.b64_json;
  const input=Number(data.usage?.input_tokens),output=Number(data.usage?.output_tokens);
  if([input,output].every(n=>Number.isSafeInteger(n)&&n>=0&&n<=1e7)){actual=input*config.textRate+output*config.outputRate;estimated=false;}
  if(typeof image!=='string'||image.length>10_000_000||!/^iVBORw0KGgo[A-Za-z0-9+/=]+$/.test(image))throw Error('The service did not return a valid PNG illustration.');
  return {image:`data:image/png;base64,${image}`,generated:true,provider:'OpenAI',model:'gpt-image-1',notice:'AI-generated educational image. Check labels and scientific details; not a verified or diagnostic reference.'};
 }finally{await rpc('assistant_credit_settle',{p_id:receipt,p_units:actual,p_estimated:estimated},true).catch(()=>{});}
}
export async function handleStudyImage(request,response,user,{fetcher=fetch,env=process.env}={}){
 const send=(status,data)=>{if(!response.destroyed){response.writeHead(status,{'Content-Type':'application/json','Cache-Control':'no-store'});response.end(JSON.stringify(data));}return true;};
 if(!user)return send(401,{error:'Sign in to use Study illustrations.'});
 if(request.method==='GET'){try{const access=await creditRpc('study_access',{}, {request,fetcher,env});if(access?.authorized!==true)return send(403,{error:'Study access is required.'});return send(200,{available:studyImageConfiguration(env).available});}catch{return send(503,{error:'Study access could not be checked.'});}}
 if(request.method!=='POST')return send(405,{error:'Use a supported image request.'});
 const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),100000),close=()=>controller.abort();response.on?.('close',close);
 try{let raw='';for await(const chunk of request){raw+=chunk;if(raw.length>5000)return send(413,{error:'That image request is too large.'});}let input;try{input=JSON.parse(raw);}catch{return send(400,{error:'Invalid illustration request.'});}return send(200,await generateStudyImage({prompt:input.prompt,user,request,signal:controller.signal,fetcher,env}));}
 catch(error){return send(error.status||503,{error:error.name==='AbortError'?'Image creation stopped. Please check before retrying.':error.message||'The image could not be created.'});}
 finally{clearTimeout(timer);response.off?.('close',close);}
}
