import test from 'node:test';
import assert from 'node:assert/strict';
import {parseClock, defaultState, trimmed, planEdit, planExport, outputLength, previewGain, isUnchanged} from '../../js/lib/media/edit-plan.js';
test('time fields accept clock and decimal values without accepting junk',()=>{
 assert.equal(parseClock('1:05.3'),65.3); assert.equal(parseClock('1:02:03'),3723); assert.equal(parseClock('0,5'),.5);
 for(const v of ['', 'hello','-1','1.2.3']) assert.equal(parseClock(v),null);
});
test('trim ranges stay inside the source, including short and invalid inputs',()=>{
 assert.deepEqual(trimmed({start:20,end:3},10),{start:9.9,end:10});
 assert.deepEqual(trimmed({start:0,end:'bad'},.04),{start:0,end:.04});
 assert.equal(isUnchanged('audio',{...defaultState('audio'),end:5},null),false);
});
test('combined audio edits preserve the source format and calculate output duration',()=>{
 const state={...defaultState('audio'),start:2,end:8,speed:2,volume:150,fadeOut:1};
 const p=planEdit('audio','speech.wav',state,{duration:12,size:96000});
 assert.equal(p.output,'out.wav'); assert.equal(outputLength(state,12),3);
 assert.ok(p.args.includes('volume=1.5,atempo=2')||p.args.some(a=>a.includes('volume=1.5')&&a.includes('atempo=2')));
 assert.ok(p.args.includes('6')); assert.ok(!p.args.includes('-b:a'));
});
test('video trim copies streams while exact cuts and speed changes encode',()=>{
 const s={...defaultState('video'),start:2,end:8};
 assert.ok(planEdit('video','clip.webm',s,{duration:12}).args.includes('copy'));
 const p=planEdit('video','clip.webm',{...s,exact:true,speed:.5},{duration:12});
 assert.ok(p.args.includes('libvpx-vp9')); assert.ok(p.args.some(a=>a.includes('setpts=PTS/0.5')));
});
test('GIF defaults to five seconds and conversion retains chosen edits',()=>{
 const s=defaultState('audio'); const p=planExport('gif','video','clip.webm',defaultState('video'),{}, {duration:12});
 assert.equal(p.length,5); assert.equal(p.name,'clip.gif');
 const c=planExport('convert','audio','speech.wav',{...s,start:2,end:8,volume:50},{format:'mp3'},{duration:12});
 assert.equal(c.name,'speech.mp3'); assert.ok(c.args.some(a=>a.includes('volume=0.5')));
});
test('preview gain follows trim-relative fades and mute',()=>{
 const s={...defaultState('audio'),start:2,end:8,volume:150,fadeIn:2,fadeOut:2};
 assert.equal(previewGain(3,s,12),.75); assert.equal(previewGain(7,s,12),.75);
 assert.equal(previewGain(3,{...s,mute:true},12),0);
});
