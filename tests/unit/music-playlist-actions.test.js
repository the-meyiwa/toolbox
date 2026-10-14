import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
setupDOMEnvironment();
const { createSpotify } = await import('../../js/lib/music/spotify.js');
const { createYouTube } = await import('../../js/lib/music/youtube.js');
const { createMusicService } = await import('../../js/lib/music/service.js');
const { writeStored } = await import('../../js/lib/music/util.js');

test('Spotify lists editable playlists and adds exactly the captured song URI', async () => {
  writeStored('spotify', { access_token: 'test', expires_at: Date.now()+3600000, scope: 'playlist-modify-private playlist-modify-public' });
  const calls=[];
  const sp=createSpotify({fetcher:async(url,options)=>{
    calls.push({url:String(url),options});
    if(new URL(url).pathname==='/v1/me')return Response.json({id:'owner',product:'premium'});
    if(new URL(url).pathname==='/v1/me/playlists')return Response.json({items:[
      {id:'mine',type:'playlist',name:'My playlist',owner:{id:'owner'}},
      {id:'shared',type:'playlist',name:'Shared',owner:{id:'other'},collaborative:true},
      {id:'followed',type:'playlist',name:'Followed',owner:{id:'other'}},
    ]});
    return Response.json({snapshot_id:'revision'});
  }});
  try{
    const lists=await sp.editablePlaylists();assert.deepEqual(lists.map(i=>i.id),['mine','shared']);
    const song={provider:'spotify',kind:'track',id:'original'};
    await sp.addToPlaylist(song,lists[0]);
    assert.equal(calls.at(-1).url,'https://api.spotify.com/v1/playlists/mine/items');
    assert.equal(calls.at(-1).options.method,'POST');
    assert.deepEqual(JSON.parse(calls.at(-1).options.body),{uris:['spotify:track:original']});
    await assert.rejects(sp.addToPlaylist({...song,id:'bad/id'},lists[0]),/Choose/);
    writeStored('spotify',{access_token:'test',expires_at:Date.now()+3600000,scope:'playlist-read-private'});
    await assert.rejects(sp.addToPlaylist(song,lists[0]),/Reconnect/);
    assert.equal(calls.length,3);
  }finally{writeStored('spotify',null);}
});

test('An old playlist picker cannot write after account changes or a service reset', async () => {
  let account='one',writes=0;
  const p={status:async()=>({connected:true}),onChange(){},state:()=>({}),editablePlaylists:async()=>[{provider:'spotify',kind:'playlist',id:'mine'}],addToPlaylist:async()=>{writes++;}};
  const svc=createMusicService({providers:{spotify:p,youtube:p,preview:p},user:()=>({id:account}),settings:()=>({}),config:async()=>({})});
  const song={provider:'spotify',kind:'track',id:'song'};
  const [old]=await svc.editablePlaylists(song);account='two';
  await assert.rejects(svc.addToPlaylist(song,old),/account changed/);
  const [reset]=await svc.editablePlaylists(song);svc.reset();
  await assert.rejects(svc.addToPlaylist(song,reset),/account changed/);assert.equal(writes,0);
  const [current]=await svc.editablePlaylists(song);await svc.addToPlaylist(song,current);assert.equal(writes,1);
});

test('Spotify favorite and playlist writes cannot reuse a selection after changing music accounts',async()=>{
  const scope='user-library-modify playlist-modify-public playlist-modify-private';
  writeStored('spotify',{access_token:'old-account',expires_at:Date.now()+3600000,scope});
  let requests=0;const sp=createSpotify({fetcher:async()=>{requests++;return new Response(null,{status:204});}});
  const song={provider:'spotify',kind:'track',id:'song'},playlist={provider:'spotify',kind:'playlist',id:'list'};
  const favorite=assert.rejects(sp.setLibrary(song,true),/account changed/);
  const addition=assert.rejects(sp.addToPlaylist(song,playlist),/account changed/);
  await sp.disconnect();writeStored('spotify',{access_token:'new-account',expires_at:Date.now()+3600000,scope});
  try{await Promise.all([favorite,addition]);assert.equal(requests,0);}finally{writeStored('spotify',null);}
});

test('Stopping an idle Spotify provider does not initialize a player or make requests',async()=>{
  let requests=0;const sp=createSpotify({fetcher:async()=>{requests++;throw new Error('Unexpected request');}});
  await sp.stop();assert.equal(requests,0);
});

test('YouTube warms one player, starts a playlist before its metadata, and ignores stale queue results',async()=>{
  const old=window.YT,calls=[];let builds=0,release;
  window.YT={Player:class{constructor(_,options){builds++;assert.equal(options.playerVars.controls,0);assert.equal(options.playerVars.fs,0);queueMicrotask(options.events.onReady);}loadPlaylist(item){calls.push(item);}loadVideoById(id){calls.push(id);}pauseVideo(){}}};
  const yt=createYouTube({getHost:async()=>({replaceChildren(){}}),fetcher:()=>new Promise(resolve=>{release=resolve;})});
  try{
    await Promise.all([yt.prepare(),yt.prepare()]);assert.equal(builds,1);assert.deepEqual(calls,[]);
    await yt.play({provider:'youtube',kind:'playlist',id:'PLoriginal12345'});
    assert.equal(calls.length,1);assert.equal(calls[0].list,'PLoriginal12345');assert.equal(typeof release,'function');
    const switchSong=yt.play({provider:'youtube',kind:'track',id:'abcDEF12345'});
    assert.equal(calls.at(-1),'abcDEF12345','a warm player switches in the tap, before any promise resumes');
    await switchSong;
    release(Response.json({items:[{id:'stale',provider:'youtube',kind:'track'}]}));
    await new Promise(resolve=>setTimeout(resolve,0));
    assert.deepEqual((await yt.queue()).items.map(i=>i.id),['abcDEF12345']);
  }finally{window.YT=old;yt.stop();}
});

test('Rapid Spotify song changes finish on the latest choice and skip superseded taps',async()=>{
  writeStored('spotify',{access_token:'test',expires_at:Date.now()+3600000});
  const writes=[];let release;
  const sp=createSpotify({fetcher:async(url,options)=>{
    const path=new URL(url).pathname;
    if(path.endsWith('/devices'))return Response.json({devices:[{id:'phone',name:'Phone'}]});
    if(path.endsWith('/play')){writes.push(JSON.parse(options.body).uris[0]);if(writes.length===1)return new Promise(resolve=>{release=()=>resolve(new Response(null,{status:204}));});}
    return new Response(null,{status:204});
  }});
  try{
    await sp.chooseDevice('phone');const song=id=>({provider:'spotify',kind:'track',id,uri:'spotify:track:'+id});
    const first=sp.play(song('first'));while(!release)await new Promise(resolve=>setTimeout(resolve,0));
    const second=sp.play(song('second')),latest=sp.play(song('latest'));release();
    await Promise.all([first,second,latest]);assert.deepEqual(writes,['spotify:track:first','spotify:track:latest']);assert.equal(sp.state().item.id,'latest');
  }finally{await sp.disconnect();writeStored('spotify',null);}
});
