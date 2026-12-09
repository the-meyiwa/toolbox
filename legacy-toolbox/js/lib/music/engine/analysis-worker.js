import {encodeWav} from './export.js';
import { analyseAudio, processAudio } from './analysis.js';
self.onmessage=event=>{try{const {channels,sampleRate,operation,options}=event.data;self.postMessage({progress:.05});const result=operation==='wav'?encodeWav(processAudio(channels,sampleRate,options),sampleRate):operation==='process'?processAudio(channels,sampleRate,options):analyseAudio(channels,sampleRate,options);self.postMessage({result},Array.isArray(result)?result.map(c=>c.buffer):[]);}catch(error){self.postMessage({error:error.message||'Audio processing failed.'});}};
