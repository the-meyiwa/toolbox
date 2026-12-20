/* ============================================================
   Audio Studio Hub — Waveform/Pitch/Spectrum Analysis & Copy
   Editing, Audio Merger, and MP3 ID3v2 Tag & Artwork Editor.
   ============================================================ */

import { makeTabShell } from '../lib/kit/tab-shell.js';
import analysisPanel from '../lib/audio-panels/analysis-panel.js';
import mergerPanel from '../lib/audio-panels/merger-panel.js';
import tagEditorPanel from '../lib/audio-panels/tag-editor-panel.js';

export { writeID3v2 } from '../lib/audio-panels/tag-editor-panel.js';

export default makeTabShell({
  id: 'audio-analysis',
  label: 'Audio Studio',
  tabs: [
    { id: 'analyze', label: 'Analyze & Edit', module: analysisPanel },
    { id: 'merge', label: 'Merge Audio', module: mergerPanel },
    { id: 'tags', label: 'ID3 Tags', module: tagEditorPanel },
  ],
  aliasModes: {
    merge: { tab: 'merge' },
    tags: { tab: 'tags' },
  },
});
