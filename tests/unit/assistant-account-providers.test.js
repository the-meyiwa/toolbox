// Legacy quota compatibility is tested separately from the credits ledger.
process.env.ASSISTANT_CREDITS_ENABLED = '0';
import test from 'node:test';
import assert from 'node:assert/strict';
process.env.SUPABASE_URL = 'https://account-policy.example.test';
process.env.SUPABASE_ANON_KEY = 'anon';
process.env.SUPABASE_SERVICE_ROLE_KEY = 'service';
for (const id of ['OPENAI','GEMINI','GROQ','OPENROUTER','DEEPSEEK']) process.env[id + '_API_KEY'] = 'offline-key';
const {handleAssistantGateway} = await import('../../server-assistant.js');
const {accountAssistantProviders, reserveProviderCall, reserveLegacyFreeCall} = await import('../../server-assistant-policy.js');
let email = 'meyigbenee@icloud.com', unavailable = false, legacy = false, blockOpenai = false, failOpenai = false;
let upstream = [], reservations = [];
globalThis.fetch = async (url, options = {}) => {
  const body = JSON.parse(options.body || '{}');
  if (String(url).endsWith('/auth/v1/user')) return Response.json({id:'00000000-0000-4000-8000-000000000001', email, email_confirmed_at:'2026-01-01'});
  if (String(url).endsWith('/my_assistant_access')) return legacy ? Response.json({}, {status:404}) : Response.json({owner:true, trusted:false, model:'gpt-4.1-nano'});
  if (String(url).endsWith('/assistant_reserve_provider')) { reservations.push(body.p_provider); return Response.json(!unavailable && !(blockOpenai && body.p_provider === 'openai')); }
  if (String(url).endsWith('/toolbox_assistant_quota')) return Response.json({allowed:true, reservationId:body.p_reservation_id, summary:{requestsUsed:1}});
  if (String(url).endsWith('/toolbox_assistant_quota_settle')) return Response.json(true);
  upstream.push({url:String(url), body});
  if (failOpenai && String(url).includes('api.openai.com')) return Response.json({error:{message:'Temporarily unavailable'}},{status:503});
  return new Response('data: {"choices":[{"delta":{"content":"Answer"}}]}\n\ndata: [DONE]\n\n', {headers:{'Content-Type':'text/event-stream'}});
};
let token = 0;
async function call(path, payload) {
  upstream = []; reservations = [];
  const req = {method:payload ? 'POST' : 'GET', headers:{authorization:`Bearer offline-${++token}`,host:'localhost'},socket:{remoteAddress:'127.0.0.1'},async *[Symbol.asyncIterator](){yield JSON.stringify(payload);}};
  let output = '', status;
  const res = {headersSent:false,on(){},off(){},writeHead(s){status=s;this.headersSent=true;},write(s){output+=s;return true;},end(s=''){output+=s;}};
  await handleAssistantGateway(req,res,new URL('http://localhost/api/assistant/v2/'+path));
  return {output,status};
}
const chat = extra => call('chat', {messages:[{role:'user',content:'hello'}],...extra});

test('owner diagnostics report restricted account configuration without exposing keys', async () => {
  const result = await call('status');
  assert.equal(result.status, 200);
  const data = JSON.parse(result.output);
  assert.deepEqual(data.accountProviders, ['openai', 'gemini']);
  assert.doesNotMatch(result.output, /offline-key|Bearer|service/);
});

test('account warm-up opens connections only to OpenAI and Gemini', async () => {
  assert.equal((await call('warm')).status,204);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(upstream.length,2);
  assert.ok(upstream.every(p => /generativelanguage.googleapis.com|api.openai.com/.test(p.url)));
});
test('restricted account uses only direct OpenAI/Gemini for every lane and stale provider preference', async () => {
  for (const mode of ['light','quick','fast','auto','reasoning']) {
    const result = await chat({mode,provider:'groq',preferredProvider:'gemini',model:'deepseek-chat',policy:{allowedProviders:['groq'],accountModels:{openai:'gpt-4.1-nano'}}});
    assert.match(result.output,/Answer/);
    assert.ok(upstream.length);
    assert.ok(upstream.every(p => /generativelanguage.googleapis.com|api.openai.com/.test(p.url)));
    assert.ok(upstream.every(p => !/lite|nano/.test(p.body.model)));
    assert.match(upstream[0].url,/api.openai.com/);
    assert.equal(upstream[0].body.model,'gpt-6-luna');
    assert.ok(reservations.every(id => ['openai','gemini'].includes(id)));
  }
  assert.match((await chat({provider:'openai',model:'gpt-4.1-nano'})).output,/Answer/);
  assert.equal(upstream[0].body.model,'gpt-6-luna', 'manual and shared model preferences cannot override the account model');
});
test('image requests prioritize OpenAI when they fit the existing paid payload limit', async () => {
  assert.match((await call('chat',{messages:[{role:'user',content:[{type:'text',text:'Describe this image'},{type:'image_url',image_url:{url:'data:image/png;base64,aGVsbG8='}}]}]})).output,/Answer/);
  assert.match(upstream[0].url,/api.openai.com/);
  assert.equal(upstream[0].body.model,'gpt-6-luna');
});
test('other owner accounts route automatically and ignore manual models and providers', async () => {
  email = 'meyigbenee@gmail.com';
  try {
    assert.match((await chat({mode:'quick'})).output,/Answer/);
    assert.match(upstream[0].url,/generativelanguage.googleapis.com/);
    assert.match((await chat({provider:'gemini'})).output,/Answer/);
    assert.notEqual(upstream[0].body.model,'deepseek-chat');
    assert.match(upstream[0].url,/generativelanguage.googleapis.com/);
  } finally { email = 'meyigbenee@icloud.com'; }
});
test('no account has model selection permission, including other owners', async () => {
  const restricted = JSON.parse((await call('providers')).output);
  assert.deepEqual(restricted.providers,[]);
  assert.equal(restricted.canSelect,false);
  assert.equal(restricted.available,true);
  email = 'meyigbenee@gmail.com';
  const owner = JSON.parse((await call('providers')).output);
  assert.equal(owner.providers.length,0);
  assert.equal(owner.canSelect,false);
  email = 'meyigbenee@icloud.com';
});
test('reservation guards reject other providers including legacy compatibility without network calls', async () => {
  const user = {id:'owner', email:' MEYIGBENEE@ICLOUD.COM '};
  assert.deepEqual(accountAssistantProviders(user),['openai','gemini']);
  assert.equal(accountAssistantProviders({email:'other@icloud.com'}),null);
  for (const id of ['groq','deepseek','openrouter']) {
    assert.equal(await reserveProviderCall(user,{},id),false);
    assert.equal(await reserveLegacyFreeCall(user,{},id,{owner:true}),false);
  }
});
test('account falls back only to Gemini 3.8 Flash after OpenAI is unavailable', async () => {
  blockOpenai = true;
  process.env.ASSISTANT_ALLOW_CROSS_PROVIDER_FALLBACK='0';
  assert.match((await chat({mode:'quick',provider:'groq'})).output,/Answer/);
  assert.ok(upstream.length);
  assert.ok(upstream.every(p => p.url.includes('generativelanguage.googleapis.com')));
  assert.equal(upstream[0].body.model,'gemini-3.8-flash');
  assert.equal(upstream[0].body.reasoning_effort,'low');
  assert.deepEqual(reservations,['openai','gemini']);
  blockOpenai = false;
  delete process.env.ASSISTANT_ALLOW_CROSS_PROVIDER_FALLBACK;
});
test('exhausted allowed providers fail closed instead of using another provider', async () => {
  unavailable = true;
  assert.match((await chat({provider:'openrouter'})).output,/provider_allowance_exhausted/);
  assert.equal(upstream.length,0);
  assert.ok(reservations.length);
  assert.ok(reservations.every(id => ['openai','gemini'].includes(id)));
  unavailable = false;
});
test('missing policy migration still limits compatibility routing to Gemini', async () => {
  legacy = true;
  assert.match((await chat({provider:'deepseek'})).output,/Answer/);
  assert.ok(upstream.every(p => p.url.includes('generativelanguage.googleapis.com')));
  assert.equal(upstream[0].body.model,'gemini-3.8-flash');
  legacy = false;
});
test('an upstream OpenAI failure falls through sequentially to the pinned Gemini model', async () => {
  failOpenai = true;
  try {
    assert.match((await chat({mode:'auto'})).output,/Answer/);
    assert.deepEqual(upstream.map(p=>p.body.model),['gpt-6-luna','gemini-3.8-flash']);
    assert.deepEqual(reservations,['openai','gemini']);
  } finally { failOpenai = false; }
});

test('Code Playground uses Gemini 3.8 Flash and restricts its fallback to OpenRouter', async()=>{
 const result=await chat({mode:'code',model:'gpt-4.1-nano'});assert.match(result.output,/Answer/);assert.equal(upstream[0].body.model,'gemini-3.8-flash');assert.deepEqual(accountAssistantProviders({email},'code'),['gemini','openrouter']);
});
test('Study uses GPT-6.1 Sol without function calls',async()=>{assert.match((await chat({mode:'study'})).output,/Answer/);assert.equal(upstream[0].body.model,'gpt-6.1-sol');assert.deepEqual(upstream[0].body.response_format,{type:'json_object'});assert.equal(upstream[0].body.reasoning_effort,'low');const invalid=await chat({mode:'study',tools:[{type:'function',function:{name:'test',parameters:{type:'object'}}}]});assert.equal(invalid.status,400);assert.equal(upstream.length,0);});
