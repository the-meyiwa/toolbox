import * as T from '../theory.js';
import { PPQ, MusicError } from './model.js';
import { COUNTERPOINT } from '../examples.js';

// A deliberately bounded teaching generator: two-voice, note-against-note counterpoint.
// It verifies consonance and forbidden parallels; it does not promise a full species/fugue composer.
export function counterpointRules(lower,upper){const issues=[];for(let i=0;i<lower.length;i++){
  const interval=upper[i]-lower[i],pc=((interval%12)+12)%12;if(interval<3||interval>24||![0,3,4,7,8,9].includes(pc))issues.push({index:i,rule:'consonance or voice crossing'});
  if(i){const previous=(upper[i-1]-lower[i-1])%12,motionUpper=Math.sign(upper[i]-upper[i-1]),motionLower=Math.sign(lower[i]-lower[i-1]);if([0,7].includes(pc)&&pc===previous&&motionUpper===motionLower&&motionUpper!==0)issues.push({index:i,rule:'parallel fifths or octaves'});if([0,7].includes(pc)&&motionUpper===motionLower&&motionUpper!==0&&Math.abs(upper[i]-upper[i-1])>2)issues.push({index:i,rule:'direct perfect interval'});if(Math.abs(upper[i]-upper[i-1])>7||Math.abs(upper[i]-upper[i-1])===6)issues.push({index:i,rule:'large or tritone melodic leap'});}
}return issues;}
export function generateCounterpoint({tonic='G3',scale='natural-minor',cantus,beatLength=1}={}){
  const root=T.parseNote(tonic);if(!root||!T.SCALES[scale]||!Number.isFinite(beatLength)||beatLength<=0||beatLength>8)throw new MusicError('invalid_input','Choose a valid key, scale and note length.');
  const degrees=T.scaleNotes(root,scale),source=T.scaleNotes('C3','major'),sourceRoot=T.midi(source[0]);
  const lower=cantus||COUNTERPOINT.events.filter(e=>e.voice===1).map(e=>{const note=T.parseNote(e.note),pitch=T.midi(note),degree=source.findIndex(n=>T.pc(n)===pitch%12),octave=Math.floor((pitch-sourceRoot)/12);return T.midi(degrees[degree])+octave*12;});
  if(!lower.length||lower.length>64||lower.some(n=>!Number.isInteger(n)||n<21||n>88))throw new MusicError('invalid_input','Use 1–64 piano notes for the main melody.');
  const pcs=new Set(degrees.map(T.pc)),line=[];let attempts=0;
  function search(index){if(index===lower.length)return true;if(++attempts>20000)return false;const bass=lower[index],previous=line.at(-1),bassMotion=index?bass-lower[index-1]:0;
    const candidates=Array.from({length:22},(_,i)=>bass+i+3).filter(n=>n<=108&&pcs.has(n%12)&&[0,3,4,7,8,9].includes((n-bass)%12)&&(![0,lower.length-1].includes(index)||[0,7].includes((n-bass)%12)));
    candidates.sort((a,b)=>{const score=n=>(previous==null?Math.abs(n-bass-12):Math.abs(n-previous)+(Math.sign(n-previous)===Math.sign(bassMotion)&&bassMotion?3:0));return score(a)-score(b)||a-b;});
    for(const note of candidates){line.push(note);if(!counterpointRules(lower.slice(0,index+1),line).length&&search(index+1))return true;line.pop();}return false;
  }
  if(!search(0))throw new MusicError('counterpoint_constraints','A suitable counterpoint could not be found for this melody. Try a shorter or smoother main line.');
  const duration=Math.max(1,Math.round(beatLength*PPQ));return {lower,upper:line,notes:lower.map((pitch,i)=>({pitch,tick:i*duration,duration,velocity:.65})),counterNotes:line.map((pitch,i)=>({pitch,tick:i*duration,duration,velocity:.65})),explanation:'Two independent melodies sound together. This teaching example uses consonant intervals, avoids crossing, parallel fifths and octaves, and large upper-voice leaps.',verification:{consonance:true,forbiddenParallels:0,method:'deterministic two-voice rules'},limitations:'Note-against-note teaching counterpoint; not a complete implementation of all species-counterpoint rules.'};
}
export function rekeyScore(events,{sourceTonic='C4',sourceScale='major',targetTonic='G4',targetScale='natural-minor'}={}){
  const from=T.scaleNotes(sourceTonic,sourceScale),to=T.scaleNotes(targetTonic,targetScale),base=T.midi(from[0]);
  return events.map(event=>{const note=T.parseNote(event.note);if(!note)throw new MusicError('invalid_input','The sheet contains an unreadable note. Confirm its pitch first.');const pitch=T.midi(note),degree=from.findIndex(n=>T.pc(n)===T.pc(note));if(degree<0)throw new MusicError('chromatic_score','This passage contains accidentals outside the source scale. Specify their intended pitches in the new key instead of guessing.');return {...event,note:T.noteName(T.spellPc(T.midi(to[degree])+Math.floor((pitch-base)/12)*12,Math.floor((T.midi(to[degree])+Math.floor((pitch-base)/12)*12)/12)-1),{octave:true})};});
}
