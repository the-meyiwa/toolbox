import { PPQ, newProject, makeTrack, makeClip, validateProject, projectEnd, MusicError, uid } from './model.js';

const textEncoder=new TextEncoder(),textDecoder=new TextDecoder();
const be16=n=>[n>>8&255,n&255],be32=n=>[n>>>24&255,n>>>16&255,n>>>8&255,n&255];
const variable=n=>{if(!Number.isInteger(n)||n<0||n>0x0fffffff)throw new MusicError('midi','MIDI timing exceeds the supported range.');const bytes=[n&127];while(n>>=7)bytes.unshift((n&127)|128);return bytes;};
const chunk=(type,bytes)=>[...textEncoder.encode(type),...be32(bytes.length),...bytes];
export function exportMidi(project){
  const p=validateProject(project),tracks=[],meta=[];
  p.tempoMap.forEach(t=>{const us=Math.round(60_000_000/t.bpm);meta.push({tick:t.tick,order:0,data:[255,81,3,us>>16&255,us>>8&255,us&255]});});
  p.meters.forEach(m=>meta.push({tick:m.tick,order:0,data:[255,88,4,m.numerator,Math.log2(m.denominator),24,8]}));
  const encode=events=>{events.sort((a,b)=>a.tick-b.tick||a.order-b.order);let last=0,bytes=[];for(const e of events){bytes.push(...variable(e.tick-last),...e.data);last=e.tick;}bytes.push(...variable(Math.max(last,projectEnd(p))-last),255,47,0);return chunk('MTrk',bytes);};
  tracks.push(encode(meta));
  for(const t of p.tracks.filter(t=>t.kind==='midi')){
    const name=textEncoder.encode(t.name),events=[{tick:0,order:0,data:[255,3,...variable(name.length),...name]}];
    for(const c of t.clips)for(const n of c.notes){const channel=n.channel??t.channel;events.push({tick:c.start+n.tick,order:2,data:[0x90|channel,n.pitch,Math.max(1,Math.round(n.velocity*127))]},{tick:c.start+n.tick+n.duration,order:1,data:[0x80|channel,n.pitch,0]});}
    for(const e of t.events){events.push({tick:e.tick,order:0,data:e.type==='controller'?[0xb0|e.channel,e.controller,e.value]:e.type==='program'?[0xc0|e.channel,e.value]:[0xe0|e.channel,e.value&127,e.value>>7]});}
    tracks.push(encode(events));
  }
  const head=chunk('MThd',[...be16(1),...be16(tracks.length),...be16(PPQ)]);return new Blob([new Uint8Array(head),...tracks.map(t=>new Uint8Array(t))],{type:'audio/midi'});
}
export function importMidi(input,{name='Imported MIDI'}={}){
  const bytes=input instanceof Uint8Array?input:new Uint8Array(input);if(bytes.length>8_000_000||bytes.length<14)throw new MusicError('midi','Choose a valid MIDI file smaller than 8 MB.');
  const view=new DataView(bytes.buffer,bytes.byteOffset,bytes.byteLength);let at=0,end=bytes.length;
  const error=()=>{throw new MusicError('midi','This MIDI file is damaged or uses unsupported timing.');};
  const need=n=>{if(at+n>end)error();};const read=()=>{need(1);return bytes[at++];};const u16=()=>{need(2);const n=view.getUint16(at);at+=2;return n;};const u32=()=>{need(4);const n=view.getUint32(at);at+=4;return n;};
  const tag=()=>String.fromCharCode(read(),read(),read(),read()),vlq=()=>{let n=0;for(let i=0;i<4;i++){const b=read();n=(n<<7)|(b&127);if(!(b&128))return n;}error();};
  if(tag()!=='MThd')error();const header=u32();if(header<6||header>1024)error();const format=u16(),count=u16(),division=u16();if(format>1||format===0&&count!==1||!count||count>65||!division||division&0x8000)error();at=8+header;need(0);
  const p=newProject({name}),tempos=new Map([[0,120]]),meters=new Map([[0,{numerator:4,denominator:4}]]);let max=PPQ*4,noteCount=0;
  for(let index=0;index<count;index++){
    end=bytes.length;if(tag()!=='MTrk')error();const length=u32();if(length>bytes.length-at)error();end=at+length;const trackEnd=end,t=makeTrack({name:`Track ${index+1}`}),notes=[],pending=new Map();let tick=0,running=0;
    while(at<end){tick+=vlq();const position=Math.round(tick*PPQ/division);max=Math.max(max,position);let status=read();if(status<128){if(!running)error();at--;status=running;}else if(status<240)running=status;else running=0;
      if(status===255){const type=read(),size=vlq();need(size);const data=bytes.subarray(at,at+size);at+=size;if(type===3)t.name=textDecoder.decode(data).slice(0,200);if(type===81&&size===3){const us=(data[0]<<16)|(data[1]<<8)|data[2];if(!us)error();tempos.set(position,60_000_000/us);}if(type===88&&size===4){if(data[1]>5)error();meters.set(position,{numerator:data[0],denominator:2**data[1]});}if(type===47){at=end;break;}continue;}
      if(status===240||status===247){const size=vlq();need(size);at+=size;continue;}if(status>=240)error();
      const kind=status>>4,channel=status&15,a=read(),b=kind===12||kind===13?0:read();if(a>127||b>127)error();const key=`${channel}:${a}`;
      if(kind===9&&b){if(++noteCount>100000)error();if(!pending.has(key))pending.set(key,[]);pending.get(key).push({id:uid(),pitch:a,tick:position,velocity:b/127,channel,probability:1});t.channel=channel;if(channel===9)t.instrument='percussion';}
      else if(kind===8||kind===9){const n=pending.get(key)?.shift();if(n)notes.push({...n,duration:Math.max(1,position-n.tick)});}
      else if(kind===11)t.events.push({type:'controller',tick:position,channel,controller:a,value:b});
      else if(kind===12)t.events.push({type:'program',tick:position,channel,value:a});
      else if(kind===14)t.events.push({type:'pitch-bend',tick:position,channel,value:a|(b<<7)});
    }
    for(const list of pending.values())for(const n of list)notes.push({...n,duration:Math.max(1,max-n.tick)});
    if(notes.length||t.events.length){const channels=[...new Set([...notes.map(n=>n.channel),...t.events.map(e=>e.channel)])];for(const channel of channels){const lane=makeTrack({name:t.name+(channels.length>1?' · channel '+(channel+1):''),channel,instrument:channel===9?'percussion':'piano'}),laneNotes=notes.filter(n=>n.channel===channel),length=laneNotes.reduce((end,n)=>Math.max(end,n.tick+n.duration),Math.max(PPQ*4,max));lane.events=t.events.filter(e=>e.channel===channel);lane.clips.push(makeClip({name:lane.name,length,notes:laneNotes}));p.tracks.push(lane);}}at=trackEnd;
  }
  p.tempoMap=[...tempos].sort((a,b)=>a[0]-b[0]).map(([tick,bpm])=>({tick,bpm}));p.meters=[...meters].sort((a,b)=>a[0]-b[0]).map(([tick,m])=>({tick,...m}));p.loop.end=projectEnd(p);return validateProject(p);
}
export async function connectMidi({noteOn,noteOff,sustain,pitchBend,onDisconnect}={}){
  if(!globalThis.navigator?.requestMIDIAccess)throw new MusicError('midi_unsupported','MIDI keyboards are unavailable here. Use the on-screen or computer keyboard.');
  let access;try{access=await navigator.requestMIDIAccess({sysex:false});}catch{throw new MusicError('midi_permission','MIDI permission was denied. You can still use the on-screen keyboard.');}
  const bindings=new Map();const bind=()=>{for(const [port,fn]of bindings)if(port.state!=='connected'){port.removeEventListener('midimessage',fn);bindings.delete(port);onDisconnect?.();}for(const port of access.inputs.values())if(!bindings.has(port)&&port.state==='connected'){const fn=e=>{const [status,a,b]=e.data,kind=status>>4,channel=status&15;if(kind===9&&b)noteOn?.(a,b/127,`midi:${port.id}:${channel}:${a}`);else if(kind===8||kind===9)noteOff?.(`midi:${port.id}:${channel}:${a}`);else if(kind===11&&a===64)sustain?.(b>=64);else if(kind===11&&[120,123].includes(a))onDisconnect?.();else if(kind===14)pitchBend?.((a|(b<<7))-8192);};port.addEventListener('midimessage',fn);bindings.set(port,fn);}};
  bind();access.addEventListener('statechange',bind);return {inputs:access.inputs.size,close(){bindings.forEach((fn,port)=>port.removeEventListener('midimessage',fn));bindings.clear();access.removeEventListener('statechange',bind);onDisconnect?.();}};
}
