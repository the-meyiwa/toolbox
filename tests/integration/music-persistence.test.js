import test from 'node:test';
import assert from 'node:assert/strict';
const preferences=new Map();
globalThis.localStorage={getItem:key=>preferences.get(key)||null,setItem:(key,value)=>preferences.set(key,String(value)),removeItem:key=>preferences.delete(key)};
const {fs}=await import('../../js/lib/filesystem.js');
const {createProject,openProject,ProjectSession}=await import('../../js/lib/music/engine/projects.js');
const {newProject,parseProject,serializeProject}=await import('../../js/lib/music/engine/model.js');
const {fileReference}=await import('../../js/lib/actions/resources.js');
const {audioCore}=await import('../../js/lib/music/engine/audio-core.js');

test('music persistence: queued saves preserve the newest revision and Files copies get separate project identities',async()=>{
  const s=await createProject({name:'Durable project'});
  s.change({type:'tempo',bpm:96});const first=s.save();
  s.change({type:'tempo',bpm:144});const second=s.save();
  await Promise.all([first,second]);
  const stored=parseProject(await fs.readFile(s.path));
  assert.equal(stored.tempoMap[0].bpm,144);assert.equal(stored.revision,s.project.revision);
  const copyPath=s.path.replace('.tbmusic','-copy.tbmusic');await fs.copy(s.path,copyPath);
  const copied=await openProject(copyPath);assert.notEqual(copied.project.id,s.project.id);
  copied.change({type:'tempo',bpm:80});await copied.save();assert.equal(s.project.tempoMap[0].bpm,144);
});
test('music persistence: changed Files content cannot silently overwrite a dirty editor',async()=>{
  const s=await createProject({name:'Conflicting project'});
  s.change({type:'tempo',bpm:90});clearTimeout(s.timer);
  const external={...s.project,name:'Changed in Files'};
  await fs.writeFile(s.path,serializeProject(external),{mimeType:'application/vnd.toolbox.music+json'});
  await assert.rejects(openProject(s.path),error=>error.code==='conflict');
  await assert.rejects(s.save(),/changed|version|conflict/i);
  assert.equal(s.project.tempoMap[0].bpm,90);
});
test('music persistence: failed online sync leaves an intact local recovery file',async()=>{
  preferences.set('toolbox_supabase_session',JSON.stringify({id:'music-online-test',token:'test-token'}));const s=await createProject({name:'Cloud recovery'}),write=fs.writeFile;
  s.change({type:'tempo',bpm:110});
  fs.writeFile=async function(path,data,options){if(options?.storage==='online')throw new Error('Simulated offline server');return write.call(this,path,data,options);};
  try{await assert.rejects(s.save({storage:'online'}),/offline server/);assert.equal(parseProject(await fs.readFile(s.localPath)).tempoMap[0].bpm,110);assert.equal(s.dirty,true);}
  finally{fs.writeFile=write;clearTimeout(s.timer);preferences.delete('toolbox_supabase_session');}
});
test('music persistence: audio imports have atomic undo and cached audio still rejects changed source versions',async()=>{
  const s=await createProject({name:'Source revisions'}),decode=audioCore().decode;
  const record=await fs.writeFile('/Music/anonymous/Audio/test-source.wav',new Blob(['original']),{mimeType:'audio/wav'}),source=fileReference(record);
  audioCore().decode=async()=>({duration:1,length:44100,numberOfChannels:1});
  try{
    await s.importAudio({name:record.name,blob:new Blob(['original']),resourceRef:source});
    assert.equal(s.project.assets.length,1);assert.equal(s.project.tracks.length,1);
    s.restore('undo');assert.equal(s.project.assets.length,0);assert.equal(s.project.tracks.length,0);
    s.restore('redo');assert.equal(s.project.assets.length,1);
    await fs.writeFile(record.path,new Blob(['changed']),{mimeType:'audio/wav'});
    await s.loadAssets();assert.equal(s.missing.length,1);assert.equal(s.buffers.size,0);
    assert.match(s.missing[0].message,/changed/);
  }finally{audioCore().decode=decode;clearTimeout(s.timer);}
});
test('music persistence: account changes reject access to a prior session and its references',async()=>{
  const s=new ProjectSession(newProject());s.owner='another-account';
  assert.throws(()=>s.project,error=>error.code==='account_changed');
  const {readResource}=await import('../../js/lib/actions/resources.js');
  await assert.rejects(readResource({kind:'file',owner:'another-account',id:'private'}),error=>error.code==='forbidden');
  s.transport.dispose();
});
