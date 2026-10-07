import { makeTitle } from './model.js';

const timestamp = value => {
  const match = value.trim().match(/^(?:(\d{1,2}):)?(\d{2}):(\d{2})[,.](\d{3})$/);
  if (!match || +match[2] > 59 || +match[3] > 59) throw new Error('A caption has an invalid timestamp. Use SRT or WebVTT timestamps.');
  return +(match[1] || 0) * 3600 + +match[2] * 60 + +match[3] + +match[4] / 1000;
};
export function parseCaptions(text, track, fps = 30) {
  const blocks = text.replace(/^\uFEFF/, '').replace(/\r/g, '').trim().split(/\n\s*\n/);
  const clips = [];
  for (const block of blocks) {
    if (/^(WEBVTT|NOTE|STYLE|REGION)(\s|$)/.test(block)) continue;
    const lines = block.split('\n'), index = lines.findIndex(line => line.includes('-->'));
    if (index < 0) throw new Error('A caption is missing its start and end timestamps.');
    const [a, b] = lines[index].split('-->');
    const start = timestamp(a), end = timestamp(b.trim().split(/\s/)[0]);
    const caption = lines.slice(index + 1).join('\n').replace(/<[^>]*>/g, '');
    if (end - start < 1 / fps || end > 86400 || !caption || caption.length > 2000) throw new Error('Each caption needs text and a valid time range of at least one frame.');
    clips.push({ ...makeTitle(track, start), name: 'Caption', text: caption, duration: end - start, fontSize: 58, y: 36, caption: true });
  }
  if (!clips.length) throw new Error('No captions found. Choose an SRT or WebVTT file.');
  return clips;
}
const stamp = seconds => {
  const ms = Math.round(seconds * 1000), s = Math.floor(ms / 1000);
  return `${[Math.floor(s / 3600), Math.floor(s / 60) % 60, s % 60].map(n => String(n).padStart(2, '0')).join(':')},${String(ms % 1000).padStart(3, '0')}`;
};
export function serializeCaptions(project) {
  return project.clips.filter(c => c.caption).sort((a, b) => a.start - b.start).map((c, i) => `${i + 1}\n${stamp(c.start)} --> ${stamp(c.start + c.duration)}\n${c.text}\n`).join('\n');
}
