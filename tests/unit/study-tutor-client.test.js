import test, { beforeEach } from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
setupDOMEnvironment();
const { requestLesson, lessonPreview } = await import('../../js/lib/study/tutor-client.js');
const { readTurn, GatewayError } = await import('../../js/lib/model-gateway.js');
const session = id => localStorage.setItem('toolbox_supabase_session', JSON.stringify({ id, email:'learner@example.com', token:'token' }));
beforeEach(() => session('learner'));
const answer=JSON.stringify({blocks:[{type:'text',text:'A familiar observation.'},{type:'question',text:'What did you notice?',kind:'experience'}]});
const stream = (text, complete=true) => new Response(`data: ${JSON.stringify({choices:[{delta:{content:text},...(complete?{finish_reason:'stop'}:{})}]})}\n\n${complete?'data: [DONE]\n\n':''}`,{headers:{'content-type':'text/event-stream'}});
const options = extra => ({history:[{role:'assistant',content:'What would you like to learn?'},{role:'user',content:'Biology'}],instruction:'Return JSON teaching blocks.',messageId:'stable-turn',...extra});

test('one structured Study request preserves authorized history, image and turn identity',async()=>{
 const requests=[];
 const result=await requestLesson(options({image:{type:'image/png',base64:'abc'}}),{openGateway:async body=>{requests.push(body);return stream(answer);},readTurn});
 assert.equal(requests.length,1);assert.equal(requests[0].mode,'study');assert.equal(requests[0].turnId,'stable-turn');assert.equal(requests[0].idempotencyKey,'stable-turn');
 assert.equal(requests[0].messages[2].content[1].image_url.url,'data:image/png;base64,abc');assert.equal(result.blocks.at(-1).type,'question');
});
test('a dropped partial stream recovers once with the same request, replacing the preview',async()=>{
 const requests=[],previews=[],statuses=[];
 const result=await requestLesson(options({onPreview:t=>previews.push(t),onStatus:t=>statuses.push(t)}),{openGateway:async body=>{requests.push(body);return stream(requests.length===1?'An interrupted answer':answer,requests.length!==1);},readTurn});
 assert.equal(requests.length,2);assert.deepEqual(requests[0],requests[1]);assert.ok(previews.includes(''));assert.ok(statuses.includes('Reconnecting…'));assert.match(result.text,/familiar observation/);
});
test('network failures have one bounded automatic retry',async()=>{
 let attempts=0;
 await assert.rejects(requestLesson(options(),{openGateway:async()=>{attempts++;throw new TypeError('Network unavailable');},readTurn}),/Network unavailable/);
 assert.equal(attempts,2);
});
test('authentication, permission and credit failures never cause another model attempt',async()=>{
 for(const status of [400,401,403,402,429]){let attempts=0;await assert.rejects(requestLesson(options(),{openGateway:async()=>{attempts++;throw new GatewayError('Denied',status);},readTurn}),/Denied/);assert.equal(attempts,1);}
});
test('provider and credit policy denials do not trigger a duplicate attempt even with a 503 status',async()=>{let attempts=0;await assert.rejects(requestLesson(options(),{openGateway:async()=>{attempts++;throw new GatewayError('No allowance',503,'provider_allowance_exhausted');},readTurn}),/No allowance/);assert.equal(attempts,1);});

test('a malformed completed document is reported without silently charging for regeneration',async()=>{
 let attempts=0;await assert.rejects(requestLesson(options(),{openGateway:async()=>{attempts++;return stream('{"blocks":[');},readTurn}),/could not be displayed/);assert.equal(attempts,1);
});
test('account changes during a stream cancel processing and prevent retry',async()=>{
 let attempts=0;await assert.rejects(requestLesson(options({onStatus:()=>session('someone-else')}),{openGateway:async()=>{attempts++;return stream(answer);},readTurn}),{name:'AbortError'});assert.equal(attempts,1);
});
test('Stop cancels a pending request without automatic retry',async()=>{
 const controller=new AbortController();let attempts=0;
 await assert.rejects(requestLesson(options({signal:controller.signal}),{openGateway:async()=>{attempts++;controller.abort();return stream(answer);},readTurn}),{name:'AbortError'});assert.equal(attempts,1);
});
test('previews expose only the first explanatory prose, never JSON, metadata or subsequent answers',()=>{
 assert.equal(lessonPreview('{"blocks":[{"type":"text","text":"A \\u03b2 cell'), 'A β cell');
 assert.equal(lessonPreview('{"blocks":[{"type":"text","text":"A partial \\u0'), 'A partial ');
 assert.equal(lessonPreview('{"blocks":[{"type":"anatomy","subject":"eye-section"}]}'), '');
 assert.equal(lessonPreview('{"blocks":[{"type":"question","text":"What do you think?"}]}'), '');
 assert.equal(lessonPreview('{"blocks":[{"type":"text","text":"What happens? Secret answer."}]}'), 'What happens?');
});
