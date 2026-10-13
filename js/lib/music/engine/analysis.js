import { number, MusicError } from './model.js';
import { encodeWav } from './export.js';
// These pure functions also serve Video Editor waveforms and deterministic tests.
export function waveformPeaks(samples,bins=1000){const stride=Math.max(1,Math.ceil(samples.length/bins));return Array.from({length:Math.min(bins,samples.length)},(_,i)=>{let peak=0;for(let j=i*stride;j<Math.min(samples.length,(i+1)*stride);j++)peak=Math.max(peak,Math.abs(samples[j]));return peak;});}
export function spectrum(samples,size=2048){
  const re=new Float64Array(size),im=new Float64Array(size);for(let i=0;i<size;i++)re[i]=(samples[i]||0)*(.5-.5*Math.cos(2*Math.PI*i/(size-1)));
  for(let i=1,j=0;i<size;i++){let bit=size>>1;for(;j&bit;bit>>=1)j^=bit;j^=bit;if(i<j)[re[i],re[j]]=[re[j],re[i]];}
  for(let length=2;length<=size;length<<=1){const angle=-2*Math.PI/length;for(let i=0;i<size;i+=length)for(let j=0;j<length/2;j++){const c=Math.cos(angle*j),s=Math.sin(angle*j),a=i+j,b=a+length/2,tr=re[b]*c-im[b]*s,ti=re[b]*s+im[b]*c;re[b]=re[a]-tr;im[b]=im[a]-ti;re[a]+=tr;im[a]+=ti;}}
  return Array.from({length:size/2},(_,i)=>20*Math.log10(Math.max(1e-7,Math.hypot(re[i],im[i])*2/size)));
}
export function estimatePitch(samples,sampleRate){
  const step=Math.max(1,Math.floor(sampleRate/12000)),data=Float32Array.from(samples.filter((_v,i)=>i%step===0)),rate=sampleRate/step;let energy=0;for(const v of data)energy+=v*v;if(energy/data.length<1e-7)return {hz:null,confidence:0,method:'autocorrelation',limitation:'No clear pitched sound.'};
  const min=Math.max(2,Math.floor(rate/1500)),max=Math.min(Math.floor(rate/50),data.length/2),correlations=[];
  for(let lag=min;lag<=max;lag++){let sum=0,a=0,b=0;for(let i=0;i<data.length-max;i++){sum+=data[i]*data[i+lag];a+=data[i]**2;b+=data[i+lag]**2;}correlations[lag]=sum/Math.sqrt(a*b||1);}
  let best=-1,lagBest=0;for(let lag=min+1;lag<max;lag++)if(correlations[lag]>.65&&correlations[lag]>correlations[lag-1]&&correlations[lag]>=correlations[lag+1]&&(correlations[lag]>best+.03||lagBest===0)){best=correlations[lag];lagBest=lag;if(best>.99)break;}
  if(!lagBest)return {hz:null,confidence:Math.max(0,best),method:'autocorrelation',limitation:'A single dominant pitch could not be found.'};const a=correlations[lagBest-1],b=correlations[lagBest],c=correlations[lagBest+1],delta=(a-c)/(2*(a-2*b+c)||1);return {hz:rate/(lagBest+delta),confidence:Math.min(1,best),method:'autocorrelation',limitation:'Estimates one dominant pitch; chords, drums and changing notes can be ambiguous.'};
}
export function estimateTempo(samples,sampleRate){
  const hop=Math.max(1,Math.floor(sampleRate*.01)),frames=Math.min(6000,Math.floor(samples.length/hop)),energy=[],onsets=[];let previous=0;
  for(let i=0;i<frames;i++){let value=0;for(let j=i*hop;j<(i+1)*hop;j++)value+=samples[j]**2;energy.push(Math.sqrt(value/hop));onsets.push(Math.max(0,energy[i]-previous));previous=energy[i];}
  const scores=[];let best=0,bestWeighted=0,bpm=0;for(let tempo=60;tempo<=180;tempo++){const lag=Math.round(60/tempo/.01);let sum=0,norm=0;for(let i=lag;i<onsets.length;i++){sum+=onsets[i]*onsets[i-lag];norm+=onsets[i]**2;}const score=sum/(norm||1),weighted=score*(1-.08*Math.abs(Math.log2(tempo/120)));scores.push({bpm:tempo,score});if(weighted>bestWeighted){bestWeighted=weighted;best=score;bpm=tempo;}}
  const alternatives=scores.filter(s=>Math.abs(s.bpm-bpm)>8).sort((a,b)=>b.score-a.score).slice(0,3).map(s=>s.bpm);return {bpm:best>.08?bpm:null,confidence:Math.min(1,best),alternatives,method:'onset-energy autocorrelation',limitation:'Estimated from the first minute. Half-time, double-time and irregular recordings may be ambiguous.'};
}
export function analyseAudio(channels,sampleRate,{silenceDb=-50}={}){
  const frames=channels[0].length,mono=new Float32Array(frames);let peak=0,sum=0;for(const c of channels)for(let i=0;i<frames;i++){mono[i]+=c[i]/channels.length;peak=Math.max(peak,Math.abs(c[i]));sum+=c[i]**2;}
  const rms=Math.sqrt(sum/(frames*channels.length)),hop=Math.max(1,Math.floor(sampleRate*.05)),threshold=10**(silenceDb/20),silences=[];let start=null;
  for(let at=0;at<frames;at+=hop){let power=0;for(let i=at;i<Math.min(frames,at+hop);i++)power+=mono[i]**2;const quiet=Math.sqrt(power/hop)<threshold;if(quiet&&start===null)start=at/sampleRate;if(!quiet&&start!==null){if(at/sampleRate-start>=.2)silences.push({start,end:at/sampleRate});start=null;}}if(start!==null&&frames/sampleRate-start>=.2)silences.push({start,end:frames/sampleRate});
  let loud=0;for(let i=0;i<Math.min(frames,sampleRate*10);i+=hop){if(mono[i]**2>mono[loud]**2)loud=i;}const section=mono.slice(loud,Math.min(frames,loud+8192)),bins=2048,spectrogram=[];for(let i=0;i<64;i++){const at=Math.floor(i*Math.max(0,frames-bins)/63);spectrogram.push(spectrum(mono.subarray(at,at+bins),bins).filter((_v,index)=>index%4===0));}
  return {duration:frames/sampleRate,channels:channels.length,sampleRate,peak,peakDb:peak?20*Math.log10(peak):null,rms,rmsDb:rms?20*Math.log10(rms):null,silences,waveform:waveformPeaks(mono),spectrum:spectrum(section),spectrogram,pitch:estimatePitch(section,sampleRate),tempo:estimateTempo(mono,sampleRate)};
}
export function processAudio(channels,sampleRate,{start=0,end=channels[0].length/sampleRate,gain=1,normalize=false,fadeIn=0,fadeOut=0,mono=false}={}){
  number(start,0,channels[0].length/sampleRate,'Start');number(end,start,channels[0].length/sampleRate,'End');number(gain,0,3,'Gain');number(fadeIn,0,end-start,'Fade in');number(fadeOut,0,end-start,'Fade out');if(end<=start)throw new MusicError('invalid_input','Choose an audio region with a positive duration.');
  const first=Math.floor(start*sampleRate),last=Math.min(channels[0].length,Math.ceil(end*sampleRate));let result=channels.map(c=>c.slice(first,last));if(mono){const mix=new Float32Array(last-first);for(const c of result)for(let i=0;i<mix.length;i++)mix[i]+=c[i]/result.length;result=[mix];}
  let peak=0;for(const c of result)for(const v of c)peak=Math.max(peak,Math.abs(v));const multiplier=normalize&&peak ? .98/peak : 1;
  for(const c of result)for(let i=0;i<c.length;i++)c[i]=Math.max(-.99,Math.min(.99,c[i]*gain*multiplier*Math.min(1,fadeIn?i/(sampleRate*fadeIn):1,fadeOut?(c.length-1-i)/(sampleRate*fadeOut):1)));
  return result;
}
export function audioTask(buffer,{signal,onProgress=()=>{},operation='analyse',options={}}={}){
  if(signal?.aborted)return Promise.reject(new DOMException('Cancelled','AbortError'));
  if(typeof Worker==='undefined')return Promise.reject(new MusicError('unsupported','Audio analysis workers are unavailable in this browser.'));
  const worker=new Worker(new URL('./analysis-worker.js',import.meta.url),{type:'module'}),channels=Array.from({length:buffer.numberOfChannels},(_,i)=>buffer.getChannelData(i).slice());
  return new Promise((resolve,reject)=>{const close=()=>{worker.terminate();signal?.removeEventListener('abort',cancel);},cancel=()=>{close();reject(new DOMException('Cancelled','AbortError'));};signal?.addEventListener('abort',cancel,{once:true});worker.onerror=()=>{close();reject(new MusicError('analysis','Audio processing could not finish. Try a shorter recording.'));};worker.onmessage=e=>{if(e.data.progress!=null){onProgress(e.data.progress);return;}close();if(e.data.error)reject(new MusicError('analysis',e.data.error));else resolve(e.data.result);};worker.postMessage({channels,sampleRate:buffer.sampleRate,operation,options},channels.map(c=>c.buffer));});
}
export async function processedWav(buffer,options={},context={}){return audioTask(buffer,{...context,operation:'wav',options});}
export async function detectAudio(blob){const bytes=new Uint8Array(await blob.slice(0,16).arrayBuffer()),s=new TextDecoder().decode(bytes);return s.startsWith('RIFF')&&s.slice(8,12)==='WAVE'||s.startsWith('fLaC')||s.startsWith('OggS')||s.startsWith('ID3')||bytes[0]===255&&(bytes[1]&224)===224||s.slice(4,8)==='ftyp'||s.startsWith('FORM')&&['AIFF','AIFC'].includes(s.slice(8,12));}
