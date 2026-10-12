import { escapeHtml } from '../lib/biz.js';
const STOP = new Set('the and to of a in that is for it with as was on be by this are you or an at from not but they we which all have'.split(' '));
export function analyzeText(text, wpm = 200) {
  text = String(text ?? ''); const trimmed = text.trim();
  const words = trimmed ? trimmed.split(/\s+/).length : 0;
  const frequency = new Map();
  for (const word of text.toLowerCase().match(/[\p{L}\p{N}]+(?:['’][\p{L}\p{N}]+)*/gu) || []) if (word.length > 3 && !STOP.has(word)) frequency.set(word, (frequency.get(word) || 0) + 1);
  return { words, chars: text.length, noSpaces: text.replace(/\s/g, '').length, sentences: trimmed ? (text.match(/[.!?]+(?:\s|$)/g) || []).length : 0, paragraphs: trimmed ? text.split(/\n\s*\n/).filter(p => p.trim()).length : 0, readMins: words ? Math.max(1, Math.ceil(words / Math.max(1, Number(wpm) || 200))) : 0, keywords: [...frequency].sort((a,b) => b[1]-a[1] || a[0].localeCompare(b[0])).slice(0,15) };
}
const report = a => `# Text analysis\n\nWords: ${a.words}\nCharacters: ${a.chars}\nSentences: ${a.sentences}\nParagraphs: ${a.paragraphs}\nReading time: ${a.readMins}m\n\n## Most used words\n\n${a.keywords.map(([word,count]) => `${word}: ${count}`).join('\n')}`;
export default {
  describe() { return { kind:'text', modes:[{id:'analyze',label:'Analyze text',needsInput:true,options:[{key:'wpm',type:'number',default:200,min:1,max:1000}]}] }; },
  async runHeadless(text, options = {}) { const a = analyzeText(text, options.wpm); return { text: report(a), kind: 'markdown', analysis: a }; },
  render(container) {
    container.innerHTML = `
      <div class="tool-controls"><button type="button" class="btn btn-secondary btn-sm" id="wc-open">Open text file</button><input type="file" id="wc-file" accept=".txt,.md,.csv,.json,text/plain,text/markdown,text/csv,application/json" hidden><label class="tool-label" for="wc-speed">Reading speed</label><input class="tool-input" type="number" id="wc-speed" min="1" max="1000" value="200" style="width:90px"><span>wpm</span></div>
      <div class="tool-section">
        <label class="tool-label" for="wc-input">Your text</label>
        <textarea class="tool-textarea" id="wc-input" placeholder="Start typing or paste your text here…" rows="10"></textarea>
      </div>
      <section class="tool-section" style="margin-top:24px"><h3 class="tool-label">Most used words</h3><div id="wc-keywords" class="tool-controls" aria-live="polite"></div></section>
      <div class="tool-stats-grid">
        <div class="tool-stat"><span class="tool-stat-value" id="wc-words">0</span><span class="tool-stat-label">Words</span></div>
        <div class="tool-stat"><span class="tool-stat-value" id="wc-chars">0</span><span class="tool-stat-label">Characters</span></div>
        <div class="tool-stat"><span class="tool-stat-value" id="wc-nospace">0</span><span class="tool-stat-label">No spaces</span></div>
        <div class="tool-stat"><span class="tool-stat-value" id="wc-sentences">0</span><span class="tool-stat-label">Sentences</span></div>
        <div class="tool-stat"><span class="tool-stat-value" id="wc-paragraphs">0</span><span class="tool-stat-label">Paragraphs</span></div>
        <div class="tool-stat"><span class="tool-stat-value" id="wc-reading">0m</span><span class="tool-stat-label">Read time</span></div>
      </div>
    `;

    const input = container.querySelector('#wc-input');
    const speed = container.querySelector('#wc-speed');
    const wpm = new URLSearchParams(location.hash.split('?')[1] || '').get('wpm');
    if(wpm && Number(wpm)>0) speed.value = wpm;
    let alive = true;
    const file = container.querySelector('#wc-file');
    const load = async f => { if(!f)return; const text = await f.text(); if(alive) { input.value = text; update(); } };
    container.querySelector('#wc-open').addEventListener('click', () => file.click());
    file.addEventListener('change', () => { void load(file.files?.[0]); });
    input.addEventListener('dragover', e => e.preventDefault());
    input.addEventListener('drop', e => { if(e.dataTransfer.files.length) { e.preventDefault(); void load(e.dataTransfer.files[0]); } });

    function update() {
      const text = input.value;
      const { words, chars, noSpaces, sentences, paragraphs, readMins, keywords } = analyzeText(text, speed.value);

      container.querySelector('#wc-words').textContent      = words.toLocaleString();
      container.querySelector('#wc-chars').textContent      = chars.toLocaleString();
      container.querySelector('#wc-nospace').textContent    = noSpaces.toLocaleString();
      container.querySelector('#wc-sentences').textContent  = sentences.toLocaleString();
      container.querySelector('#wc-paragraphs').textContent = paragraphs.toLocaleString();
      container.querySelector('#wc-reading').textContent    = words > 0 ? `${readMins}m` : '0m';
      container.querySelector('#wc-keywords').innerHTML = keywords.length ? keywords.map(([word,count]) => `<span class="badge">${escapeHtml(word)} · ${count}</span>`).join('') : '<span class="text-muted">Add text to see its most used words.</span>';
    }

    input.addEventListener('input', update);
    speed.addEventListener('input', update);
    input.focus();

    this._write = (text) => { input.value = text; update(); };
    this._read = () => input.value ? report(analyzeText(input.value,speed.value)) : '';
    this._cleanup = () => { alive = false; };
    update();
  },

  getArtifact() { const text = this._read?.(); return text ? { kind: 'markdown', text } : null; },
  setArtifact(a) { this._write?.(a.text); },

  destroy() { this._cleanup?.(); this._read = this._write = this._cleanup = null; }
};
