import { PPQ, projectEnd, projectEvents, activeTracks, tickSeconds, secondsTick, uid, MusicError, barTicks } from './model.js';
import { audioCore } from './audio-core.js';

// Timers only refill the scheduling window. The AudioContext clock owns all event times.
export class Transport {
  constructor(core=audioCore()){this.core=core;this.id=uid();this.voices=new Set();this.state='stopped';this.tick=0;this.loop=true;this.metronome=false;this.countIn=0;this.timer=null;this.generation=0;this.listeners=new Set();this.unstatus=core.onStatus(state=>{if(state!=='running'&&this.state==='playing')this.pause();});}
  voice(options,destination){const v=this.core.play(options,destination);this.voices.add(v);const end=v.sources[0].onended;v.sources[0].onended=()=>{end?.();this.voices.delete(v);};return v;}
  subscribe(fn){this.listeners.add(fn);return()=>this.listeners.delete(fn);}
  notify(){this.listeners.forEach(fn=>fn(this.state));}
  position(){if(this.state!=='playing')return this.tick;const elapsed=Math.max(0,this.core.context.currentTime-this.origin),absolute=secondsTick(tickSeconds(this.tick,this.project.tempoMap)+elapsed,this.project.tempoMap);if(this.loop&&absolute>=this.end)return this.start+(absolute-this.start)%(this.end-this.start);return Math.min(this.end,absolute);}
  async play(project,{buffers=new Map(),from=this.tick,metronome=this.metronome,countIn=0}={}){
    this.stop(false);const generation=++this.generation;const ac=await this.core.resume();if(generation!==this.generation)return;this.core.transportOwner?.stop();this.core.transportOwner=this;this.project=project;this.buffers=buffers;this.tick=from;this.metronome=metronome;this.loop=project.loop.enabled;this.start=this.loop?project.loop.start:0;this.end=this.loop?project.loop.end:projectEnd(project);if(this.tick>=this.end||this.tick<this.start)this.tick=this.start;
    this.core.clearRoutes(this.id);this.core.master.gain.value=project.master.volume;this.tracks=new Map(activeTracks(project).map(t=>[t.id,t]));this.tracks.forEach(t=>this.core.route(t,this.id));
    this.events=projectEvents(project).filter(e=>e.tick>=this.start&&e.tick<this.end);this.origin=ac.currentTime+.04+countIn*60/project.tempoMap[0].bpm;this.cursor=this.tick;this.cycle=0;this.automationCursor=0;this.state='playing';this.notify();
    for(let i=0;i<countIn;i++)this.voice({pitch:i===0?88:81,instrument:'organ',velocity:.4,when:ac.currentTime+.04+i*60/project.tempoMap[0].bpm,duration:.04});
    this.error=null;this.lastClock=ac.currentTime;this.lastClockAt=performance.now();
    const fill=()=>{if(generation!==this.generation||this.state!=='playing')return;try{if(ac.currentTime!==this.lastClock){this.lastClock=ac.currentTime;this.lastClockAt=performance.now();}else if(performance.now()-this.lastClockAt>2500)throw new MusicError('audio_output','Audio output stopped. Check the device output and tap Play to resume.');this.schedule();this.timer=setTimeout(fill,25);}catch(error){this.stop(false);this.error=error;this.notify();}};fill();if(this.error)throw this.error;
  }
  at(tick,cycle=0){return this.origin+tickSeconds(tick,this.project.tempoMap)-tickSeconds(this.tick,this.project.tempoMap)+cycle*(tickSeconds(this.end,this.project.tempoMap)-tickSeconds(this.start,this.project.tempoMap));}
  schedule(){
    const ac=this.core.context,horizon=ac.currentTime+.12;
    // A suspended tab may miss its lookahead; resume at the current position, never replay a backlog.
    let loops=0;
    while(this.at(this.cursor,this.cycle)<horizon&&loops++<8){
      const cycleEnd=this.at(this.end,this.cycle),windowEnd=Math.min(horizon,cycleEnd),windowStart=this.at(this.cursor,this.cycle);
      for(const e of this.events){const when=this.at(e.tick,this.cycle);if(when<windowStart-1e-7||when>=windowEnd||when<ac.currentTime-.01)continue;const seed=[...e.id].reduce((n,c)=>(n*31+c.charCodeAt(0))>>>0,this.cycle+1)/2**32;if(seed>(e.probability??1))continue;const t=this.tracks.get(e.trackId);const buffer=t.instrument==='sample'?this.buffers.get(t.sampleAssetId):undefined;if(t.instrument==='sample'&&!buffer)throw new MusicError('missing_media','Locate the missing instrument sample.');this.voice({pitch:e.pitch,velocity:e.velocity,instrument:e.instrument,buffer,settings:t.settings,kit:t.settings?.kit,midiEvents:e.midiEvents.map(event=>({...event,when:this.at(event.tick,this.cycle)})),rate:t.instrument==='sample'?2**((e.pitch-(t.sampleRoot??60))/12):1,when,duration:Math.min(tickSeconds(e.tick+e.duration,this.project.tempoMap)-tickSeconds(e.tick,this.project.tempoMap),cycleEnd-when)},this.core.route(t,this.id).input);}
      for(const t of this.tracks.values()){
        const route=this.core.route(t,this.id);
        for(const a of t.automation){const when=this.at(a.tick,this.cycle);if(when>=windowStart&&when<windowEnd)(a.parameter==='pan'?route.pan.pan:route.gain.gain).linearRampToValueAtTime(a.value,Math.max(ac.currentTime,when));}
        for(const c of t.clips.filter(c=>c.assetId)){
          const when=this.at(c.start,this.cycle),initial=this.cursor===this.tick&&this.cycle===0&&c.start<this.tick&&c.start+c.length>this.tick;
          if(!initial&&(when<windowStart-1e-7||when>=windowEnd))continue;const buffer=this.buffers.get(c.assetId);if(!buffer)continue;const actual=initial?this.origin:when;if(actual<ac.currentTime-.01)continue;const offset=c.offset+(initial?(tickSeconds(this.tick,this.project.tempoMap)-tickSeconds(c.start,this.project.tempoMap))*c.rate:0),duration=Math.min(this.at(c.start+c.length,this.cycle)-actual,cycleEnd-actual,(buffer.duration-offset)/c.rate);if(duration>0)this.voice({instrument:'sample',buffer,offset,rate:c.rate,when:actual,duration,pitch:60,velocity:1},route.input);
        }
      }
      if(this.metronome){for(let i=0;i<this.project.meters.length;i++){const meter=this.project.meters[i],unit=PPQ*4/meter.denominator,end=Math.min(this.end,this.project.meters[i+1]?.tick??this.end);for(let beat=meter.tick+Math.max(0,Math.ceil((this.cursor-meter.tick)/unit))*unit;beat<end;beat+=unit){const when=this.at(beat,this.cycle);if(when>=windowEnd)break;if(when>=windowStart-1e-7&&when>=ac.currentTime)this.voice({pitch:(beat-meter.tick)%barTicks(meter)===0?88:81,velocity:.4,instrument:'organ',duration:.04,when});}}}
      if(windowEnd>=cycleEnd-1e-7){if(!this.loop){if(ac.currentTime>=cycleEnd){this.stop();return;}this.cursor=this.end;break;}this.cursor=this.start;this.cycle++;}
      else{this.cursor=secondsTick(tickSeconds(this.tick,this.project.tempoMap)+(windowEnd-this.origin)-this.cycle*(tickSeconds(this.end,this.project.tempoMap)-tickSeconds(this.start,this.project.tempoMap)),this.project.tempoMap);break;}
    }
    if(!this.loop&&ac.currentTime>=this.at(this.end)){this.stop();}
  }
  pause(){const position=this.position();this.stop(false);this.tick=position;this.state='paused';this.notify();}
  stop(reset=true){this.generation++;clearTimeout(this.timer);this.timer=null;this.voices.forEach(v=>v.stop());this.voices.clear();this.core.clearRoutes(this.id);if(this.core.transportOwner===this)this.core.transportOwner=null;this.state='stopped';if(reset)this.tick=0;this.notify();}
  async seek(tick){const playing=this.state==='playing';this.stop(false);this.tick=tick;if(playing)await this.play(this.project,{buffers:this.buffers,from:tick});}
  dispose(){this.stop();this.unstatus();this.listeners.clear();}
}
