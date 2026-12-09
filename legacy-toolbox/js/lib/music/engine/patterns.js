import { makeTrack, makeClip, PPQ, uid, number } from './model.js';
export const DRUM_LANES=[['Kick','kick',36],['Snare','snare',38],['Clap','clap',39],['Hi-hat','hat',42],['Percussion','percussion',56]];
export const PRESETS={
  'Basic beat':[[0,8],[4,12],[],[0,2,4,6,8,10,12,14],[]],
  'Four on the floor':[[0,4,8,12],[4,12],[4,12],[2,6,10,14],[]],
  'Half time':[[0,6,10],[8],[],[0,2,4,6,8,10,12,14],[3,11]],
  'Afrobeat pulse':[[0,6,8,14],[4,12],[],[0,2,3,6,8,10,11,14],[0,3,6,10,12]],
};
export function patternTracks({steps=16,preset='Basic beat',velocity=.75}={}){
  number(steps,4,64,'Pattern steps');if(!Number.isInteger(steps))throw new Error('Choose a whole pattern length.');const hits=PRESETS[preset]||PRESETS['Basic beat'];
  return DRUM_LANES.map(([name,instrument,pitch],index)=>{const track=makeTrack({name,instrument,channel:9}),notes=hits[index].filter(step=>step<steps).map(step=>({pitch,tick:step*PPQ/4,duration:PPQ/5,velocity,channel:9,probability:1}));track.clips.push(makeClip({name:'Pattern 1',length:steps*PPQ/4,notes}));return track;});
}
export function duplicatePattern(session,{pattern=0,at}={}){const clips=session.project.tracks.map(t=>({t,c:t.clips[pattern]})).filter(v=>v.c);const end=at??Math.max(...clips.map(v=>v.c.start+v.c.length));session.batch([...clips.map(({t,c})=>({type:'clip.duplicate',trackId:t.id,clipId:c.id,start:end})),{type:'project.update',patch:{loop:{enabled:true,start:0,end:Math.max(session.project.loop.end,end+(clips[0]?.c.length||PPQ*4))}}}]);}
