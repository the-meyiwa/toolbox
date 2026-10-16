import test from 'node:test';
import assert from 'node:assert/strict';
import { generateStudyImage, studyImageConfiguration } from '../../server-study-images.js';
const env={STUDY_IMAGE_ENABLED:'1',OPENAI_API_KEY:'fixture-key',SUPABASE_URL:'https://fixture.supabase.co',SUPABASE_ANON_KEY:'fixture',SUPABASE_SERVICE_ROLE_KEY:'fixture-service',STUDY_IMAGE_TEXT_NANO_USD_PER_TOKEN:'10',STUDY_IMAGE_OUTPUT_NANO_USD_PER_TOKEN:'100',STUDY_IMAGE_RESERVATION_NANO_USD:'10000000'};
const png='iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mP8/x8AAwMCAO+ip1sAAAAASUVORK5CYII=';
const request={headers:{authorization:'Bearer fixture'}},user={id:'image-user',email:'learner@actual.dev'};
function harness({authorized=true,allowed=true,status=200,usage={input_tokens:10,output_tokens:20}}={}){const calls=[];return {calls,fetcher:async(url,init)=>{const body=JSON.parse(init.body||'{}');calls.push({url,body});if(url.endsWith('/study_access'))return Response.json({authorized});if(url.endsWith('/assistant_credit_reserve'))return Response.json({allowed,id:body.p_id,reason:'No credits'});if(url.endsWith('/assistant_credit_settle'))return Response.json(true);if(url.includes('/images/generations'))return status===200?Response.json({data:[{b64_json:png}],usage}):Response.json({error:'Failure'},{status});throw Error('Unexpected endpoint');}};}
test('image service is off unless explicitly configured with approved rates and a reservation',async()=>{
 assert.equal(studyImageConfiguration({OPENAI_API_KEY:'key'}).available,false);
 const h=harness();await assert.rejects(generateStudyImage({prompt:'A cell',user,request,env:{...env,STUDY_IMAGE_ENABLED:'0'},fetcher:h.fetcher}),/not configured/);assert.equal(h.calls.length,0);
});
test('Study authorization and atomic user/application credits precede any paid image request',async()=>{
 for(const setup of [{authorized:false},{allowed:false}]){const h=harness(setup);await assert.rejects(generateStudyImage({prompt:'A labelled cell',user,request,env,fetcher:h.fetcher}));assert.equal(h.calls.some(c=>c.url.includes('/images/generations')),false);}
});
test('fixed low-quality image requests settle trusted upstream usage with server-configured rates',async()=>{
 const h=harness();const result=await generateStudyImage({prompt:'An educational plant cell',user,request,env,fetcher:h.fetcher});assert.match(result.image,/^data:image\/png;base64,/);
 assert.ok(h.calls.findIndex(c=>c.url.endsWith('/assistant_credit_reserve'))<h.calls.findIndex(c=>c.url.includes('/images/generations')));
 const upstream=h.calls.find(c=>c.url.includes('/images/generations'));assert.equal(upstream.body.n,1);assert.equal(upstream.body.quality,'low');
 const settle=h.calls.find(c=>c.url.endsWith('/assistant_credit_settle')).body;assert.equal(settle.p_units,2100);assert.equal(settle.p_estimated,false);
});
test('ambiguous upstream failures retain conservative charges while explicit rejections refund',async()=>{
 for(const status of [400,503]){const h=harness({status});await assert.rejects(generateStudyImage({prompt:'A cell',user,request,env,fetcher:h.fetcher}));const settle=h.calls.find(c=>c.url.endsWith('/assistant_credit_settle')).body;assert.equal(settle.p_units,status===400?0:10000000);assert.equal(settle.p_estimated,status!==400);assert.equal(h.calls.filter(c=>c.url.includes('/images/generations')).length,1);}
});
