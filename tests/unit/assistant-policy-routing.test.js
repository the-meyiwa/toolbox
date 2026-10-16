// Legacy quota compatibility is tested separately from the credits ledger.
process.env.ASSISTANT_CREDITS_ENABLED = '0';
import test from 'node:test';import assert from 'node:assert/strict';
process.env.SUPABASE_URL='https://policy.example.test';process.env.SUPABASE_ANON_KEY='anon';process.env.SUPABASE_SERVICE_ROLE_KEY='service';
process.env.OPENAI_API_KEY='offline-openai';process.env.OPENROUTER_API_KEY='offline-router';
for(const key of ['GROQ_API_KEY','GEMINI_API_KEY','DEEPSEEK_API_KEY'])delete process.env[key];
const {handleAssistantGateway}=await import('../../server-assistant.js');
let missingPolicy=false,legacyCount=0,owner=false,blockedRouter=false,blockedOpenai=false,upstream=[],reservations=[];
globalThis.fetch=async(url,opts={})=>{
 const body=JSON.parse(opts.body||'{}');
 if(String(url).endsWith('/auth/v1/user'))return Response.json({id:'00000000-0000-4000-8000-000000000001',email:owner?'meyigbenee@gmail.com':'ada@lovelace.dev',email_confirmed_at:'2026-01-01'});
 if(String(url).endsWith('/my_assistant_access'))return missingPolicy?Response.json({}, {status:404}):Response.json({owner,trusted:false,model:'gpt-4.1-mini'});
 if(String(url).endsWith('/assistant_reserve_provider')){assert.equal(opts.headers.Authorization,'Bearer service');reservations.push(body.p_provider);return Response.json(body.p_provider==='openrouter'?!blockedRouter:!blockedOpenai);}
 if(String(url).endsWith('/toolbox_assistant_quota'))return Response.json({allowed:true,reservationId:body.p_reservation_id,summary:{requestsUsed:++legacyCount}});
 if(String(url).endsWith('/toolbox_assistant_quota_settle'))return Response.json(true);
 upstream.push({url:String(url),body,bytes:Buffer.byteLength(opts.body,'utf8')});
 return new Response('data: {"choices":[{"delta":{"content":"Answer"}}]}\n\ndata: [DONE]\n\n',{headers:{'Content-Type':'text/event-stream'}});
};
async function chat(content,extra={}){
 upstream=[];reservations=[];
 const raw=JSON.stringify({messages:[{role:'user',content}],...extra});
 const req={method:'POST',headers:{authorization:'Bearer offline-auth',host:'localhost'},socket:{remoteAddress:'127.0.0.1'},async *[Symbol.asyncIterator](){yield raw;}};
 let output='';const res={headersSent:false,on(){},off(){},writeHead(){this.headersSent=true;},write(s){output+=s;return true;},end(s=''){output+=s;}};
 await handleAssistantGateway(req,res,new URL('http://localhost/api/assistant/v2/chat'));return output;
}
test('ordinary simple tasks use zero-price routing and ignore paid provider selection',async()=>{
 owner=false;blockedRouter=false;blockedOpenai=false;
 assert.match(await chat('Explain a chord',{provider:'openai',mode:'reasoning'}),/Answer/);
 assert.equal(upstream.length,1);assert.ok(upstream[0].url.includes('openrouter.ai'));
 assert.equal(upstream[0].body.model,'openrouter/free');assert.deepEqual(upstream[0].body.provider.max_price,{prompt:0,completion:0});
 assert.ok(!reservations.includes('openai'));
});
test('complex tasks can fall through an exhausted free provider to bounded OpenAI',async()=>{
 blockedRouter=true;
 assert.match(await chat('Debug this pipeline and implement the fix'),/Answer/);
 assert.equal(upstream.length,1);assert.ok(upstream[0].url.includes('api.openai.com'));
 assert.equal(upstream[0].body.model,'gpt-4.1-mini');assert.equal(upstream[0].body.max_completion_tokens,4096);assert.equal(upstream[0].body.max_tokens,undefined);assert.ok(upstream[0].bytes<=64000);
});
test('exhausted providers never receive an upstream request or leak quota/payment detail',async()=>{
 blockedOpenai=true;
 const output=await chat('Debug this pipeline and implement the fix');
 assert.equal(upstream.length,0);assert.match(output,/provider_allowance_exhausted/);assert.doesNotMatch(output,/402|quota|payment|No model provider/);
});
test('owner overrides are ignored and automatic paid fallback keeps its request limit',async()=>{
 owner=true;blockedOpenai=false;blockedRouter=false;
 assert.match(await chat('hello',{provider:'openai'}),/Answer/);assert.ok(upstream[0].url.includes('api.openai.com'));
 blockedRouter=true;
 const output=await chat('Debug '+'🎹'.repeat(20000),{provider:'openai'});
 assert.equal(upstream.length,0);assert.match(output,/request_size_limit|provider_allowance_exhausted/);
});

test('verified founder identity and birthday are server-injected and manual models are ignored',async()=>{
 owner=true;missingPolicy=false;blockedRouter=false;
 assert.match(await chat('Explain photosynthesis',{provider:'openai',model:'gpt-4.1-nano'}),/Answer/);
 assert.equal(upstream[0].body.model,'gpt-4.1-mini');
 assert.match(JSON.stringify(upstream[0].body.messages),/26 October 2007/);
 assert.match(upstream[0].body.messages[0].content,/founder and owner of Toolbox/);
 owner=false;assert.match(await chat('Explain photosynthesis',{provider:'openai',model:'gpt-4.1-nano'}),/Answer/);
 assert.ok(upstream[0].url.includes('openrouter.ai'));assert.doesNotMatch(JSON.stringify(upstream[0].body.messages),/Verified account context/);
});
test('missing new policy RPC preserves general quotas and bounds compatibility attempts',async()=>{
 owner=false;missingPolicy=true;legacyCount=0;
 assert.match(await chat('Explain photosynthesis'),/Answer/);assert.equal(legacyCount,2);assert.equal(upstream.length,1);
 await chat('Explain gravity');assert.equal(legacyCount,4);
 const blocked=await chat('Explain tides');assert.equal(upstream.length,0);assert.match(blocked,/provider_allowance_exhausted/);
 owner=true;assert.match(await chat('Explain tides',{provider:'openrouter'}),/Answer/);assert.equal(upstream.length,1);
 assert.match(upstream[0].body.messages[0].content,/founder/);missingPolicy=false;
});

 test('Study receives its tutoring context without unrelated global identity or birthday instructions',async()=>{
  owner=true;blockedOpenai=false;blockedRouter=false;missingPolicy=false;
  assert.match(await chat('Study this course',{mode:'study',messages:[{role:'system',content:'Authorized course and learner evidence.'},{role:'user',content:'Study this course'}]}),/Answer/);
  assert.equal(upstream.length,1);assert.equal(upstream[0].body.response_format.type,'json_object');
  assert.equal(upstream[0].body.messages[0].content,'Authorized course and learner evidence.');
  assert.doesNotMatch(JSON.stringify(upstream[0].body.messages),/founder|birthday|Flutterwave/);
 });
