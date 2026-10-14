import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
setupDOMEnvironment();
const {createSpotify}=await import('../../js/lib/music/spotify.js');
const {writeStored}=await import('../../js/lib/music/util.js');
const events=[],players=[];let mode='ready';
class Player {
  constructor(options){this.options=options;this.listeners=new Map();players.push(this);}
  addListener(name,fn){const list=this.listeners.get(name)||[];list.push(fn);this.listeners.set(name,list);}
  emit(name,value){for(const fn of this.listeners.get(name)||[])fn(value);}
  async connect(){events.push('connect');if(mode==='fail')return false;if(mode==='ready')this.emit('ready',{device_id:'browser-id'});return true;}
  disconnect(){this.disconnected=true;}
  activateElement(){events.push('activate');}
  async pause(){events.push('pause');}
  async resume(){events.push('resume');}
}
window.Spotify={Player};
Object.defineProperty(navigator,'userAgent',{value:'Mozilla/5.0 (iPhone; CPU iPhone OS 18_0 like Mac OS X)',configurable:true});
const track={provider:'spotify',kind:'track',id:'song123',uri:'spotify:track:song123',title:'Song'};
function fixture(){writeStored('spotify',{access_token:'test-only',expires_at:Date.now()+3600000,scope:'user-library-read user-library-modify'});return createSpotify({getConfig:async()=>({spotify:{clientId:'fixture'}}),fetcher:async(url,options)=>{
  events.push(new URL(url).pathname);
  if(url.endsWith('/me'))return Response.json({display_name:'Fixture',product:'premium'});
  if(url.includes('/devices'))return Response.json({devices:[{id:'phone',name:'Phone',is_restricted:false}]});
  if(url.includes('/library/contains'))return Response.json([true]);
  if(url.endsWith('/me/player') && !options?.method)return Response.json({device:{id:'phone',name:'Phone'},is_playing:true,item:{id:'song123',name:'Song',type:'track'},progress_ms:100});
  return new Response(null,{status:204});
}});}
test('mobile uses the SDK, activates before requests, and waits for playback confirmation',async()=>{
  mode='ready';events.length=0;const spotify=fixture();await spotify.prepare();const player=players.at(-1);
  assert.equal(player.options.enableMediaSession,false,'Toolbox owns Media Session timing in seconds');
  events.length=0;await spotify.play(track);assert.equal(events[0],'activate');assert.equal(spotify.state().playing,false);
  player.emit('player_state_changed',{paused:false,position:100,duration:1000,track_window:{current_track:{id:'song123',name:'Song'}}});assert.equal(spotify.state().playing,true);
  player.emit('autoplay_failed');assert.equal(spotify.state().playing,false);assert.match(spotify.state().error,/Tap Play/);
  events.length=0;await spotify.control('resume');assert.deepEqual(events,['activate','resume']);spotify.reset();
});
test('a transient SDK failure remains retryable and an external device is explicit',async()=>{
  mode='fail';const spotify=fixture();await spotify.prepare();
  await assert.rejects(spotify.play(track),error=>error.code==='browser_unavailable');
  mode='ready';await spotify.prepare();assert.equal(players.at(-1).disconnected,undefined);
  await spotify.chooseDevice('phone');events.length=0;await spotify.control('resume');assert.ok(events.includes('/v1/me/player/play'));assert.ok(!events.includes('resume'));
  spotify.reset();
});
test('reset discards late SDK state from the previous account',async()=>{
  mode='ready';const spotify=fixture();await spotify.prepare();const old=players.at(-1);spotify.reset();await spotify.prepare();
  old.emit('player_state_changed',{paused:false,position:500,duration:1000,track_window:{current_track:{id:'old',name:'Old private track'}}});
  assert.equal(spotify.state().item,null);assert.equal(spotify.state().playing,false);spotify.reset();
});
