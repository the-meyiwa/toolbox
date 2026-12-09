import {icon} from '../icons.js';
import * as T from './theory.js';
import { pianoSvg, staffSvg } from './widgets.js';
import { createSamplePlayer, PIANO_SOURCE } from './sampled-piano.js';
const esc = s => String(s ?? '').replace(/[&<>"']/g, c => ({'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'}[c]));

export function mountMusicExample(host, data) {
  const events = data.events || (data.chords?.length
    ? data.chords.flatMap((c, i) => c.notes.map(note => ({ note, beat: i * 2, duration: 1.8, voice: 0 })))
    : (data.notes || []).map((note, i) => ({ note, beat: data.mode === 'chord' ? 0 : i, duration: data.mode === 'chord' ? 3 : 0.85, voice: 0 })));
  if (!events.length) return () => {};
  const voices = data.voices || ['Piano'];
  const midis = events.map(e => T.midi(T.parseNote(e.note)));
  const from = Math.max(21, Math.floor(Math.min(...midis) / 12) * 12), to = Math.min(108, Math.max(from + 23, Math.ceil((Math.max(...midis) + 1) / 12) * 12 - 1));
  host.innerHTML = `${data.chords?.length ? '<div class="astc-ml-chords">' + data.chords.map((c,i) => '<button type="button" data-example-chord="' + i + '"><b>' + esc(c.numeral) + '</b><span>' + esc(c.symbol) + '</span><small>' + esc((c.names || []).join(' ')) + '</small></button>').join('') + '</div>' : ''}${data.relative ? '<p class="astc-muted">Relative key: ' + esc(data.relative) + ' · Scale: ' + esc((data.names || []).join(' ')) + '</p>' : ''}${data.candidates?.length > 1 ? '<p class="astc-muted">Also: ' + data.candidates.slice(1).map(c => esc(c.symbol)).join(', ') + '</p>' : ''}<section class="astc-music-player" aria-label="Playable music example">
    ${data.explanation ? `<p class="astc-ml-text">${esc(data.explanation)}</p>` : ''}
    <div class="astc-music-controls"><button type="button" class="astc-btn" data-music-play>${icon('play')} Play example</button><button type="button" class="astc-btn" data-music-stop disabled>Stop</button><label>Tempo <input type="range" min="30" max="240" value="${Number(data.tempo) || 100}" aria-label="Tempo in beats per minute"><output>${Number(data.tempo) || 100} BPM</output></label></div>
    ${voices.length > 1 ? `<div class="astc-music-voices"><button type="button" data-voice="all" aria-pressed="true">Together</button>${voices.map((v,i) => `<button type="button" data-voice="${i}" aria-pressed="false">${esc(v)}</button>`).join('')}</div>` : ''}
    <div class="astc-ml-scroll" ${voices.length > 1 ? 'hidden' : ''}>${staffSvg(data.mode === 'chord' ? [events.map(e => e.note)] : events.filter(e => e.voice === 0).map(e => e.note))}</div>
    ${voices.length > 1 ? `<div class="astc-music-score">${voices.map((v,i) => `<div><span>${esc(v)}</span><div class="astc-ml-scroll">${staffSvg(events.filter(e => e.voice === i).map(e => e.note), { clef: i ? 'bass' : 'treble' })}</div></div>`).join('')}</div>` : ''}
    <div class="astc-ml-scroll">${pianoSvg({ from, to, marks: new Map(midis.map((m,i) => [m,{ tone: events[i].voice ? 'on' : 'root', label: T.noteName(T.parseNote(events[i].note)) }])) })}</div>
    <p class="astc-muted" role="status" aria-live="polite">Ready · Select a key or play the example.</p>
    <small class="astc-music-credit">Recorded ${esc(PIANO_SOURCE.name)} · <a href="${PIANO_SOURCE.url}" target="_blank" rel="noopener noreferrer">${PIANO_SOURCE.author} · ${PIANO_SOURCE.license}</a>. Nearby recordings are pitch-shifted by at most one semitone.</small>
  </section>`;
  const player = createSamplePlayer(), status = host.querySelector('[role="status"]'), play = host.querySelector('[data-music-play]'), stop = host.querySelector('[data-music-stop]');
  let selected = 'all', serial = 0, disposed = false;
  const counts = new Map();
  host.querySelectorAll('[data-midi]').forEach(key => { key.setAttribute('tabindex','0'); key.setAttribute('aria-label', `Play ${T.noteName(T.parseNote(['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'][+key.dataset.midi % 12] + (Math.floor(+key.dataset.midi / 12)-1)), { octave:true })}`); });
  const reset = () => { counts.clear(); host.querySelectorAll('.is-sounding').forEach(k => k.classList.remove('is-sounding')); play.innerHTML=icon('play')+' Play example'; stop.disabled = true; };
  const halt = () => { serial++; player.stop(); reset(); status.textContent = 'Stopped · Ready to play.'; };
  const run = async notes => {
    const token = ++serial; reset(); stop.disabled = false; play.textContent = 'Loading…'; status.textContent = 'Loading recorded piano samples…';
    try {
      await player.play(notes, { tempo: +host.querySelector('input').value,
        onNote(e, on) { if (disposed) return; const m = T.midi(T.parseNote(e.note)); counts.set(m, Math.max(0,(counts.get(m)||0)+(on ? 1 : -1))); host.querySelector(`[data-midi="${m}"]`)?.classList.toggle('is-sounding',counts.get(m)>0); },
        onEnd() { if (!disposed) { reset(); status.textContent = 'Finished · Play again or explore the keyboard.'; } },
      });
      if (token === serial && !disposed) { play.textContent = 'Restart'; status.textContent = 'Playing · Recorded grand piano'; }
    } catch (error) { if (token === serial && !disposed) { reset(); status.textContent = `${error.message} Check your connection and press Play to retry.`; } }
  };
  host.addEventListener('input', () => { host.querySelector('output').textContent = `${host.querySelector('input').value} BPM`; });
  host.addEventListener('click', e => {
    if (e.target.closest('[data-music-stop]')) return halt();
    const voice = e.target.closest('[data-voice]');
    if (voice) { halt(); selected = voice.dataset.voice; host.querySelectorAll('[data-voice]').forEach(b => b.setAttribute('aria-pressed',String(b === voice))); }
    const chord = e.target.closest('[data-example-chord]');
    if (chord) { run(data.chords[+chord.dataset.exampleChord].notes.map(note => ({note,beat:0,duration:2,voice:0}))); return; }
    const key = e.target.closest('[data-midi]');
    if (key) { const m = +key.dataset.midi; const note = ['C','C#','D','D#','E','F','F#','G','G#','A','A#','B'][m%12] + (Math.floor(m/12)-1); run([{note,beat:0,duration:1.5,voice:0}]); }
    else if (voice || e.target.closest('[data-music-play]')) run(events.filter(e => selected === 'all' || e.voice === +selected));
  });
  host.addEventListener('keydown', e => { if ((e.key === 'Enter' || e.key === ' ') && e.target.matches('[data-midi]')) { e.preventDefault(); e.target.dispatchEvent(new MouseEvent('click',{bubbles:true})); } });
  const observer = new MutationObserver(() => { if (!host.isConnected) dispose(); });
  observer.observe(document.body,{childList:true,subtree:true});
  const dispose = () => { disposed = true; halt(); observer.disconnect(); };
  return dispose;
}
