import test from 'node:test';
import assert from 'node:assert/strict';
process.env.ASSISTANT_CREDITS_ENABLED='1';
process.env.SUPABASE_URL='https://gateway-credits.test';
process.env.SUPABASE_ANON_KEY='anon';process.env.SUPABASE_SERVICE_ROLE_KEY='service';
process.env.OPENAI_API_KEY='offline';process.env.GEMINI_API_KEY='offline';process.env.OPENROUTER_API_KEY='offline';
for(const key of ['GROQ_API_KEY','DEEPSEEK_API_KEY','ASSISTANT_OPENAI_MODEL','ASSISTANT_GEMINI_MODEL'])delete process.env[key];
const {handleAssistantGateway}=await import('../../server-assistant.js');
let calls=[],deny=false,rejectGemini=false,regular=false;
globalThis.fetch=async(url,options={})=>{
  const name=String(url),body=JSON.parse(options.body||'{}');calls.push({name,body,headers:options.headers});
  if(name.endsWith('/auth/v1/user'))return Response.json({id:'00000000-0000-4000-8000-000000000005',email:regular?'dailyreader@gmail.com':'meyigbenee@icloud.com',email_confirmed_at:'2026-01-01'});
  if(name.endsWith('/my_assistant_access'))return Response.json({owner:!regular,trusted:false,model:regular?null:'gpt-4.1-mini'});
  if(name.endsWith('/assistant_credit_reserve')){assert.equal(options.headers.Authorization,'Bearer service');return Response.json(deny?{allowed:false,code:'credits_exhausted'}:{allowed:true,id:body.p_id});}
  if(name.endsWith('/assistant_credit_settle'))return Response.json(true);
  assert.ok(!name.includes('assistant_reserve_provider')&&!name.includes('toolbox_assistant_quota'),'credits must not reserve message quotas');
  if(rejectGemini&&name.includes('googleapis'))return Response.json({error:{message:'unavailable'}},{status:400});
  return new Response('data: {"choices":[{"delta":{"content":"Test answer"}}]}\n\ndata: {"choices":[],"usage":{"prompt_tokens":100,"completion_tokens":20}}\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
};
async function chat(extra={}){
  calls=[];let output='',status;
  const body=JSON.stringify({messages:[{role:'user',content:'Explain this briefly'}],...extra});
  const req={method:'POST',headers:{host:'localhost',authorization:'Bearer offline-user'},socket:{remoteAddress:'127.0.0.1'},on(){},async *[Symbol.asyncIterator](){yield body;}};
  const res={headersSent:false,writeHead(code){status=code;this.headersSent=true;},write(chunk){output+=chunk;return true;},end(chunk){if(chunk)output+=chunk;},on(){}};
  await handleAssistantGateway(req,res,new URL('http://localhost/api/assistant/v2/chat'));
  return {status,output};
}
test('default credits meter general, Study, Playground and rejected fallback attempts',async()=>{
  for(const [mode,model] of [['auto','gpt-6-luna'],['study','gpt-6.1-sol'],['code','gemini-3.8-flash']]){
    const result=await chat({mode});assert.match(result.output,/Test answer/);
    const reservations=calls.filter(c=>c.name.endsWith('/assistant_credit_reserve'));
    assert.equal(reservations[0].body.p_model,model);
    const upstream=calls.findIndex(c=>c.body.messages&&c.body.model);
    assert.ok(upstream>calls.findIndex(c=>c.name.endsWith('/assistant_credit_reserve')));
    assert.ok(calls.some(c=>c.name.endsWith('/assistant_credit_settle')&&!c.body.p_estimated));
  }
  rejectGemini=true;const result=await chat({mode:'code'});assert.match(result.output,/Test answer/);
  assert.ok(calls.some(c=>c.name.endsWith('/assistant_credit_settle')&&c.body.p_units===0));
  assert.ok(calls.filter(c=>c.name.endsWith('/assistant_credit_reserve')).length>=2);
  rejectGemini=false;
});
test('regular visual requests can use the credit-metered Luna route with their image intact',async()=>{
 regular=true;rejectGemini=true;try{const result=await chat({mode:'quick',messages:[{role:'user',content:[{type:'text',text:'What is in this image?'},{type:'image_url',image_url:{url:'data:image/png;base64,eA=='}}]}]});assert.match(result.output,/Test answer/);const request=calls.find(c=>c.name.includes('api.openai.com'));assert.ok(request,'a guarded OpenAI request is available to regular accounts');assert.equal(request.body.reasoning_effort,'none');assert.ok(request.body.messages.some(m=>Array.isArray(m.content)&&m.content.some(p=>p.type==='image_url')));assert.ok(calls.some(c=>c.name.endsWith('/assistant_credit_reserve')));}finally{regular=false;rejectGemini=false;}
});

test('exhausted credits prevent every upstream model request',async()=>{
  deny=true;const result=await chat();assert.doesNotMatch(result.output,/Test answer/);
  assert.equal(calls.filter(c=>c.body.messages&&c.body.model).length,0);deny=false;
});
