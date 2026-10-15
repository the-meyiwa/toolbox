// Legacy quota compatibility is tested separately from the credits ledger.
process.env.ASSISTANT_CREDITS_ENABLED = '0';
import test from 'node:test';
import assert from 'node:assert/strict';
import {startAssistantProviderStream,providerStartupTimeout} from '../../server-assistant.js';

const candidate=model=>({provider:{id:'openai',label:'OpenAI',url:'https://api.openai.com/v1/chat/completions',key:()=> 'offline-key'},model});
const sse=text=>new Response(`data: ${JSON.stringify({choices:[{delta:{content:text}}]})}\n\ndata: [DONE]\n\n`);
test('visual startup deadlines fail over sooner without truncating explicit deep work',()=>{
  const messages=[{role:'user',content:[{type:'image_url',image_url:{url:'data:image/png;base64,eA=='}}]}];
  assert.equal(providerStartupTimeout({mode:'quick',messages}),12000);
  assert.equal(providerStartupTimeout({mode:'auto',messages}),18000);
  assert.equal(providerStartupTimeout({mode:'reasoning',messages}),90000);
  assert.equal(providerStartupTimeout({mode:'auto',messages:[{role:'user',content:'hi'}]}),40000);
});
test('Luna quick visual answers do not wait for hidden reasoning',async()=>{
  const original=globalThis.fetch;let body;
  globalThis.fetch=async(_url,options)=>{body=JSON.parse(options.body);return sse('A heading');};
  try{const result=await startAssistantProviderStream(candidate('gpt-6-luna'),{mode:'quick',messages:[{role:'user',content:[{type:'image_url',image_url:{url:'data:image/png;base64,eA=='}}]}]},new AbortController().signal,1000);assert.equal(body.reasoning_effort,'none');await result.reader.cancel();}finally{globalThis.fetch=original;}
});

test('GPT-5 mini greetings leave room for visible text and use minimal reasoning',async()=>{
  const original=globalThis.fetch; let body;
  globalThis.fetch=async(_url,options)=>{
    body=JSON.parse(options.body);
    // Reproduce a provider exhausting the tiny cap on its default reasoning.
    return body.reasoning_effort==='minimal' && body.max_completion_tokens>=1024 ? sse('Hello!') : sse('');
  };
  try {
    const reply=await startAssistantProviderStream(candidate('gpt-5-mini'),{messages:[{role:'user',content:'hello'}],mode:'light'},new AbortController().signal,1000);
    assert.equal(body.max_tokens,undefined);
    assert.equal(body.reasoning_effort,'minimal');
    assert.match(new TextDecoder().decode(reply.held[0]),/Hello!/);
    await reply.reader.cancel();
  } finally {globalThis.fetch=original;}
});

test('GPT-4.1 requests do not send the unsupported reasoning_effort parameter',async()=>{
  const original=globalThis.fetch; const requests=[];
  globalThis.fetch=async(_url,options)=>{
    const body=JSON.parse(options.body);requests.push(body);
    if(body.reasoning_effort!==undefined) return Response.json({error:{message:'Unsupported parameter: reasoning_effort'}},{status:400});
    return sse('Answer');
  };
  try {
    for(const model of ['gpt-4.1-mini','gpt-4.1-nano']) {
      const reply=await startAssistantProviderStream(candidate(model),{messages:[{role:'user',content:'Explain gravity'}],mode:'auto'},new AbortController().signal,1000);
      await reply.reader.cancel();
    }
    assert.equal(requests.length,2,'no unnecessary billable schema retries');
    assert.ok(requests.every(r=>r.reasoning_effort===undefined && r.max_completion_tokens===4096));
  } finally {globalThis.fetch=original;}
});

test('OpenAI error codes and request IDs survive for diagnosis without exposing upstream text',async()=>{
  const original=globalThis.fetch;
  globalThis.fetch=async()=>Response.json({error:{code:'insufficient_quota',message:'Sensitive upstream detail'}},{status:429,headers:{'x-request-id':'req_offline_123'}});
  try {
    await assert.rejects(startAssistantProviderStream(candidate('gpt-5-mini'),{messages:[{role:'user',content:'hello'}],mode:'light'},new AbortController().signal,1000),err=>{
      assert.equal(err.provider,'openai');assert.equal(err.status,429);
      assert.equal(err.code,'insufficient_quota');assert.equal(err.requestId,'req_offline_123');return true;
    });
  } finally {globalThis.fetch=original;}
});
