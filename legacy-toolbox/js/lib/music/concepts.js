import * as T from './theory.js';
import { COUNTERPOINT, validateExample } from './examples.js';

const melody = ['C4','D4','E4','G4','E4','D4','C4','C4'];
const events = (notes = melody, duration = 1) => notes.map((note,i) => ({note,beat:i*duration,duration:duration*.9,voice:0}));
const demo = (title, explanation, notes = melody) => ({title,explanation:explanation+' This is a composed teaching example played with recorded piano samples.',tempo:100,voices:['Piano'],events:events(notes)});
export const CONCEPTS = {
  counterpoint: COUNTERPOINT,
  ostinato: {...demo('Ostinato','A short pattern repeats while the upper melody changes.'),voices:['Melody','Repeated pattern'],events:[...events(melody),...Array.from({length:16},(_,i)=>({note:['C3','G3','E3','G3'][i%4],beat:i*.5,duration:.45,voice:1}))]},
  accelerando: {...demo('Accelerando','The same pulse gradually gets faster.'),events:melody.map((note,i)=>({note,beat:[0,1.4,2.65,3.75,4.7,5.5,6.15,6.65][i],duration:.4,voice:0}))},
  ritardando: {...demo('Ritardando','The pulse gradually slows down.'),events:melody.map((note,i)=>({note,beat:[0,.5,1.15,1.95,2.9,4,5.25,6.65][i],duration:.45,voice:0}))},
  crescendo: {...demo('Crescendo','Repeated notes gradually become louder.'),events:events(Array(8).fill('C4')).map((e,i)=>({...e,velocity:.15+i*.11}))},
  diminuendo: {...demo('Diminuendo','Repeated notes gradually become softer.'),events:events(Array(8).fill('C4')).map((e,i)=>({...e,velocity:.95-i*.11}))},
  staccato: {...demo('Staccato','Notes are short and detached.'),events:events().map(e=>({...e,duration:.2}))},
  legato: {...demo('Legato','Notes connect smoothly, with slightly overlapping releases.'),events:events().map(e=>({...e,duration:1.03}))},
  arpeggio: demo('Arpeggio','The notes of a chord sound one after another.',['C4','E4','G4','C5','G4','E4','C4']),
  syncopation: {...demo('Syncopation','Accents fall between the steady bass pulses.'),voices:['Offbeat melody','Pulse'],events:[...events().map(e=>({...e,beat:e.beat+.5,velocity:.9})),...events(Array(8).fill('C3')).map(e=>({...e,voice:1,velocity:.3}))]},
  canon: {...demo('Canon','The second voice imitates the same melody two beats later.'),voices:['Leader','Follower'],events:[...events(),...events().map(e=>({...e,beat:e.beat+2,voice:1,note:e.note.replace('4','3')}))]},
  drone: {...demo('Drone','A sustained bass note supports a changing melody.'),voices:['Melody','Drone'],events:[...events(),{note:'C3',beat:0,duration:8,voice:1}]},
  trill: {...demo('Trill','Two adjacent notes alternate rapidly.'),events:events(Array.from({length:16},(_,i)=>i%2?'D4':'C4'),.25)},
  tremolo: {...demo('Tremolo','A single note repeats rapidly.'),events:events(Array(16).fill('C4'),.25)},
  polyrhythm: {...demo('Three against two','Three evenly spaced notes fit over the same span as two.'),voices:['Three','Two'],events:[...events(Array(12).fill('G4'),2/3),...events(Array(8).fill('C3')).map(e=>({...e,voice:1}))]},
};
const chordDemo=(title,notes,explanation)=>({...demo(title,explanation,notes),events:events(notes).map(e=>({...e,beat:0,duration:3}))});
Object.assign(CONCEPTS,{
  consonance:chordDemo('Consonance',['C4','G4'],'A perfect fifth sounds relatively stable.'),
  dissonance:chordDemo('Dissonance',['C4','Db4'],'Adjacent notes produce a tense minor second.'),
  unison:chordDemo('Unison',['C4','C4'],'Both voices sound the same pitch.'),
  octave:chordDemo('Octave',['C4','C5'],'These pitches share a note name, twelve semitones apart.'),
  'major triad':chordDemo('Major triad',['C4','E4','G4'],'A major third and perfect fifth sit above the root.'),
  'minor triad':chordDemo('Minor triad',['C4','Eb4','G4'],'Lowering the third changes a major triad into a minor triad.'),
  'diminished triad':chordDemo('Diminished triad',['C4','Eb4','Gb4'],'The third and fifth are both lowered.'),
  'augmented triad':chordDemo('Augmented triad',['C4','E4','G#4'],'Two major thirds create an augmented fifth.'),
  'dominant seventh':chordDemo('Dominant seventh',['G3','B3','D4','F4'],'The tritone between B and F creates tension that can resolve to C.'),
  'perfect cadence':{...demo('Perfect cadence','Dominant harmony resolves to the tonic.'),events:[...['G3','B3','D4'].map(note=>({note,beat:0,duration:1.8,voice:0})),...['C4','E4','G4'].map(note=>({note,beat:2,duration:3,voice:0}))]},
  'plagal cadence':{...demo('Plagal cadence','The subdominant chord moves to the tonic.'),events:[...['F3','A3','C4'].map(note=>({note,beat:0,duration:1.8,voice:0})),...['C4','E4','G4'].map(note=>({note,beat:2,duration:3,voice:0}))]},
  'deceptive cadence':{...demo('Deceptive cadence','The dominant resolves to the minor sixth chord instead of the tonic.'),events:[...['G3','B3','D4'].map(note=>({note,beat:0,duration:1.8,voice:0})),...['A3','C4','E4'].map(note=>({note,beat:2,duration:3,voice:0}))]},
});
const aliases = { decrescendo:'diminuendo', rallentando:'ritardando', imitation:'canon', 'poly rhythm':'polyrhythm', 'broken chord':'arpeggio', 'authentic cadence':'perfect cadence', cadence:'perfect cadence', major:'C major',minor:'C minor' };
export function conceptExample(value) {
  const text=String(value||'').trim().replace(/^(?:a|an|the)\s+/i,'').toLowerCase().replace(/♯/g,'#').replace(/♭/g,'b');
  const normalized=(aliases[text]||text).toLowerCase();
  const named=CONCEPTS[normalized];
  if(named) return validateExample(named);
  const key=/^([a-g])([#b]?)\s+(major|minor)(?:\s+(scale|chord|triad|key))?$/.exec(normalized);
  if(!key) {
    const interval=T.INTERVALS.find(i=>i.name.toLowerCase()===text);
    if(!interval) return null;
    const second=T.noteName(T.transpose(T.parseNote('C4'),interval.id),{octave:true});
    return validateExample({...demo(interval.name,'Hear the two pitches separately, then together.'),events:[{note:'C4',beat:0,duration:1,voice:0},{note:second,beat:1,duration:1,voice:0},{note:'C4',beat:3,duration:2,voice:0},{note:second,beat:3,duration:2,voice:0}]});
  }
  const tonic=key[1].toUpperCase()+key[2]+'4', minor=key[3]==='minor';
  const chord=['chord','triad'].includes(key[4]);
  const notes=chord?T.chordNotes(T.parseNote(tonic),minor?'m':''):T.scaleNotes(tonic,minor?'natural-minor':'major');
  if(!chord) notes.push({...notes[0],oct:notes[0].oct+1});
  const example=demo(`${key[1].toUpperCase()+key[2]} ${key[3]} ${chord?'chord':'scale'}`,chord?'Hear the three notes together.':'Hear the scale rise from the tonic to the octave.',notes.map(n=>T.noteName(n,{octave:true})));
  if(chord) example.events=example.events.map(e=>({...e,beat:0,duration:3}));
  return validateExample(example);
}

// Match a single, explicit example request; other music questions keep their tool workflow.
export function musicExampleRequest(text) {
  const raw=String(text||'').trim().replace(/[?.!]+$/,'');
  const match=/^(?:(?:please|pls)\s+)?(?:(?:can|could) you\s+)?(?:show|give|gimme|play|demonstrate|let me hear)(?:\s+me)?\s+(?:(?:a|an|the|some|musical|audible|playable|piano|sound)\s+)*(?:examples?\s+(?:of|for|in)\s+)?(.{1,60})$/i.exec(raw);
  if(match) return conceptExample(match[1].replace(/\s+(?:on|using|with) (?:a |the )?piano$/i,''));
  const question=/^what(?:'s| is) (?:a |an |the )?(.{1,40})$/i.exec(raw);
  return question?conceptExample(question[1]):null;
}
