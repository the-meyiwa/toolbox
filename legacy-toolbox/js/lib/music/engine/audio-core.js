import { MusicError, number } from './model.js';

const bounded = (n, fallback, min, max) => Math.max(min,Math.min(max,Number.isFinite(n)?n:fallback));
export function effectChain(ac, effects=[], destination=ac.destination) {
  const input=ac.createGain(), nodes=[input]; let end=input;
  const add=node=>{end.connect(node);end=node;nodes.push(node);return node;};
  for(const effect of effects.filter(e=>e.enabled!==false)){
    const e=effect;
    if(e.type==='gain')add(ac.createGain()).gain.value=bounded(e.value,1,0,2);
    if(e.type==='pan'){const n=ac.createStereoPanner();n.pan.value=bounded(e.value,0,-1,1);add(n);}
    if(e.type==='filter'||e.type==='eq'){const n=ac.createBiquadFilter();n.type=e.type==='eq'?'peaking':'lowpass';n.frequency.value=bounded(e.frequency,1800,20,ac.sampleRate/2-1);n.Q.value=bounded(e.q,1,.1,20);n.gain.value=bounded(e.gain,0,-24,24);add(n);}
    if(e.type==='compressor'||e.type==='limiter'){const n=ac.createDynamicsCompressor();n.threshold.value=bounded(e.threshold,e.type==='limiter'?-3:-18,-60,0);n.ratio.value=e.type==='limiter'?20:bounded(e.ratio,4,1,20);n.attack.value=.003;n.release.value=.15;add(n);}
    if(e.type==='distortion'){const n=ac.createWaveShaper(),curve=new Float32Array(1024),drive=bounded(e.drive,2,1,20);for(let i=0;i<curve.length;i++){const x=2*i/(curve.length-1)-1;curve[i]=Math.tanh(x*drive)/Math.tanh(drive);}n.curve=curve;n.oversample='2x';add(n);}
    if(e.type==='delay'||e.type==='reverb'){
      const dry=ac.createGain(),wet=ac.createGain(),mix=ac.createGain();dry.gain.value=1;wet.gain.value=bounded(e.mix,.2,0,.8);end.connect(dry).connect(mix);end.connect(wet);
      if(e.type==='delay'){const delay=ac.createDelay(2),feedback=ac.createGain();delay.delayTime.value=bounded(e.time,.25,.01,2);feedback.gain.value=bounded(e.feedback,.25,0,.7);wet.connect(delay).connect(mix);delay.connect(feedback).connect(delay);nodes.push(delay,feedback);}
      else{const convolver=ac.createConvolver(),length=Math.ceil(ac.sampleRate*bounded(e.time,1,.1,3)),buffer=ac.createBuffer(2,length,ac.sampleRate);for(let c=0;c<2;c++){const data=buffer.getChannelData(c);let seed=11+c;for(let i=0;i<length;i++){seed=(1664525*seed+1013904223)>>>0;data[i]=(seed/2**32*2-1)*Math.pow(1-i/length,2);}}convolver.buffer=buffer;wet.connect(convolver).connect(mix);nodes.push(convolver);}
      nodes.push(dry,wet,mix);end=mix;
    }
    if(e.type==='analyser'){const n=ac.createAnalyser();n.fftSize=2048;add(n);}
  }
  end.connect(destination);
  return {input,nodes,dispose(){nodes.forEach(n=>{try{n.disconnect();}catch{/* disconnected */}});}};
}

// Authored procedural one-shot drum samples. No network or licensed kit is required.
export function drumBuffer(ac, instrument='kick', kit='studio') {
  const seconds={kick:.5,snare:.24,clap:.22,hat:.1,percussion:.18}[instrument]??.18,length=Math.ceil(ac.sampleRate*seconds),b=ac.createBuffer(1,length,ac.sampleRate),data=b.getChannelData(0);let seed=kit==='soft'?919:41,last=0;
  for(let i=0;i<length;i++){
    const t=i/ac.sampleRate;seed=(1664525*seed+1013904223)>>>0;const noise=seed/2**32*2-1,high=noise-last;last=noise;
    if(instrument==='kick'){const phase=2*Math.PI*(48*t+90*.025*(1-Math.exp(-t/.025)));data[i]=Math.sin(phase)*Math.exp(-t*12);}
    else if(instrument==='snare')data[i]=(.55*noise+.35*Math.sin(2*Math.PI*180*t))*Math.exp(-t*22);
    else if(instrument==='clap'){const bursts=[0,.009,.019].reduce((v,s)=>v+(t>=s?Math.exp(-(t-s)*75):0),0);data[i]=high*.2*bursts;}
    else if(instrument==='hat')data[i]=high*.28*Math.exp(-t*(kit==='soft'?75:45));
    else data[i]=Math.sin(2*Math.PI*420*t)*Math.exp(-t*30)*.65;
    if(kit==='soft')data[i]*=.7;
  }
  return b;
}
export function scheduleVoice(ac, destination, {pitch=60,velocity=.75,instrument='piano',when=ac.currentTime,duration=1,buffer,offset=0,rate=1,live=false,settings,midiEvents=[]}={}){
  number(pitch,0,127,'Pitch');number(velocity,.001,1,'Velocity');const gain=ac.createGain(),sources=[],extra=[];gain.connect(destination);
  const start=Math.max(ac.currentTime,when),release=settings?.release??(instrument==='pad'?.25:.07),peak=velocity*.16,attack=live?(settings?.attack??.008):Math.min(settings?.attack??.008,duration*.3);
  gain.gain.setValueAtTime(.00001,start);gain.gain.linearRampToValueAtTime(peak,start+attack);
  if(!live){gain.gain.setValueAtTime(peak*.65,start+Math.max(.01,duration-.005));gain.gain.linearRampToValueAtTime(.00001,start+duration+release);}
  if(buffer){const source=ac.createBufferSource();source.buffer=buffer;source.playbackRate.value=rate;source.connect(gain);source.start(start,Math.max(0,offset));sources.push(source);}
  else{
    const frequency=440*2**((pitch-69)/12),partials=instrument==='organ'?[[1,1],[2,.35],[3,.18]]:instrument==='piano'||instrument==='electric-piano'?[[1,1],[2,.32],[3,.12]]:[[1,1]];
    const filter=ac.createBiquadFilter();filter.type='lowpass';filter.frequency.value=settings?.cutoff??(instrument==='bass'?1400:instrument==='pad'?2200:10000);filter.connect(gain);extra.push(filter);
    for(const [multiple,level]of partials){const o=ac.createOscillator(),g=ac.createGain();o.type=settings?.waveform??(instrument==='lead'?'sawtooth':instrument==='organ'?'sine':['pad','electric-piano'].includes(instrument)?'triangle':'sine');o.frequency.value=Math.min(ac.sampleRate/2-1,frequency*multiple);g.gain.value=level;o.connect(g).connect(filter);o.start(start);sources.push(o);extra.push(g);}
  }
  if(midiEvents.length){const control=ac.createGain(),pan=ac.createStereoPanner();gain.disconnect();gain.connect(control).connect(pan).connect(destination);extra.push(control,pan);let volume=1,expression=1;
    for(const e of midiEvents.sort((a,b)=>a.when-b.when)){const at=Math.max(start,e.when);if(at>start+duration+release)continue;if(e.type==='pitch-bend'){const cents=(e.value-8192)/8192*200;sources.forEach(source=>source.detune?.setValueAtTime(cents,at));}else if(e.type==='controller'){if(e.controller===7)volume=e.value/127;if(e.controller===11)expression=e.value/127;if([7,11].includes(e.controller))control.gain.setValueAtTime(volume*expression,at);if(e.controller===10)pan.pan.setValueAtTime((e.value-64)/64,at);}}
  }
  let stopped=false,remaining=sources.length;
  const dispose=()=>{gain.disconnect();extra.forEach(n=>n.disconnect());};
  sources.forEach(source=>{if(!live)source.stop(start+duration+release+.01);source.onended=()=>{source.disconnect();if(--remaining===0)dispose();};});
  return {gain,sources,stop(at=ac.currentTime){if(stopped)return;stopped=true;const end=Math.max(ac.currentTime,at);gain.gain.cancelScheduledValues(end);gain.gain.setTargetAtTime(.00001,end,.015);sources.forEach(s=>{try{s.stop(end+.08);}catch{/* already ended */}});}};
}
let shared;
export function audioCore(){return shared||=new AudioCore();}
export class AudioCore {
  constructor(){this.context=null;this.voices=new Set();this.drums=new Map();this.routes=new Map();this.sustained=new Set();this.sustain=false;this.statusListeners=new Set();}
  getContext(){
    if(!this.context||this.context.state==='closed'){
      const AC=globalThis.AudioContext||globalThis.webkitAudioContext;if(!AC)throw new MusicError('unsupported','Audio playback is unavailable in this browser.');
      this.context=new AC({latencyHint:'interactive'});this.master=this.context.createGain();this.master.gain.value=.8;this.output=effectChain(this.context,[{type:'limiter',threshold:-3}],this.context.destination);this.master.connect(this.output.input);
      this.context.onstatechange=()=>{if(this.context.state!=='running')this.allOff();this.statusListeners.forEach(fn=>fn(this.context.state));};
    }
    return this.context;
  }
  async resume(){const ac=this.getContext();if(ac.state!=='running'){let timer;try{await Promise.race([ac.resume(),new Promise((_resolve,reject)=>{timer=setTimeout(()=>reject(new MusicError('suspended','Tap Play to enable audio.')),1500);})]);}finally{clearTimeout(timer);}}if(ac.state!=='running')throw new MusicError('suspended','Tap Play to enable audio.');return ac;}
  onStatus(fn){this.statusListeners.add(fn);return()=>this.statusListeners.delete(fn);}
  route(track,namespace='live'){const ac=this.getContext(),key=`${namespace}:${track.id}`;let route=this.routes.get(key);const effectKey=JSON.stringify(track.effects);if(route&&route.effectKey!==effectKey){route.gain.disconnect();route.pan.disconnect();route.fx.dispose();this.routes.delete(key);route=null;}if(!route){const gain=ac.createGain(),pan=ac.createStereoPanner(),fx=effectChain(ac,track.effects,this.master);gain.gain.value=track.volume;pan.pan.value=track.pan;gain.connect(pan).connect(fx.input);route={input:gain,gain,pan,fx,effectKey};this.routes.set(key,route);}if(route.volume!==track.volume){route.gain.gain.setValueAtTime(track.volume,ac.currentTime);route.volume=track.volume;}if(route.panning!==track.pan){route.pan.pan.setValueAtTime(track.pan,ac.currentTime);route.panning=track.pan;}return route;}
  clearRoutes(namespace=null){for(const [key,r]of this.routes)if(namespace===null||key.startsWith(namespace+':')){r.gain.disconnect();r.pan.disconnect();r.fx.dispose();this.routes.delete(key);}}
  play(options={},destination=this.master){const ac=this.getContext();if(!destination)destination=this.master;let buffer=options.buffer;if(['kick','snare','clap','hat','percussion'].includes(options.instrument)){const key=`${options.instrument}:${options.kit||'studio'}`;if(!this.drums.has(key))this.drums.set(key,drumBuffer(ac,options.instrument,options.kit));buffer=this.drums.get(key);}while(this.voices.size>=96){const old=this.voices.values().next().value;old.stop();this.voices.delete(old);}const v=scheduleVoice(ac,destination,{...options,buffer});this.voices.add(v);const previous=v.sources[0].onended;v.sources[0].onended=()=>{previous?.();this.voices.delete(v);};return v;}
  noteOff(voice){if(this.sustain)this.sustained.add(voice);else{voice?.stop();this.voices.delete(voice);}}
  setSustain(on){this.sustain=!!on;if(!on){this.sustained.forEach(v=>v.stop());this.sustained.clear();}}
  allOff(){this.voices.forEach(v=>v.stop());this.voices.clear();this.sustained.clear();this.sustain=false;}
  async decode(blob,{signal}={}){if(signal?.aborted)throw new DOMException('Cancelled','AbortError');if(!(blob instanceof Blob)||!blob.size||blob.size>64*1024*1024)throw new MusicError('file_size','Choose an audio file smaller than 64 MB.');try{const ac=this.getContext(),buffer=await ac.decodeAudioData(await blob.arrayBuffer());if(signal?.aborted)throw new DOMException('Cancelled','AbortError');if(buffer.duration>1800||buffer.length*buffer.numberOfChannels>24_000_000)throw new MusicError('audio_size','This recording is too long for browser editing. Choose a shorter excerpt.');return buffer;}catch(error){if(error.code||error.name==='AbortError')throw error;throw new MusicError('decode','This browser could not decode the audio. Try a WAV file or another supported recording.');}}
  latency(){const ac=this.getContext();return {base:ac.baseLatency??null,output:ac.outputLatency??null,sampleRate:ac.sampleRate};}
}
