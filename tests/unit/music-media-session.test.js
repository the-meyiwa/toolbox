import test from 'node:test';
import assert from 'node:assert/strict';
import { installMediaSession, preparePlaybackSession } from '../../js/lib/music/media-session.js';

test('one media session follows confirmed playback and routes lock-screen controls through the shared player', async () => {
  const handlers=new Map(),controls=[],positions=[];let listener,now=0;
  let state={provider:'preview',playing:true,item:{id:'track',title:'Song',artist:'Artist',album:'Album',artwork:'https://example.test/art.jpg'},duration:30000,position:5000};
  const service={now:()=>state,onChange:fn=>{listener=fn;return()=>{listener=null;};},control:async(...args)=>controls.push(args)};
  let metadataCount=0;class Metadata{constructor(value){Object.assign(this,value);metadataCount++;}}
  const nav={audioSession:{type:'auto'},mediaSession:{setActionHandler:(name,fn)=>handlers.set(name,fn),setPositionState:value=>positions.push(value)}};
  const dispose=installMediaSession(service,{nav,Metadata,now:()=>now});
  assert.equal(nav.mediaSession.metadata.title,'Song');assert.equal(nav.mediaSession.playbackState,'playing');assert.equal(positions[0].position,5);
  listener(state);assert.equal(metadataCount,1);assert.equal(positions.length,1,'position updates are throttled without a background timer');
  handlers.get('pause')();handlers.get('play')();handlers.get('nexttrack')();handlers.get('previoustrack')();handlers.get('seekto')({seekTime:12});handlers.get('seekforward')({seekOffset:40});handlers.get('seekbackward')({seekOffset:40});
  await Promise.resolve();assert.deepEqual(controls,[['pause',undefined],['resume',undefined],['next',undefined],['previous',undefined],['seek',12],['seek',30],['seek',0]]);assert.equal(nav.audioSession.type,'playback');
  now=2000;state={...state,playing:false,position:12000};listener(state);assert.equal(nav.mediaSession.playbackState,'paused');assert.equal(positions.at(-1).position,12);
  state={...state,item:{...state.item,id:'next',title:'Next song'},position:0,duration:60000};listener(state);assert.equal(nav.mediaSession.metadata.title,'Next song');assert.equal(positions.at(-1).position,0,'a new track immediately replaces the previous seek position');
  const oldPlay=handlers.get('play');state={provider:null,item:null,playing:false};listener(state);assert.equal(nav.mediaSession.metadata,null);assert.equal(nav.mediaSession.playbackState,'none');assert.ok([...handlers.values()].every(fn=>fn===null));oldPlay();assert.equal(controls.length,7,'stale controls cannot operate after account/player reset');
  dispose();assert.equal(listener,null);
});

test('unsupported APIs and YouTube restrictions preserve provider playback', () => {
  preparePlaybackSession({});preparePlaybackSession({audioSession:{set type(_value){throw Error('Unsupported');}}});
  assert.equal(typeof installMediaSession({}, {nav:{}}),'function');
  let listener;const session={metadata:'provider metadata',setActionHandler:()=>{throw Error('Unsupported action');}};
  const service={now:()=>({provider:'youtube',item:{title:'Video'}}),onChange:fn=>{listener=fn;return()=>{};},control:()=>{throw Error('Must not control hidden YouTube playback');}};
  const dispose=installMediaSession(service,{nav:{mediaSession:session}});assert.equal(session.metadata,'provider metadata');
  listener({provider:'spotify',item:{title:'Song'},duration:NaN,position:NaN});assert.equal(session.playbackState,'paused');dispose();
});

test('unknown/new duration clears stale system timing and corrected duration updates immediately', () => {
  const positions=[],handlers=new Map();let listener;
  let state={provider:'spotify',playing:true,item:{id:'one',title:'Song'},duration:180000,position:60000};
  const service={now:()=>state,onChange:fn=>{listener=fn;return()=>{};},control:()=>{}};
  const dispose=installMediaSession(service,{nav:{mediaSession:{setActionHandler:(key,fn)=>handlers.set(key,fn),setPositionState:value=>positions.push(value)}},Metadata:class{},now:()=>0});
  assert.equal(positions.at(-1).duration,180);
  state={...state,duration:0,position:0};listener(state);assert.equal(positions.at(-1),undefined);
  state={...state,duration:240000,position:1000};listener(state);assert.deepEqual(positions.at(-1),{duration:240,position:1,playbackRate:1});
  state={...state,playing:false,position:2000};listener(state);assert.equal(positions.at(-1).position,2);
  dispose();
});
