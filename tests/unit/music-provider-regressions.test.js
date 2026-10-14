import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
setupDOMEnvironment();
const { createSpotify } = await import('../../js/lib/music/spotify.js');
const { createYouTube } = await import('../../js/lib/music/youtube.js');
const { writeStored } = await import('../../js/lib/music/util.js');
const { installMediaSession } = await import('../../js/lib/music/media-session.js');
const { paletteText, conicArtworkColor } = await import('../../js/lib/music/artwork-colors.js');

test('moving artwork selects dark ink on light fields and light ink on dark fields', () => {
  assert.equal(paletteText([[240,240,240]]).color, '#111');
  assert.equal(paletteText([[10,10,10]]).color, '#fff');
  const colors = [[0,0,0],[255,255,255],[0,0,0]];
  const point = angle => [Math.sin(angle*Math.PI/180)*100, -Math.cos(angle*Math.PI/180)*100];
  assert.equal(paletteText([conicArtworkColor(colors,...point(80))]).color, '#111');
  assert.equal(paletteText([conicArtworkColor(colors,...point(140))]).color, '#fff');
  assert.equal(paletteText([conicArtworkColor(colors,...point(140),Math.PI/3)]).color, '#111');
});

test('YouTube playlist reads include subsequent pages and stop a repeated page token', async () => {
  const calls = [];
  const yt = createYouTube({ fetcher: async url => {
    const token = new URL(url,'http://fixture.test').searchParams.get('pageToken'); calls.push(token);
    return Response.json({success:true,items:[{provider:'youtube',kind:'track',id:token?'second':'first'}],nextPageToken:'next'});
  } });
  const tracks = await yt.tracks({kind:'playlist',id:'PLexample12345'});
  assert.deepEqual(tracks.map(item=>item.id),['first','second']);
  assert.deepEqual(calls,[null,'next']);
});

test('Spotify SDK cannot overwrite Toolbox media durations with millisecond values', async () => {
  writeStored('spotify',{access_token:'fixture',expires_at:Date.now()+3600000});
  const previous = window.Spotify, positions = []; let player;
  const nav = {mediaSession:{setActionHandler(){},setPositionState(value){positions.push(value);}}};
  class Player {
    constructor(options){this.options=options;this.listeners=new Map();player=this;}
    addListener(name,callback){if(!this.listeners.has(name))this.listeners.set(name,[]);this.listeners.get(name).push(callback);}
    connect(){queueMicrotask(()=>this.listeners.get('ready').forEach(callback=>callback({device_id:'fixture-player'})));return Promise.resolve(true);}
    disconnect(){}
    send(state){this.listeners.get('player_state_changed').forEach(callback=>callback(state));if(this.options.enableMediaSession)nav.mediaSession.setPositionState({duration:state.duration,position:state.position});}
  }
  window.Spotify={Player};
  const spotify=createSpotify({fetcher:async()=>Response.json({id:'fixture-owner',product:'premium'})});
  const service={now:()=>({provider:'spotify',...spotify.state()}),onChange:callback=>spotify.onChange(state=>callback({provider:'spotify',...state})),control:spotify.control};
  class Metadata { constructor(value){Object.assign(this,value);} }
  const dispose=installMediaSession(service,{nav,Metadata});
  try {
    await spotify.prepare();
    player.send({paused:false,position:30000,duration:180000,track_window:{current_track:{id:'fixture-song',name:'Three-minute song',duration_ms:180000}}});
    assert.equal(player.options.enableMediaSession,false);
    assert.deepEqual(positions.at(-1),{duration:180,position:30,playbackRate:1});
    player.send({paused:false,position:0,duration:240000,track_window:{current_track:{id:'next-song',name:'Four-minute song',duration_ms:240000}}});
    assert.equal(positions.at(-1).duration,240);
  } finally {dispose();spotify.reset();window.Spotify=previous;writeStored('spotify',null);}
});
