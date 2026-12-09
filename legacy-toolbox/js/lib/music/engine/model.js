// Canonical music data. Tick positions are quarter-note based, independent of UI pixels.
export const PPQ = 480;
export const VERSION = 2;
export const MAX_TICK = PPQ * 4 * 4096;
export const INSTRUMENTS = ['piano', 'electric-piano', 'organ', 'bass', 'pad', 'lead', 'kick', 'snare', 'clap', 'hat', 'percussion', 'sample'];
export const EFFECTS = ['gain', 'pan', 'eq', 'compressor', 'filter', 'delay', 'reverb', 'distortion', 'limiter', 'analyser'];
export const uid = () => globalThis.crypto?.randomUUID?.() || `music-${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}`;
export const copy = value => JSON.parse(JSON.stringify(value));
export class MusicError extends Error { constructor(code, message) { super(message); this.code = code; } }
export const fail = (message, code = 'invalid_input') => { throw new MusicError(code, message); };
export const number = (value, min, max, label) => { if (typeof value !== 'number' || !Number.isFinite(value) || value < min || value > max) fail(`${label} must be between ${min} and ${max}.`); return value; };
const integer = (value, min, max, label) => { number(value, min, max, label); if (!Number.isInteger(value)) fail(`${label} must be a whole number.`); return value; };
const id = value => { if (typeof value !== 'string' || !/^[a-zA-Z0-9_-]{1,100}$/.test(value)) fail('This item has an invalid identifier.'); return value; };
const text = (value, max = 200) => { if (typeof value !== 'string' || value.length > max) fail('This name is too long or unreadable.'); return value; };
const finiteJSON = (value, depth = 0) => {
  if (depth > 20) fail('This project is too deeply nested.');
  if (typeof value === 'number' && !Number.isFinite(value)) fail('This project contains an invalid number.');
  if (value && typeof value === 'object') for (const [key, item] of Object.entries(value)) { if (['__proto__','constructor','prototype'].includes(key)) fail('This project contains an unsafe field.'); finiteJSON(item, depth + 1); }
};
export function newProject({ name = 'Untitled composition', bpm = 120, meter = [4, 4] } = {}) {
  return validateProject({ format: 'toolbox.music', version: VERSION, id: uid(), name, ppq: PPQ, revision: 0, createdAt: Date.now(), updatedAt: Date.now(), tempoMap: [{ tick: 0, bpm }], meters: [{ tick: 0, numerator: meter[0], denominator: meter[1] }], tracks: [], assets: [], loop: { enabled: true, start: 0, end: PPQ * 4 }, master: { volume: .8 }, swing: 0, metadata: {} });
}
export function makeTrack({ name = 'Piano', kind = 'midi', instrument = 'piano', channel = 0 } = {}) {
  return { id: uid(), name, kind, instrument, channel, volume: .8, pan: 0, mute: false, solo: false, effects: [], automation: [], clips: [], events: [] };
}
export function makeClip({ name = 'Pattern', start = 0, length = PPQ * 4, notes = [], assetId, offset = 0, rate = 1 } = {}) {
  return { id: uid(), name, start, length, notes: notes.map(n => ({ id: uid(), velocity: .75, probability: 1, ...n })), ...(assetId ? { assetId, offset, rate } : {}) };
}
export function migrateProject(input) {
  const p=copy(input);if(p.version===1){p.assets?.forEach(a=>{if(a.source?.storage==='offline')a.localSource=copy(a.source);});p.version=2;}return p;
}
export function validateProject(input) {
  finiteJSON(input);
  if (!input || input.format !== 'toolbox.music') fail('This is not a Toolbox music project.');
  input=migrateProject(input);
  if (input.version !== VERSION) fail('This project needs a newer version of Toolbox.', 'schema_version');
  const p = copy(input), seen = new Set();
  const unique = value => { id(value); if (seen.has(value)) fail('This project contains duplicate identifiers.'); seen.add(value); };
  unique(p.id); text(p.name); if (p.ppq !== PPQ) fail('Unsupported project timing resolution.');
  integer(p.revision, 0, Number.MAX_SAFE_INTEGER, 'Revision'); number(p.swing, 0, .49, 'Swing'); number(p.master?.volume, 0, 1, 'Master volume');
  for (const list of ['tracks', 'assets', 'tempoMap', 'meters']) if (!Array.isArray(p[list])) fail('This project is missing required data.');
  if (p.tracks.length > 64 || p.assets.length > 128 || p.tempoMap.length > 1024 || p.meters.length > 1024) fail('This project exceeds the supported size.');
  if (p.tempoMap[0]?.tick !== 0 || p.meters[0]?.tick !== 0) fail('Tempo and meter must begin at the start.');
  for (const map of [p.tempoMap, p.meters]) { let previous = -1; for (const item of map) { integer(item.tick, 0, MAX_TICK, 'Position'); if (item.tick <= previous) fail('Tempo and meter positions must increase.'); previous = item.tick; } }
  p.tempoMap.forEach(t => number(t.bpm, 20, 300, 'Tempo'));
  p.meters.forEach(m => { integer(m.numerator, 1, 32, 'Beats'); if (![1,2,4,8,16,32].includes(m.denominator)) fail('Unsupported time signature.'); });
  if(typeof p.loop?.enabled!=='boolean')fail('Invalid loop state.');
  integer(p.loop.start, 0, MAX_TICK, 'Loop start'); integer(p.loop.end, p.loop.start + 1, MAX_TICK, 'Loop end');
  for (const asset of p.assets) {
    unique(asset.id); text(asset.name); number(asset.duration, 0, 3600, 'Audio duration');
    for(const ref of [asset.source,...(asset.localSource?[asset.localSource]:[])]){
    if (!ref || !['file','recent'].includes(ref.kind) || typeof ref.owner !== 'string' || (!ref.path && !ref.id)) fail('An audio asset has no valid file reference.');
    if (ref.storage && !['offline','online'].includes(ref.storage)) fail('Unsupported audio storage.');
    if (ref.path && (typeof ref.path !== 'string' || ref.path.length > 1000 || ref.path.includes('\0'))) fail('Invalid audio location.');
    }
  }
  let count = 0;
  for (const t of p.tracks) {
    unique(t.id); text(t.name); if (!['midi','audio'].includes(t.kind) || !INSTRUMENTS.includes(t.instrument)) fail('Unsupported track or instrument.');
    integer(t.channel, 0, 15, 'MIDI channel'); number(t.volume, 0, 1, 'Track volume'); number(t.pan, -1, 1, 'Pan');
    if(typeof t.mute!=='boolean'||typeof t.solo!=='boolean')fail('Invalid track mute or solo state.');
    if(t.sampleAssetId)id(t.sampleAssetId);
    if(t.sampleRoot!=null)integer(t.sampleRoot,0,127,'Sample root');
    if(t.settings?.kit&&!['studio','soft'].includes(t.settings.kit))fail('Unsupported drum kit.');
    if(t.settings){if(t.settings.attack!=null)number(t.settings.attack,.001,2,'Attack');if(t.settings.release!=null)number(t.settings.release,.01,5,'Release');if(t.settings.cutoff!=null)number(t.settings.cutoff,20,20000,'Tone');if(t.settings.waveform!=null&&!['sine','triangle','square','sawtooth'].includes(t.settings.waveform))fail('Unsupported oscillator shape.');}
    if (!Array.isArray(t.clips) || t.clips.length > 512 || !Array.isArray(t.effects) || t.effects.length > 12 || !Array.isArray(t.automation) || t.automation.length > 2048 || !Array.isArray(t.events) || t.events.length > 10000) fail('This track exceeds the supported size.');
    for (const e of t.effects) { if (!EFFECTS.includes(e.type)) fail('Unsupported effect.'); for (const [key, val] of Object.entries(e)) if (key !== 'type' && key !== 'enabled') number(val, -24000, 24000, 'Effect setting'); }
    for (const a of t.automation) { if (!['volume','pan'].includes(a.parameter)) fail('Unsupported automation.'); integer(a.tick, 0, MAX_TICK, 'Automation position'); number(a.value, a.parameter === 'pan' ? -1 : 0, 1, 'Automation value'); }
    for (const e of t.events) { integer(e.tick,0,MAX_TICK,'Event position'); if (!['controller','program','pitch-bend'].includes(e.type)) fail('Unsupported MIDI event.'); integer(e.channel,0,15,'MIDI channel'); integer(e.value,0,e.type==='pitch-bend'?16383:127,'MIDI value'); if(e.type==='controller')integer(e.controller,0,127,'Controller'); }
    for (const c of t.clips) {
      unique(c.id); text(c.name); integer(c.start, 0, MAX_TICK, 'Clip start'); integer(c.length, 1, MAX_TICK - c.start, 'Clip length');
      if (!Array.isArray(c.notes)) fail('This clip has no notes.'); count += c.notes.length; if (count > 100000) fail('This project has too many notes.');
      if (c.assetId) { id(c.assetId); number(c.offset,0,3600,'Audio offset'); number(c.rate,.25,4,'Playback speed'); }
      for (const n of c.notes) { unique(n.id); integer(n.pitch,0,127,'Pitch'); integer(n.tick,0,c.length-1,'Note position'); integer(n.duration,1,c.length-n.tick,'Note duration'); number(n.velocity,.001,1,'Velocity'); number(n.probability??1,0,1,'Probability'); integer(n.channel??t.channel,0,15,'Channel'); }
    }
  }
  return p;
}
export function parseProject(textValue) { if (typeof textValue !== 'string' || textValue.length > 16_000_000) fail('This project file is too large.'); let value; try { value = JSON.parse(textValue); } catch { fail('This project file is damaged.'); } return validateProject(value); }
export const serializeProject = p => JSON.stringify(validateProject(p), null, 2);
export function projectEnd(p) { return Math.max(PPQ * 4, ...p.tracks.flatMap(t => t.clips.map(c => c.start + c.length))); }
export const activeTracks = p => p.tracks.filter(t => !t.mute && (!p.tracks.some(t => t.solo && !t.mute) || t.solo));
export function tickSeconds(tick, tempoMap) {
  let seconds = 0;
  for (let i = 0; i < tempoMap.length && tick > tempoMap[i].tick; i++) { const end = Math.min(tick, tempoMap[i+1]?.tick ?? tick); seconds += (end - tempoMap[i].tick) / PPQ * 60 / tempoMap[i].bpm; }
  return seconds;
}
export function secondsTick(seconds, map) { let remaining=seconds; for(let i=0;i<map.length;i++){const end=map[i+1]?.tick??Infinity, span=(end-map[i].tick)/PPQ*60/map[i].bpm; if(remaining<=span)return map[i].tick+remaining*PPQ*map[i].bpm/60;remaining-=span;} return 0; }
export const quantize = (tick, grid = PPQ / 4) => Math.max(0, Math.round(tick / grid) * grid);
export const barTicks = meter => PPQ * 4 / meter.denominator * meter.numerator;
const upperBound=(events,tick)=>{let lo=0,hi=events.length;while(lo<hi){const mid=(lo+hi)>>1;if(events[mid].tick<=tick)lo=mid+1;else hi=mid;}return lo;};
export function musicalPosition(p,tick){let bars=0,m=p.meters[0];for(let i=1;i<p.meters.length&&p.meters[i].tick<=tick;i++){bars+=Math.ceil((p.meters[i].tick-m.tick)/barTicks(m));m=p.meters[i];}const relative=Math.max(0,tick-m.tick),beatTicks=PPQ*4/m.denominator;return {bar:bars+Math.floor(relative/barTicks(m))+1,beat:Math.floor(relative%barTicks(m)/beatTicks)+1,beatTicks,meter:m};}
export function projectEvents(p) {
  const end=projectEnd(p),events=[];
  for(const track of activeTracks(p)){
    const channels=Array.from({length:16},()=>({pedal:[],program:[],controls:[],bend:[],volume:[],expression:[],pan:[]}));
    for(const e of [...track.events].sort((a,b)=>a.tick-b.tick)){const c=channels[e.channel];if(e.type==='program')c.program.push(e);else if(e.type==='pitch-bend'){c.bend.push(e);c.controls.push(e);}else if(e.controller===64)c.pedal.push(e);else if([7,10,11].includes(e.controller)){c.controls.push(e);c[e.controller===7?'volume':e.controller===10?'pan':'expression'].push(e);}}
    for(const c of channels){let release=end;c.releases=[];for(let i=c.pedal.length-1;i>=0;i--){if(c.pedal[i].value<64)release=c.pedal[i].tick;c.releases[i]=release;}}
    for(const clip of track.clips)for(const note of clip.notes){
      const tick=clip.start+note.tick+(Math.floor(note.tick/(PPQ/4))%2?Math.round(p.swing*PPQ/2):0),channel=note.channel??track.channel,c=channels[channel],finish=tick+note.duration,pedalIndex=upperBound(c.pedal,finish)-1;
      const duration=c.pedal[pedalIndex]?.value>=64?Math.max(note.duration,c.releases[pedalIndex]-tick):note.duration,program=c.program[upperBound(c.program,tick)-1]?.value;
      let instrument=track.instrument;if(program!=null&&instrument==='piano')instrument=program>=88&&program<=95?'pad':program>=80&&program<=87?'lead':program>=32&&program<=39?'bass':program>=16&&program<=23?'organ':program===4||program===5?'electric-piano':'piano';
      if(channel===9&&instrument==='percussion')instrument=({35:'kick',36:'kick',38:'snare',40:'snare',39:'clap',42:'hat',44:'hat',46:'hat'})[note.pitch]||'percussion';
      const initial=[c.bend,c.volume,c.expression,c.pan].map(list=>list[upperBound(list,tick)-1]).filter(Boolean),future=c.controls.slice(upperBound(c.controls,tick),upperBound(c.controls,tick+duration));
      events.push({...note,tick,duration,trackId:track.id,instrument,channel,midiEvents:[...initial,...future]});
    }
  }
  return events.sort((a,b)=>a.tick-b.tick||a.pitch-b.pitch);
}
export function applyCommand(project, command) {
  const p = copy(project), track = () => { const t=p.tracks.find(t=>t.id===command.trackId); if(!t)fail('Select an existing track.','not_found');return t; }, clip = () => { const c=track().clips.find(c=>c.id===command.clipId);if(!c)fail('Select an existing clip.','not_found');return c; };
  switch(command.type){
    case 'track.remove': track();p.tracks=p.tracks.filter(t=>t.id!==command.trackId);break;
    case 'track.add': p.tracks.push(command.track); break;
    case 'track.update': { const allowed=['name','instrument','volume','pan','mute','solo','channel','effects','automation','events','sampleAssetId','sampleRoot','settings'];if(Object.keys(command.patch).some(k=>!allowed.includes(k)))fail('Unsupported track change.');Object.assign(track(),command.patch);break; }
    case 'clip.add': track().clips.push(command.clip);break;
    case 'clip.update': {if(Object.keys(command.patch).some(k=>!['name','start','length','offset','rate'].includes(k)))fail('Unsupported clip change.');Object.assign(clip(),command.patch);break;}
    case 'clip.remove': { const t=track(); t.clips=t.clips.filter(c=>c.id!==command.clipId);break; }
    case 'clip.duplicate': {const c=copy(clip());c.id=uid();c.start=command.start??c.start+c.length;c.notes.forEach(n=>n.id=uid());track().clips.push(c);break;}
    case 'clip.split': {const t=track(),c=clip(),at=command.tick-c.start;if(at<=0||at>=c.length)fail('Split inside the clip.');const right=copy(c);right.id=uid();right.start+=at;right.length-=at;if(c.assetId)right.offset+=(tickSeconds(command.tick,p.tempoMap)-tickSeconds(c.start,p.tempoMap))*c.rate;right.notes=c.notes.filter(n=>n.tick+n.duration>at).map(n=>({...n,id:uid(),tick:Math.max(0,n.tick-at),duration:n.duration-Math.max(0,at-n.tick)}));c.notes=c.notes.filter(n=>n.tick<at).map(n=>({...n,duration:Math.min(n.duration,at-n.tick)}));c.length=at;t.clips.push(right);break;}
    case 'clip.trim': {const c=clip(),from=command.from,to=command.to;if(from<0||to>c.length||to<=from)fail('Choose a trim range inside the clip.');c.notes=c.notes.filter(n=>n.tick<to&&n.tick+n.duration>from).map(n=>({...n,tick:Math.max(0,n.tick-from),duration:Math.min(n.tick+n.duration,to)-Math.max(n.tick,from)}));if(c.assetId)c.offset+=(tickSeconds(c.start+from,p.tempoMap)-tickSeconds(c.start,p.tempoMap))*c.rate;c.start+=from;c.length=to-from;break;}
    case 'notes.insert': clip().notes.push(...command.notes.map(n=>({id:uid(),channel:track().channel,velocity:.75,probability:1,...n})));break;
    case 'notes.update': {const c=clip(),n=c.notes.find(n=>n.id===command.noteId);if(!n)fail('That note no longer exists.','not_found');if(Object.keys(command.patch).some(k=>!['tick','pitch','duration','velocity','probability'].includes(k)))fail('Unsupported note change.');Object.assign(n,command.patch);break;}
    case 'notes.remove': {const c=clip();if(command.noteIds.some(id=>!c.notes.some(n=>n.id===id)))fail('Some selected notes no longer exist.','conflict');c.notes=c.notes.filter(n=>!command.noteIds.includes(n.id));break;}
    case 'notes.transform': {const c=clip();if(command.noteIds?.some(id=>!c.notes.some(n=>n.id===id)))fail('Some selected notes no longer exist.','conflict');for(const n of c.notes.filter(n=>!command.noteIds||command.noteIds.includes(n.id))){if(command.semitones!=null)n.pitch+=command.semitones;if(command.grid)n.tick=Math.min(c.length-1,quantize(n.tick,command.grid));n.duration=Math.min(n.duration,c.length-n.tick);}break;}
    case 'tempo': p.tempoMap=command.map??[{tick:0,bpm:command.bpm}];break;
    case 'meter': p.meters=command.map??[{tick:0,numerator:command.numerator,denominator:command.denominator}];break;
    case 'project.update': {if(Object.keys(command.patch).some(k=>!['name','swing','loop','master','metadata'].includes(k)))fail('Unsupported project change.');Object.assign(p,command.patch);break;}
    case 'asset.add': p.assets.push(command.asset);break;
    case 'asset.update': {const a=p.assets.find(a=>a.id===command.assetId);if(!a)fail('This recording no longer exists.','not_found');if(Object.keys(command.patch).some(k=>!['name','duration','source','localSource'].includes(k)))fail('Unsupported media change.');Object.assign(a,command.patch);break;}
    default: fail('Unsupported music operation.');
  }
  p.revision++;p.updatedAt=Date.now();return validateProject(p);
}
export class History {
  constructor(project, limit=60){this.project=validateProject(project);this.limit=limit;this.past=[];this.future=[];}
  remember(){this.past.push(this.project);const weight=p=>p.tracks.reduce((total,t)=>total+t.clips.reduce((n,c)=>n+c.notes.length*160,0)+t.events.length*80,1000);let bytes=this.past.reduce((n,p)=>n+weight(p),0);while(this.past.length>1&&(this.past.length>this.limit||bytes>12_000_000))bytes-=weight(this.past.shift());}
  apply(command){const next=applyCommand(this.project,command);this.remember();this.future=[];this.project=next;return next;}
  applyMany(commands){let next=this.project;for(const command of commands)next=applyCommand(next,command);this.remember();this.future=[];this.project=next;return next;}
  undo(){if(!this.past.length)return this.project;this.future.push(this.project);return this.project=this.restore(this.past.pop());}
  redo(){if(!this.future.length)return this.project;this.past.push(this.project);return this.project=this.restore(this.future.pop());}
  restore(snapshot){return validateProject({...copy(snapshot),revision:this.project.revision+1,updatedAt:Date.now()});}
}
