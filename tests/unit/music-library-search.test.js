import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
setupDOMEnvironment();
const { createMusicService } = await import('../../js/lib/music/service.js');
const { searchMusicLibraryRows } = await import('../../js/lib/music/search.js');
const { createSpotify } = await import('../../js/lib/music/spotify.js');
const { createYouTube } = await import('../../js/lib/music/youtube.js');
const { writeStored } = await import('../../js/lib/music/util.js');
const { uniqueMusicItems } = await import('../../js/lib/music/util.js');

test('Spotify full player controls use the actual queue and all repeat API states',async()=>{
  const calls=[],song={type:'track',id:'one',name:'First',artists:[{name:'Artist'}],duration_ms:180000};
  writeStored('spotify',{access_token:'test',expires_at:Date.now()+3600000});
  const sp=createSpotify({fetcher:async(url,options)=>{const parsed=new URL(url);calls.push({url:parsed,options});return parsed.pathname.endsWith('/devices')?Response.json({devices:[{id:'test-device',name:'Test device',is_restricted:false}]}):parsed.pathname.endsWith('/queue')?Response.json({currently_playing:song,queue:[{...song,id:'two',name:'Second'}]}):new Response(null,{status:204});}});
  try{await sp.chooseDevice('test-device');const queue=await sp.queue();assert.deepEqual(queue.items.map(i=>i.title),['First','Second']);for(const state of ['off','all','one']){await sp.control('repeat',state);assert.equal(sp.state().repeat,state);}assert.deepEqual(calls.filter(c=>c.url.pathname.endsWith('/repeat')).map(c=>c.url.searchParams.get('state')),['off','context','track']);assert.ok(calls.filter(c=>c.url.pathname.endsWith('/repeat')).every(c=>c.options.method==='PUT'));await assert.rejects(sp.control('repeat','invalid'),/supported/);}finally{writeStored('spotify',null);}
});

test('Repeated recordings collapse but live and remix versions remain distinct', () => {
  const song = { provider: 'spotify', kind: 'track', title: 'Song', artist: 'Artist', id: 'one' };
  assert.deepEqual(uniqueMusicItems([song, { ...song, id: 'two', title: ' SONG ' }, { ...song, id: 'live', title: 'Song (Live)' }, { ...song, id: 'remix', title: 'Song (Remix)' }]).map(item => item.id), ['one', 'live', 'remix']);
});

test('Spotify saves and removes library URIs, and old read-only grants ask to reconnect', async () => {
  const calls = [], sp = createSpotify({ fetcher: async (url, options) => { calls.push({ url: new URL(url), options }); return new Response(null, { status: 204 }); } });
  writeStored('spotify', { access_token: 'test', expires_at: Date.now() + 3600000, scope: 'user-library-modify playlist-modify-public' });
  try {
    for (const kind of ['track', 'album', 'playlist']) {
      await sp.setLibrary({ id: 'abc123', kind }, true);
      await sp.setLibrary({ id: 'abc123', kind }, false);
    }
    assert.deepEqual(calls.map(call => call.options.method), ['PUT', 'DELETE', 'PUT', 'DELETE', 'PUT', 'DELETE']);
    assert.equal(calls[0].url.pathname, '/v1/me/library');
    assert.equal(calls[4].url.searchParams.get('uris'), 'spotify:playlist:abc123');
    writeStored('spotify', { access_token: 'old', expires_at: Date.now() + 3600000, scope: 'user-library-read' });
    await assert.rejects(sp.setLibrary({ id: 'abc123', kind: 'track' }, true), /Reconnect/);
    assert.equal(calls.length, 6);
  } finally { writeStored('spotify', null); }
});
const item = (provider, id, title, kind = 'track') => ({ provider, id, title, kind, artist: 'Saint-Saëns', uri: `${provider}:${kind}:${id}` });
function provider(id, library = {}, connected = true) {
  return { id, reads: 0, libraryKinds: Object.keys(library), status: async () => ({ connected }), onChange: () => {},
    library: async function(kind, opts) { assert.equal(opts.all, true); this.reads++; return library[kind]; },
    reset() {}, stop() {}, state: () => ({ playing: false, item: null }), tracks: async i => [i] };
}
function service(providers, user = () => ({ id: 'one' })) {
  return createMusicService({ providers: { youtube: provider('youtube', {}, false), spotify: provider('spotify', {}, false), preview: provider('preview', {}, true), ...providers }, user, settings: () => ({ assistantLibrary: false }), config: async () => ({}) });
}
test('Search includes both connected libraries, matches accents and deduplicates liked/recent songs', async () => {
  const song = item('spotify','s1','Danse macabre');
  const sp = provider('spotify', { songs: [song], recent: [song], albums: [item('spotify','a1','Danse macabre','album')] });
  const yt = provider('youtube', { playlists: [item('youtube','p1','Danse macabre','playlist')] });
  const svc = service({ spotify: sp, youtube: yt });
  const hits = await svc.searchLibraries('danse saint-saens');
  assert.equal(hits.length, 3);
  assert.deepEqual(new Set(hits.map(i => i.provider)), new Set(['spotify','youtube']));
  assert.equal(hits.find(i => i.id === 's1').section, 'songs');
  assert.equal((await svc.searchLibraries('danse', { service: 'youtube' })).length, 1);
  assert.equal(sp.reads,3); assert.equal(yt.reads,1);
  assert.deepEqual(await svc.searchLibraries('unmatched title'), []);
});
test('Concurrent queries share library reads and result rows open the exact item', async () => {
  const sp = provider('spotify', { songs: [item('spotify','1','Danse macabre')] });
  const svc = service({ spotify: sp });
  await Promise.all([svc.searchLibraries('danse'), svc.searchLibraries('macabre')]);
  assert.equal(sp.reads, 1);
  let opened;
  sp.play = async value => { opened = value; };
  const rows = await searchMusicLibraryRows('danse', { service: svc, openItem: value => { opened = value; } });
  await rows[0].go();
  assert.equal(opened.id, '1'); assert.match(rows[0].hint, /Liked song.*Spotify/);
  opened = null;
  await rows[0].play();
  assert.equal(opened.id, '1');
});
test('Unavailable sections do not hide healthy libraries; failed reads can retry', async () => {
  const sp = provider('spotify', { songs: [] }); let calls=0;
  sp.library = async () => { if (++calls === 1) throw new Error('offline'); return [item('spotify','1','Danse')]; };
  const svc = service({ spotify: sp, youtube: provider('youtube', { songs: [item('youtube','2','Danse')] }) });
  assert.equal((await svc.searchLibraries('danse')).length,1);
  assert.equal((await svc.searchLibraries('danse')).length,2);
});
test('Late library results cannot survive an account change and reset', async () => {
  let account='one', release;
  const sp=provider('spotify', {songs:[]});
  sp.library=()=>new Promise(resolve=>{release=resolve;});
  const svc=service({spotify:sp},()=>({id:account}));
  const pending=svc.searchLibraries('danse');
  while (!release) await new Promise(resolve=>setTimeout(resolve,0));
  account='two'; svc.reset(); release([item('spotify','1','Danse')]);
  assert.deepEqual(await pending,[]);
  sp.library=async()=>[item('spotify','2','Danse')];
  assert.equal((await svc.searchLibraries('danse'))[0].id,'2');
});
test('Spotify library search reads subsequent pages and rejects foreign next-page URLs', async () => {
  writeStored('spotify',{access_token:'test',expires_at:Date.now()+3600000});
  try {
    let bad=false, reads=0;
    const sp=createSpotify({fetcher:async url=>{
      reads++; const u=new URL(url);
      assert.equal(u.origin,'https://api.spotify.com');
      return Response.json({items:[{track:{type:'track',id:u.searchParams.get('offset')?'2':'1',name:'Danse',artists:[]}}],next:u.searchParams.get('offset')?null:bad?'https://untrusted.test/steal':'https://api.spotify.com/v1/me/tracks?offset=50'});
    }});
    assert.equal((await sp.library('songs',{all:true})).length,2); assert.equal(reads,2);
    assert.equal((await sp.library('songs')).length,1);
    bad=true; await assert.rejects(sp.library('songs',{all:true}), /unexpected address/);
  } finally {writeStored('spotify',null);}
});
test('YouTube library search follows page tokens and stops repeated tokens', async () => {
  const urls=[];
  const yt=createYouTube({fetcher:async url=>{
    urls.push(url); const token=new URL(url,'http://localhost').searchParams.get('pageToken');
    return Response.json({items:[item('youtube',token?'2':'1','Danse')],nextPageToken:'next'});
  }});
  assert.equal((await yt.library('songs',{all:true})).length,2);
  assert.equal(urls.length,2); assert.match(urls[1],/pageToken=next/);
  assert.equal((await yt.library('songs')).length,1);
});
