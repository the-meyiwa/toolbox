import test from 'node:test';
import assert from 'node:assert/strict';
import { setupDOMEnvironment } from '../helpers/dom-env.js';
setupDOMEnvironment();
const { createMusicService } = await import('../../js/lib/music/service.js');
const { searchMusicLibraryRows } = await import('../../js/lib/music/search.js');
const { createSpotify } = await import('../../js/lib/music/spotify.js');
const { createYouTube } = await import('../../js/lib/music/youtube.js');
const { writeStored } = await import('../../js/lib/music/util.js');
const item = (provider, id, title, kind = 'track') => ({ provider, id, title, kind, artist: 'Saint-Saëns', uri: `${provider}:${kind}:${id}` });
function provider(id, library = {}, connected = true) {
  return { id, reads: 0, libraryKinds: Object.keys(library), status: async () => ({ connected }), onChange: () => {},
    library: async function(kind, opts) { assert.equal(opts.all, true); this.reads++; return library[kind]; },
    reset() {}, stop() {}, tracks: async i => [i] };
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
  const rows = await searchMusicLibraryRows('danse', { service: svc, openItem: value => { opened = value; } });
  rows[0].go();
  assert.equal(opened.id, '1'); assert.match(rows[0].hint, /Liked song.*Spotify/);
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
