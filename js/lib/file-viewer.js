/* ============================================================
   TOOLBOX — File viewer

   Any file, full screen, just as it is. Opened from Files (double
   click, Enter, "Open") and from any file chip in the app.

     openFileViewer(ref, { list, index, onClose })

   `ref` is a file the way js/lib/file-surface.js knows one:
   { name, path?, storage?, blob?, load?, url?, text?, type?, size? }.
   `list` (with `index`) lets ← and → step through a folder.

   - Images: fit, zoom and pan, with the image tools (compress,
     convert, resize, crop, metadata, watermark, to PDF) one click
     away in a panel beside the picture.
   - PDFs: every page, drawn by pdf.js, with the PDF tools.
- Audio and video: played as they are, with the media tools (trim,
volume and fades, speed, compress, GIF, extract audio, convert)
heard and seen live on the file before Save writes them.
   - Word, Excel and PowerPoint files: the real editor, with its
     chrome put away. Start typing and it becomes an edit session:
     the toolbar comes back, and Save (or Ctrl+S) writes the file
     back where it came from.
   - Text, Markdown, CSV, JSON, HTML, audio and video as themselves.
   ============================================================ */

import { icon } from './icons.js';
import { createMenubar } from './app-menubar.js';
import { pushBack } from './back-stack.js';
import { flowchartMenuItems, queueFileProcessing } from './file-processing.js';

const esc = (s) => String(s ?? '').replace(/[&<>"']/g, (c) => ({ '&': '&amp;', '<': '&lt;', '>': '&gt;', '"': '&quot;', "'": '&#39;' })[c]);
const extOf = (name = '') => { const i = name.lastIndexOf('.'); return i > 0 ? name.slice(i + 1).toLowerCase() : ''; };
const mimeOf = (name = '') => ({ png: 'image/png', jpg: 'image/jpeg', jpeg: 'image/jpeg', webp: 'image/webp', gif: 'image/gif', svg: 'image/svg+xml', bmp: 'image/bmp', avif: 'image/avif', pdf: 'application/pdf' })[extOf(name)] || 'application/octet-stream';
const formatSize = (b = 0) => (b < 1024 ? `${b} B` : b < 1048576 ? `${(b / 1024).toFixed(b < 10240 ? 1 : 0)} KB` : `${(b / 1048576).toFixed(1)} MB`);
const EDITORS = {
  scribe: () => import('../tools/scribe.js'),
  ledger: () => import('../tools/ledger.js'),
  podium: () => import('../tools/podium.js'),
};
const IMAGE_TOOL_MODULES = {
  'image-compressor': () => import('../tools/image-compressor.js'),
  'image-converter': () => import('../tools/image-converter.js'),
  'image-resizer': () => import('../tools/image-resizer.js'),
  'image-cropper': () => import('../tools/image-cropper.js'),
  'image-metadata': () => import('../tools/image-metadata.js'),
  'watermark-remover': () => import('../tools/watermark-remover.js'),
  'image-to-pdf': () => import('../tools/image-to-pdf.js'),
};

const PDF_TOOL_MODULES = {
  'pdf-editor': () => import('../tools/pdf-editor.js'),
  'pdf-merge': () => import('../tools/pdf-merge.js'),
  'pdf-split': () => import('../tools/pdf-split.js'),
  'pdf-page-tools': () => import('../tools/pdf-page-tools.js'),
  'pdf-crop': () => import('../tools/pdf-crop.js'),
  'pdf-repair': () => import('../tools/pdf-repair.js'),
  'pdf-protect': () => import('../tools/pdf-protect.js'),
  'pdf-to-image': () => import('../tools/pdf-to-image.js'),
  'pdf-tables': () => import('../tools/pdf-tables.js'),
  'pdf-ocr': () => import('../tools/pdf-ocr.js'),
  'pdf-compare': () => import('../tools/pdf-compare.js'),
  'pdf-nup': () => import('../tools/pdf-nup.js'),
  'pdf-colour': () => import('../tools/pdf-colour.js'),
  'pdf-attachments': () => import('../tools/pdf-attachments.js'),
  'pdf-workflow': () => import('../tools/pdf-workflow.js'),
};
const TOOL_MODULES = { ...IMAGE_TOOL_MODULES, ...PDF_TOOL_MODULES };
const loadTool = (id) => (TOOL_MODULES[id] ? TOOL_MODULES[id]() : import(`../tools/${id}.js`));

/* ---- Doing more with a file: actions, not "Open in…" ----
   Every other tool that takes this file is offered as what it does. Most run right
   here, in the viewer's side panel; the big workspaces take the file to their page. */
const WORKSPACES = new Set(['video-editor', 'code-playground', 'scribe', 'ledger', 'podium', 'study', 'uml-diagram', 'invoice-generator', 'case-digest', 'video-player', 'video-merger', 'audio-merger', 'markdown-preview', 'beat-maker', 'composition-studio', 'instruments', 'audio-analysis']);
const ACTION_LABELS = {
  'beat-maker':'Add to Beat Maker', 'composition-studio':'Open in Composition Studio', 'instruments':'Show on virtual keyboard', 'audio-analysis':'Inspect and process audio',
  'video-editor': 'Add to Video Editor workspace', 'code-playground': 'Run it in Code Playground', 'study': 'Study it with quizzes',
  'scribe': 'Edit as a document', 'ledger': 'Edit as a spreadsheet', 'podium': 'Edit as slides', 'markdown-preview': 'Preview as a page',
  'file-hash': 'Check its checksum', 'file-compressor': 'Compress into a ZIP', 'lossless-archiver': 'Archive it losslessly', 'file-decompressor': 'Extract its files',
  'legal-pdf': 'Bundle & stamp for court', 'color-blindness-simulator': 'See it with colour blindness',
  'word-counter': 'Count words', 'find-replace': 'Find and replace', 'text-diff': 'Compare with another text', 'text-cleaner': 'Clean up the text',
  'case-digest': 'Digest this case', 'data-converter': 'Convert its data format', 'json-tools': 'Format and check JSON', 'csv-tools': 'Sort and filter the table',
  'video-compressor': 'Compress the video', 'video-trimmer': 'Trim the video', 'video-to-gif': 'Make a GIF', 'video-speed': 'Change its speed',
  'video-merger': 'Add to Video Merger workspace', 'add-audio-to-video': 'Add music to the video', 'audio-converter': 'Convert the audio',
  'audio-editor': 'Add to Audio Editor workspace', 'audio-merger': 'Add to Audio Merger workspace', 'audio-tag-editor': 'Edit its tags',
  'video-player': 'Play in Video Player', 'invoice-generator': 'Make an invoice from it', 'uml-diagram': 'Open as a diagram',
};
export const isWorkspaceTool = (id) => WORKSPACES.has(id);
export function actionLabel(tool) {
  if (!tool) return '';
  if (ACTION_LABELS[tool.id]) return ACTION_LABELS[tool.id];
  if (WORKSPACES.has(tool.id)) return `Add to ${tool.name} workspace`;
  const intent = (tool.intents || [])[0];
  return intent ? intent[0].toUpperCase() + intent.slice(1) : `Use ${tool.name}`;
}

/** The image tools, in the order the viewer offers them. Their pages are gone from the catalogue; they live here. */
export const IMAGE_TOOLS = [
  { id: 'colour-filters', label: 'Filters', icon: 'sun' },
  { id: 'image-compressor', label: 'Compress', icon: 'collapse' },
  { id: 'image-converter', label: 'Convert', icon: 'swap' },
  { id: 'image-resizer', label: 'Resize', icon: 'maximize' },
  { id: 'image-cropper', label: 'Crop', icon: 'grid' },
  { id: 'image-metadata', label: 'Metadata', icon: 'info' },
  { id: 'watermark-remover', label: 'Remove watermark', icon: 'sparkle' },
  { id: 'image-to-pdf', label: 'Make PDF', icon: 'file' },
];

/** The PDF tools: their pages left the catalogue too; they live in the PDF viewer. */
export const PDF_TOOLS = [
  { id: 'pdf-merge', label: 'Merge', icon: 'plus', wide: true },
  { id: 'pdf-split', label: 'Split', icon: 'swap', wide: true },
  { id: 'pdf-page-tools', label: 'Pages', icon: 'grid', wide: true },
  { id: 'pdf-crop', label: 'Crop', icon: 'maximize' },
  { id: 'pdf-repair', label: 'Repair & shrink', icon: 'refresh' },
  { id: 'pdf-protect', label: 'Password', icon: 'check-circle' },
  { id: 'pdf-to-image', label: 'To images', icon: 'image', wide: true },
  { id: 'pdf-tables', label: 'Tables to Excel', icon: 'chart' },
  { id: 'pdf-ocr', label: 'Make searchable', icon: 'search' },
  { id: 'pdf-compare', label: 'Compare', icon: 'eye', wide: true },
  { id: 'pdf-nup', label: 'N-up & booklet', icon: 'collapse' },
  { id: 'pdf-colour', label: 'Colour filters', icon: 'sun' },
  { id: 'pdf-attachments', label: 'Attachments', icon: 'paperclip' },
  { id: 'pdf-workflow', label: 'Workflow', icon: 'sparkle', wide: true },
];
/** The audio and video tools: their pages left the catalogue as well; they work on the file playing in the viewer.
`batch`: offered on several files at once from Files. */
export const AUDIO_TOOLS = [
{ id: 'media-trim', label: 'Trim', icon: 'scissors' },
{ id: 'media-sound', label: 'Volume & fades', icon: 'volume', batch: true },
{ id: 'media-speed', label: 'Speed', icon: 'gauge' },
{ id: 'media-convert', label: 'Convert', icon: 'swap', batch: true },
];
export const VIDEO_TOOLS = [
{ id: 'media-trim', label: 'Trim', icon: 'scissors' },
{ id: 'media-size', label: 'Compress', icon: 'collapse', batch: true },
{ id: 'media-speed', label: 'Speed', icon: 'gauge' },
{ id: 'media-sound', label: 'Sound', icon: 'volume', batch: true },
{ id: 'media-gif', label: 'Make GIF', icon: 'gif' },
{ id: 'media-extract', label: 'Extract audio', icon: 'music', batch: true },
];
const TOOLSETS = { image: IMAGE_TOOLS, pdf: PDF_TOOLS, audio: AUDIO_TOOLS, video: VIDEO_TOOLS };
// Links and actions that still name the old tool pages open the same thing here.
const MEDIA_ALIAS = { 'video-trimmer': 'media-trim', 'video-compressor': 'media-size', 'video-speed': 'media-speed', 'video-to-gif': 'media-gif', 'audio-editor': 'media-trim' };
const mediaToolId = (id, kind) => (id === 'audio-converter' ? (kind === 'video' ? 'media-extract' : 'media-convert') : MEDIA_ALIAS[id] || id);
const isMediaKind = (kind) => kind === 'audio' || kind === 'video';

/* The phone dock: the few things people do most with each kind of file; the rest sit under More.
   '@name' entries are viewer actions rather than tools. */
const DOCK_PRIMARY = {
  image: [['colour-filters', 'Filters', 'filters'], ['image-cropper', 'Crop', 'crop'], ['image-resizer', 'Resize', 'maximize'], ['image-compressor', 'Compress', 'collapse']],
    pdf: [['@edit-text', 'Edit', 'type'], ['colour-filters', 'Filters', 'filters'], ['@edit-pdf', 'Sign', 'sign'], ['pdf-page-tools', 'Pages', 'pages']],
audio: [['media-trim', 'Trim', 'scissors'], ['media-sound', 'Volume', 'volume'], ['media-speed', 'Speed', 'gauge'], ['media-convert', 'Convert', 'swap']],
video: [['media-trim', 'Trim', 'scissors'], ['media-size', 'Compress', 'collapse'], ['media-speed', 'Speed', 'gauge'], ['media-gif', 'GIF', 'gif']],
};
const dockSvg = (d) => `<svg class="tb-i" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true">${d}</svg>`;
const DOCK_ICON = {
  filters: dockSvg('<circle cx="9" cy="9" r="5.5"/><circle cx="15" cy="9" r="5.5"/><circle cx="12" cy="14.5" r="5.5"/>'),
  crop: dockSvg('<path d="M6 2v14a2 2 0 0 0 2 2h14"/><path d="M18 22V8a2 2 0 0 0-2-2H2"/>'),
  type: dockSvg('<path d="M5 6V4.5h14V6"/><path d="M12 4.5v15"/><path d="M9 19.5h6"/>'),
  sign: dockSvg('<path d="M3 17c2.5 0 3.5-6 5.5-6s1.2 5 3 5 2-3 3.5-3 1.5 2 2.5 2"/><path d="M3 21h18"/><path d="m16.5 3.5 3 3L12 14l-3.5.5.5-3.5z"/>'),
  pages: dockSvg('<rect x="7" y="3" width="13" height="16" rx="2"/><path d="M4 7v12a2 2 0 0 0 2 2h10"/>'),
};
const toolsFor_ = (kind) => TOOLSETS[kind] || [];
const WIDE_TOOLS = new Set(['image-cropper', 'watermark-remover', 'image-to-pdf', ...PDF_TOOLS.filter((t) => t.wide).map((t) => t.id)]);

/** How the viewer shows a file: image, pdf, office, markdown, csv, json, html, audio, video, binary or text. */
export function viewKind(name = '', type = '') {
  const ext = extOf(name);
  if (['png', 'jpg', 'jpeg', 'webp', 'gif', 'svg', 'bmp', 'avif', 'ico'].includes(ext) || /^image\//.test(type)) return 'image';
  if (ext === 'pdf' || type === 'application/pdf') return 'pdf';
  if (['docx', 'doc', 'odt', 'rtf', 'xlsx', 'xls', 'ods', 'pptx', 'ppt', 'odp'].includes(ext)) return 'office';
  if (ext === 'md' || ext === 'markdown') return 'markdown';
  if (ext === 'csv' || ext === 'tsv') return 'csv';
  if (ext === 'json') return 'json';
  if (ext === 'html' || ext === 'htm') return 'html';
  if (['mp3', 'wav', 'ogg', 'm4a', 'flac', 'aac', 'opus'].includes(ext) || /^audio\//.test(type)) return 'audio';
  if (['mp4', 'webm', 'mov', 'm4v'].includes(ext) || /^video\//.test(type)) return 'video';
  if (['zip', 'gz', 'tar', 'bz2', '7z', 'rar', 'woff', 'woff2', 'ttf', 'otf', 'exe', 'bin', 'dmg', 'iso'].includes(ext)) return 'binary';
  if (/^text\//.test(type) || !ext || ['txt', 'log', 'js', 'mjs', 'ts', 'tsx', 'jsx', 'py', 'c', 'h', 'cpp', 'cs', 'java', 'go', 'rs', 'php', 'rb', 'swift', 'kt', 'css', 'scss', 'sql', 'sh', 'bash', 'yml', 'yaml', 'toml', 'ini', 'xml', 'svg', 'env', 'gitignore',
    'cjs', 'mts', 'cts', 'less', 'sass', 'vue', 'svelte', 'astro', 'lua', 'r', 'pl', 'pm', 'dart', 'scala', 'groovy', 'gradle', 'ps1', 'psm1', 'bat', 'cmd', 'zsh', 'fish',
    'hpp', 'cc', 'cxx', 'm', 'mm', 'ex', 'exs', 'erl', 'hs', 'clj', 'elm', 'fs', 'jl', 'nim', 'zig', 'sol', 'graphql', 'gql', 'proto', 'tf', 'hcl', 'conf', 'cfg', 'properties',
    'lock', 'editorconfig', 'npmrc', 'dockerignore', 'dockerfile', 'makefile', 'cmake', 'rst', 'tex', 'bib', 'srt', 'vtt', 'diff', 'patch', 'csv', 'tsv', 'jsonc', 'json5', 'ndjson', 'webmanifest'].includes(ext)) return 'text';
  return 'binary';
}

/* Files that are never text, whatever their bytes say first. */
const KNOWN_BINARY = /\.(zip|gz|tgz|tar|bz2|xz|7z|rar|woff2?|ttf|otf|eot|exe|dll|so|dylib|bin|dmg|iso|img|apk|ipa|jar|class|wasm|o|a|db|sqlite|mp[34]|m4[av]|wav|flac|ogg|webm|mov|avi|mkv|png|jpe?g|gif|webp|bmp|ico|heic|avif|tiff?|psd|pdf|docx?|xlsx?|pptx?|od[tsp])$/i;

/** True when the start of a file reads as UTF-8 text: no NUL bytes, valid UTF-8, almost no control characters. */
async function looksLikeText(blob) {
  const bytes = new Uint8Array(await blob.slice(0, 65536).arrayBuffer());
  if (!bytes.length) return true;
  let controls = 0;
  for (const b of bytes) { if (b === 0) return false; if (b < 32 && b !== 9 && b !== 10 && b !== 13 && b !== 12) controls++; }
  if (controls / bytes.length > 0.01) return false;
  // stream: a character cut in two at the end of the sample is not an error.
  try { new TextDecoder('utf-8', { fatal: true }).decode(bytes, { stream: bytes.length === 65536 }); return true; } catch { return false; }
}

/** Which editor opens an office file. */
function editorIdFor(name) {
  const ext = extOf(name);
  if (['xlsx', 'xls', 'ods'].includes(ext)) return 'ledger';
  if (['pptx', 'ppt', 'odp'].includes(ext)) return 'podium';
  return 'scribe';
}

let current = null;
let openRevision = 0;

/** True while the viewer is open. */
export const isViewerOpen = () => !!current;

export function closeFileViewer() { current?.close(); }
/** Ctrl/Cmd+K while a file is open: the viewer's own small Assistant, which knows the file. */
export function askInViewer() { current?.ask(); }

export async function openFileViewer(ref, { list = null, index = -1, onClose = null, tool: startTool = null, batch = null } = {}) {
  if (!ref) return null;
  const revision = ++openRevision;
  if (current) await current.close({ silent: true });
  const files = Array.isArray(list) && list.length ? list : [ref];
  let at = index >= 0 && index < files.length ? index : Math.max(0, files.indexOf(ref));
  const returnFocus = document.activeElement;
  const surface = await import('./file-surface.js');
  if (revision !== openRevision) return null;

  const root = document.createElement('div');
  root.className = 'fv';
  root.setAttribute('role', 'dialog');
  root.setAttribute('aria-modal', 'true');
  root.innerHTML = `
    <header class="fv-bar">
      <button type="button" class="fv-icon fv-back" data-fv="close" title="Back (Esc)" aria-label="Back">${icon('arrow-left')}</button>
      <div class="fv-title"><strong data-fv-name></strong><span data-fv-meta></span></div>
      <div class="fv-menus"></div>
      <span class="fv-pill" data-fv-pill hidden></span>
      <div class="fv-actions">
        <span class="fv-zoom" data-fv-zoom hidden>
          <button type="button" class="fv-icon" data-fv="zoom-out" title="Zoom out (−)" aria-label="Zoom out">${icon('minus')}</button>
          <button type="button" class="fv-zoom-level" data-fv="fit" title="Fit to screen (0)"></button>
          <button type="button" class="fv-icon" data-fv="zoom-in" title="Zoom in (+)" aria-label="Zoom in">${icon('plus')}</button>
        </span>
        <span class="fv-steps" data-fv-steps hidden>
          <button type="button" class="fv-icon" data-fv="prev" title="Previous file (←)" aria-label="Previous file">${icon('chevron-left')}</button>
          <span class="fv-pos" data-fv-pos></span>
          <button type="button" class="fv-icon" data-fv="next" title="Next file (→)" aria-label="Next file">${icon('chevron-right')}</button>
        </span>
        <button type="button" class="btn btn-secondary btn-sm fv-edit" data-fv="edit" hidden>${icon('pencil')}<span>Edit</span></button>
        <button type="button" class="btn btn-primary btn-sm fv-save" data-fv="save" hidden>${icon('save')}<span>Save</span></button>
        <button type="button" class="fv-icon" data-fv="more" title="More" aria-label="More actions">${icon('more')}</button>
      </div>
    </header>
    <div class="fv-main">
      <main class="fv-stage" tabindex="-1"></main>
      <button type="button" class="fv-info-fab" data-fv="details" title="Details" aria-label="File details">${icon('info')}</button>
      <aside class="fv-side" aria-label="Details">
        <section class="fv-panel" aria-label="Image tool" hidden>
          <div class="fv-panel-head"><strong data-fv-panel-title></strong><span class="fv-panel-note" data-fv-panel-note></span>
            <button type="button" class="fv-icon" data-fv="panel-close" title="Close" aria-label="Close tool">${icon('x')}</button></div>
          <div class="fv-panel-body"></div>
          <section class="fv-results" data-fv-results hidden aria-live="polite">
            <header class="fv-results-head"><strong data-fv-results-title>Ready</strong>
              <span class="fv-results-actions">
                <button type="button" class="btn btn-secondary btn-sm" data-fv="save-all">${icon('folder')}<span>Save to…</span></button>
                <button type="button" class="btn btn-primary btn-sm" data-fv="download-all">${icon('download')}<span>Download</span></button>
              </span></header>
            <ul class="fv-results-list"></ul>
          </section>
        </section>
        <section class="fv-details" aria-label="Details">
          <header class="fv-details-head"><strong>Details</strong>
            <button type="button" class="fv-icon fv-details-x" data-fv="details-close" title="Close" aria-label="Close details">${icon('x')}</button></header>
          <dl class="fv-specs"></dl>
        </section>
      </aside>
    </div>
    <nav class="fv-dock" aria-label="Tools" hidden></nav>`;
  document.body.appendChild(root);
  document.documentElement.classList.add('fv-open');

  const $ = (sel) => root.querySelector(sel);
  const stage = $('.fv-stage');
  const panel = $('.fv-panel');
  const panelBody = $('.fv-panel-body');
  const urls = [];
  const objectUrl = (blob) => { const u = URL.createObjectURL(blob); urls.push(u); return u; };

  // What is on screen now; replaced on every step.
  let view = { ref, kind: 'binary', blob: null, editor: null, editing: false, dirty: false, cleanup: [] };
  let tool = null;           // the image tool in the panel: { id, instance }
  let loadToken = 0;

  /* ---------- the menubar ---------- */

  const toolsFor = async () => {
    const [{ getToolsForFile }] = await Promise.all([import('../views/saved.js')]);
    return getToolsForFile({ name: view.ref.name || '' }).filter((t) => t?.id && !toolsFor_(view.kind).some((k) => k.id === t.id)).slice(0, 10);
  };
  let openWith = [];
  const menus = [
    { label: 'File', items: () => [
      ...(view.kind === 'office' ? [{ label: 'Save', icon: icon('save'), shortcut: 'Ctrl+S', disabled: !view.editing, action: () => save() }] : []),
      ...(['pdf', 'audio', 'video'].includes(view.kind) ? [{ label: 'Save', icon: icon('save'), shortcut: 'Ctrl+S', disabled: !view.dirty, action: () => save() }] : []),
...(isMediaKind(view.kind) ? [{ label: 'Save as copy', icon: icon('copy'), disabled: !view.dirty, action: () => save({ copy: true }) }] : []),
      ...(view.ref.path ? [] : [{ label: 'Save to Files', icon: icon('save'), action: () => surface.saveFileToFiles(view.ref) }]),
      { label: 'Download', icon: icon('download'), children: [
        { label: 'Device', icon: icon('download'), action: () => surface.downloadFile(view.ref) },
        { label: 'Toolbox Offline Files', icon: icon('folder'), action: () => surface.downloadToOffline(view.ref) },
      ] },
      { label: 'Ask Assistant', icon: icon('sparkle'), shortcut: 'Ctrl+K', action: () => askHere() },
      { label: 'Chat about it', icon: icon('message'), action: () => continueInChat() },
      { separator: true },
      { label: 'Close', icon: icon('x'), shortcut: 'Esc', action: () => close() },
    ] },
    { label: 'Edit', hidden: () => !['office', 'image', 'text', 'json', 'markdown', 'csv', 'html', 'pdf', 'audio', 'video'].includes(view.kind), items: () => view.kind === 'office' ? [
      { label: view.editing ? 'Editing' : 'Edit document', icon: icon('pencil'), shortcut: 'E', disabled: view.editing, action: () => startEditing({ focus: true }) },
      ...(docMenus().Edit || []),
      { separator: true },
      { label: 'Discard changes', icon: icon('refresh'), disabled: !view.dirty, destructive: true, action: () => show(at, { force: true }) },
    ] : view.kind === 'image' ? [
      { label: 'Copy image', icon: icon('copy'), action: () => copyImage() },
      ...flowchartMenuItems(view.ref),
      { separator: true },
      ...IMAGE_TOOLS.map((t) => ({ label: `${t.label}…`, icon: icon(t.icon), action: () => openTool(t.id) })),
    ] : view.kind === 'pdf' ? [
      { label: 'Edit text', icon: icon('pencil'), shortcut: 'E', action: () => editPdfText() },
      { label: 'Annotate, sign & fill forms…', icon: icon('sparkle'), action: () => openPdfEditor() },
      { label: 'Discard changes', icon: icon('refresh'), disabled: !view.dirty, destructive: true, action: () => view.textLayer?.reset() },
      { separator: true },
            ...PDF_TOOLS.map((t) => ({ label: `${t.label}…`, icon: icon(t.icon), action: () => openTool(t.id) })),
] : isMediaKind(view.kind) ? [
...toolsFor_(view.kind).map((t) => ({ label: `${t.label}…`, icon: icon(t.icon), action: () => openTool(t.id) })),
{ separator: true },
{ label: 'Discard changes', icon: icon('refresh'), disabled: !view.dirty, destructive: true, action: () => view.media?.reset() },
] : [
      { label: 'Copy all text', icon: icon('copy'), action: () => copyText() },
    ] },
    { label: 'Tools', hidden: () => !moreActions().length, items: () => moreActions().map((t) => ({ label: `${actionLabel(t)}${isWorkspaceTool(t.id) ? '' : '…'}`, icon: t.icon || icon('sparkle'), action: () => runAction(t) })) },
    ...['Insert', 'Format', 'Data', 'Arrange'].map((name) => ({ label: name, hidden: () => view.kind !== 'office' || !(docMenus()[name] || []).length, items: () => docMenus()[name] || [] })),
    { label: 'View', items: () => [
      ...(['image', 'pdf'].includes(view.kind) ? [
        { label: 'Zoom in', icon: icon('plus'), shortcut: '+', action: () => zoomBy(1.25) },
        { label: 'Zoom out', icon: icon('minus'), shortcut: '−', action: () => zoomBy(0.8) },
        { label: 'Fit to screen', icon: icon('collapse'), shortcut: '0', action: () => setZoom('fit') },
        { label: 'Actual size', icon: icon('maximize'), shortcut: '1', action: () => setZoom(1) },
        { separator: true },
      ] : []),
      ...(docMenus().View || []),
      { label: detailsShown() ? 'Hide details' : 'Show details', icon: icon('info'), shortcut: 'I', action: () => toggleDetails() },
      { separator: true },
      { label: 'Previous file', icon: icon('chevron-left'), shortcut: '←', disabled: at <= 0, action: () => step(-1) },
      { label: 'Next file', icon: icon('chevron-right'), shortcut: '→', disabled: at >= files.length - 1, action: () => step(1) },
      { separator: true },
      { label: document.fullscreenElement ? 'Exit full screen' : 'Full screen', icon: icon('maximize'), shortcut: 'F', action: () => toggleFullscreen() },
    ] },
  ];
  const menubar = createMenubar(menus, { className: 'fv-menubar', label: 'File viewer' });
  $('.fv-menus').appendChild(menubar);

  // Phones and narrow windows get every menu under one button.
  $('[data-fv="more"]').addEventListener('click', async (e) => {
    const button = e.currentTarget;   // read before the await: the event forgets it after dispatch
    const { openMenuFromButton } = await import('./context-menu.js');
    const items = menus.filter((m) => !m.hidden?.()).map((m) => ({ label: m.label, children: m.items().filter((i) => !i.separator) })).filter((m) => m.children.length);
    openMenuFromButton(button, { items, label: 'File viewer actions' });
  });

  /* ---------- the editors' toolbars, as menus ----------
     Word, Excel and PowerPoint keep their formatting toolbar for phones; on a desktop
     every one of its buttons, lists and colour pickers is a menu item instead. */
  const MENU_OF = {
    undo: 'Edit', redo: 'Edit', delete: 'Edit',
    bold: 'Format', italic: 'Format', underline: 'Format', strikeThrough: 'Format', removeFormat: 'Format', bigger: 'Format', smaller: 'Format',
    insertUnorderedList: 'Format', insertOrderedList: 'Format', bullets: 'Format', outdent: 'Format', indent: 'Format',
    justifyLeft: 'Format', justifyCenter: 'Format', justifyRight: 'Format', justifyFull: 'Format', alignLeft: 'Format', alignCenter: 'Format', alignRight: 'Format',
    link: 'Insert', table: 'Insert', rule: 'Insert', pagebreak: 'Insert', text: 'Insert', rect: 'Insert', ellipse: 'Insert',
    sum: 'Data', sortAsc: 'Data', sortDesc: 'Data', rowAdd: 'Data', rowDel: 'Data', colAdd: 'Data', colDel: 'Data',
    front: 'Arrange', back: 'Arrange', present: 'View',
  };
  let savedRange = null;
  const editable = () => view.editor?.host.querySelector('[contenteditable="true"]');
  // Remember where the text cursor was, so a menu command lands there.
  root.querySelector('.fv-menus').addEventListener('mousedown', () => {
    const sel = window.getSelection?.();
    const page = editable();
    savedRange = sel?.rangeCount && page?.contains(sel.anchorNode) ? sel.getRangeAt(0).cloneRange() : null;
  }, true);
  const runInDoc = (fn) => () => {
    startEditing();
    const page = editable();
    if (page && savedRange) {
      page.focus({ preventScroll: true });
      const sel = window.getSelection();
      sel.removeAllRanges(); sel.addRange(savedRange);
    }
    fn();
  };
  const cleanLabel = (t = '') => t.replace(/\s*\((?:Ctrl|⌘|F\d)[^)]*\)\s*$/, '').trim();
  const shortcutOf = (t = '') => /\(((?:Ctrl|⌘|F\d)[^)]*)\)\s*$/.exec(t)?.[1] || '';
  const check = '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true"><polyline points="20 6 9 17 4 12"/></svg>';
  function docMenus() {
    const bar = view.kind === 'office' ? view.editor?.host.querySelector('.dx-toolbar') : null;
    if (!bar) return {};
    const out = {};
    const add = (menu, item) => (out[menu] ||= []).push(item);
    const off = (el) => !!(el.disabled || el.closest('[hidden], .is-off, [aria-disabled="true"]'));
    bar.querySelectorAll('[data-cmd], select, input[type="color"], input[type="file"]').forEach((el) => {
      if (el.matches('[data-cmd]')) {
        const title = el.getAttribute('title') || el.getAttribute('aria-label') || el.dataset.cmd;
        const on = el.getAttribute('aria-pressed') === 'true' || el.classList.contains('is-active');
        add(MENU_OF[el.dataset.cmd] || 'Edit', { label: cleanLabel(title), icon: on ? check : (el.querySelector('svg')?.outerHTML || ''), shortcut: shortcutOf(title), disabled: off(el), action: runInDoc(() => el.click()) });
      } else if (el.tagName === 'SELECT') {
        const name = el.getAttribute('aria-label') || 'Style';
        const menu = el.matches('[data-new-slide]') ? 'Insert' : 'Format';
        const opts = [...el.options].filter((o) => !o.disabled);
        add(menu, { label: name, disabled: off(el), children: opts.map((o) => ({ label: o.textContent, icon: el.value === o.value && !el.matches('[data-new-slide]') ? check : '', action: runInDoc(() => { el.value = o.value; el.dispatchEvent(new Event('change', { bubbles: true })); }) })) });
      } else if (el.type === 'color') {
        const name = el.getAttribute('aria-label') || el.closest('label')?.getAttribute('title') || 'Colour';
        add('Format', { label: `${name}…`, icon: `<span class="fv-swatch" style="background:${esc(el.value)}"></span>`, disabled: off(el), action: runInDoc(() => el.click()) });
      } else if (el.type === 'file') {
        add('Insert', { label: `${el.closest('label')?.getAttribute('title') || 'Picture'}…`, icon: icon('image'), disabled: off(el), action: runInDoc(() => el.click()) });
      }
    });
    // A separator between kinds of commands in the longer menus.
    for (const name of Object.keys(out)) {
      const list = out[name];
      for (let i = list.length - 1; i > 0; i--) if (!list[i].children && list[i - 1].children) list.splice(i, 0, { separator: true });
    }
    return out;
  }

  /* ---------- details: what the file is ---------- */

  const DETAILS_KEY = 'toolbox_viewer_details';
  let detailsPref = (() => { try { return localStorage.getItem(DETAILS_KEY) !== 'off'; } catch { return true; } })();
  const wideScreen = () => typeof matchMedia === 'function' && matchMedia('(min-width: 769px)').matches;
  const detailsShown = () => (wideScreen() ? detailsPref : root.classList.contains('show-details'));
  function toggleDetails(force) {
    if (wideScreen()) {
      detailsPref = force ?? !detailsPref;
      try { localStorage.setItem(DETAILS_KEY, detailsPref ? 'on' : 'off'); } catch { /* private */ }
      root.classList.toggle('no-details', !detailsPref);
      requestAnimationFrame(() => { if (zoom === 'fit') applyZoom(); });
    } else root.classList.toggle('show-details', force ?? !root.classList.contains('show-details'));
    menubar.refresh();
  }
  root.classList.toggle('no-details', !detailsPref);

  let specs = {};            // kind-specific rows, filled in as the file is read
  const fmtDate = (d) => { const t = d ? new Date(d) : null; return t && !Number.isNaN(t.getTime()) ? t.toLocaleString([], { dateStyle: 'medium', timeStyle: 'short' }) : ''; };
  const num = (n) => Number(n).toLocaleString();
  function paintSpecs() {
    const r = view.ref, b = view.blob;
    const bytes = b?.size ?? r.size ?? 0;
    const rows = [
      ['Name', r.name],
      ['Kind', kindLabel(r.name, view.kind)],
      ['Format', extOf(r.name) ? `.${extOf(r.name)}` : ''],
      ['Type', (() => { const t = b?.type || r.type || mimeOf(r.name); return t.length <= 32 ? t : ''; })()],
      ['Size', bytes ? `${formatSize(bytes)}${bytes >= 1024 ? ` (${num(bytes)} bytes)` : ''}` : ''],
      ...Object.entries(specs),
      ['Where', r.path ? (r.path.split('/').slice(0, -1).join('/') || '/') : (r.fromLabel || '')],
      ['Modified', fmtDate(r.updatedAt || r.modified)],
      ['Created', fmtDate(r.createdAt)],
    ].filter(([, v]) => v !== '' && v != null);
    const processed=view.ref?.metadata || view.ref?.processedMetadata;
    if(processed) {
      rows.push(['Search index',processed.text?(processed.partial?'Partial text indexed':'Text indexed'):'File metadata indexed']);
      if(processed.kind==='music-project'||processed.kind==='midi'){for(const [key,label]of [['tempo','Tempo BPM'],['meter','Time signature'],['tracks','Tracks'],['notes','Notes']])if(processed.details?.[key]!=null)rows.push([label,String(processed.details[key])]);}
      if(processed.warning)rows.push(['Processing',processed.warning]);
    }
    $('.fv-specs').innerHTML = rows.map(([k, v]) => `<div><dt>${esc(k)}</dt><dd>${esc(v)}</dd></div>`).join('');
  }
  const setSpecs = (next) => { specs = { ...specs, ...next }; paintSpecs(); };
  const textStats = (text) => {
    const words = (text.match(/[\p{L}\p{N}][\p{L}\p{N}'’_-]*/gu) || []).length;
    return { Words: num(words), Characters: num([...text].length), 'Characters (no spaces)': num([...text.replace(/\s/g, '')].length), Lines: num(text ? text.split(/\r\n|\r|\n/).length : 0) };
  };
  function officeSpecs() {
    const inst = view.editor?.instance, host = view.editor?.host;
    if (!inst || !host) return;
    if (view.editor.id === 'scribe') {
      const page = host.querySelector('.dx-page');
      const text = page?.innerText || '';
      const { Lines, ...rest } = textStats(text);
      setSpecs({ ...rest, Paragraphs: num(page ? page.querySelectorAll('p, h1, h2, h3, h4, li, blockquote, pre').length : 0), Pages: num(Math.max(1, Math.ceil((page?.scrollHeight || 0) / 1123))), Images: num(page?.querySelectorAll('img').length || 0), Tables: num(page?.querySelectorAll('table').length || 0) });
    } else if (view.editor.id === 'ledger') {
      const book = inst._book?.();
      if (!book) return;
      const sheet = book.sheets[0];
      let filled = 0, formulas = 0;
      for (const s of book.sheets) for (const c of s.cells.values()) { if (c.v !== '' && c.v != null) filled++; if (c.f) formulas++; }
      setSpecs({ Sheets: `${num(book.sheets.length)}${book.sheets.length > 1 ? ` (${book.sheets.map((s) => s.name).join(', ')})` : ''}`, 'Rows × columns': `${num(sheet.rows)} × ${num(sheet.cols)}`, 'Cells with data': num(filled), Formulas: num(formulas) });
    } else if (view.editor.id === 'podium') {
      const deck = inst._deck?.();
      if (!deck) return;
      const words = deck.slides.reduce((n, sl) => n + sl.elements.reduce((m, el) => m + (el.paragraphs || []).reduce((k, p) => k + (p.runs || []).reduce((w, run) => w + ((run.text || '').match(/\S+/g) || []).length, 0), 0), 0), 0);
      setSpecs({ Slides: num(deck.slides.length), 'Slide size': `${Math.round(deck.width)} × ${Math.round(deck.height)} (${deck.width / deck.height > 1.5 ? '16:9' : '4:3'})`, Words: num(words), Notes: num(deck.slides.filter((sl) => (sl.notes || '').trim()).length) + ' slides' });
    }
  }

  /** Other tools that take this file, minus the ones the viewer already is. */
  function moreActions() { return openWith.filter((t) => !(view.kind === 'office' && ['scribe', 'ledger', 'podium'].includes(t.id))); }
  function runAction(t) {
    if (isWorkspaceTool(t.id)) openElsewhere(t.id);
    else openTool(t.id);
  }

  /* ---------- painting a file ---------- */

  const setText = (sel, text) => { const el = $(sel); if (el) el.textContent = text; };
  const meta = (blob) => {
    const r = view.ref;
    const parts = [kindLabel(r.name, view.kind), formatSize(blob?.size ?? r.size ?? 0)];
    if (r.path) parts.push(r.path.split('/').slice(0, -1).join('/') || '/');
    else if (r.fromLabel) parts.push(r.fromLabel);
    return parts.filter(Boolean).join(' · ');
  };

  const paintChrome = () => {
    root.dataset.kind = view.kind;
    root.classList.toggle('is-editing', view.editing);
    setText('[data-fv-name]', view.ref.name || 'File');
    root.setAttribute('aria-label', view.ref.name || 'File');
    $('[data-fv-steps]').hidden = files.length < 2;
    setText('[data-fv-pos]', `${at + 1} of ${files.length}`);
    $('[data-fv="prev"]').disabled = at <= 0;
    $('[data-fv="next"]').disabled = at >= files.length - 1;
    $('[data-fv-zoom]').hidden = !['image', 'pdf'].includes(view.kind);
    const dock = $('.fv-dock');
    const set = toolsFor_(view.kind);
    if (dock.dataset.kind !== view.kind) {
      root.classList.remove('is-pdf-text');
      dock.dataset.kind = view.kind;
      // Phones: the few things people do most, then More (every other tool) and Details.
      const primary = DOCK_PRIMARY[view.kind] || [];
      const btn = (attrs, ico, label) => `<button type="button" class="fv-dock-btn" ${attrs} title="${esc(label)}"><span class="fv-dock-ico">${ico}</span><span class="fv-dock-label">${esc(label)}</span></button>`;
      dock.innerHTML = [
        ...primary.map(([id, label, ico]) => (id.startsWith('@') ? btn(`data-fv="${id.slice(1)}"`, DOCK_ICON[ico] || icon(ico), label) : btn(`data-fv-tool="${id}"`, DOCK_ICON[ico] || icon(ico), label))),
        set.some((t) => !primary.some(([id]) => id === t.id)) ? btn('data-fv="dock-more"', icon('more'), 'More') : '',
        btn('data-fv="details"', icon('info'), 'Details'),
      ].join('');
    }
    dock.hidden = !set.length;
    $('[data-fv="edit"]').hidden = view.kind !== 'office' || view.editing;
        $('[data-fv="save"]').hidden = !((view.kind === 'office' && view.editing) || (['pdf', 'audio', 'video'].includes(view.kind) && view.dirty));
const pill = $('[data-fv-pill]');
pill.hidden = !(view.kind === 'office' || (['pdf', 'audio', 'video'].includes(view.kind) && view.dirty));
    pill.textContent = view.editing ? (view.dirty ? 'Edited' : 'Editing') : 'View only';
    pill.classList.toggle('is-dirty', view.dirty);
    menubar.refresh();
  };

  async function show(i, { force = false } = {}) {
    if (!force && view.dirty && !(await confirmDiscard())) return false;
    teardownView();
    at = i;
    view = { ref: files[at], kind: viewKind(files[at].name, files[at].type), blob: null, editor: null, editing: false, dirty: false, cleanup: [] };
    queueFileProcessing(view.ref);
    const token = ++loadToken;
    zoom = 'fit';
    specs = {};
    paintSpecs();
    setText('[data-fv-meta]', meta(null));
    paintChrome();
    stage.className = `fv-stage fv-stage-${view.kind}`;
    stage.innerHTML = '<div class="fv-loading"><span class="fv-spinner" aria-hidden="true"></span>Opening…</div>';
    toolsFor().then((t) => { if (token === loadToken) { openWith = t; menubar.refresh(); } }).catch(() => {});
    try {
      const blob = await surface.blobOf(view.ref);
      if (token !== loadToken) return false;
      view.blob = blob;
      setText('[data-fv-meta]', meta(blob));
      paintSpecs();
      await RENDER[view.kind](blob, token);
    } catch (err) {
      if (token !== loadToken) return false;
      stage.innerHTML = `<div class="fv-empty">${icon('alert')}<p>${esc(err?.message || 'This file could not be opened.')}</p></div>`;
    }
    if (token === loadToken) paintChrome();
    return true;
  }

  function teardownView() {
    view.pdfEditing = false;   // leaving the file: nothing to reload
    mini?.close();             // its talk is kept for when this file comes back
    view.cleanup.forEach((fn) => { try { fn(); } catch { /* gone */ } });
    view.cleanup = [];
    try { view.editor?.instance?.destroy?.(); } catch { /* gone */ }
    closeTool();
    urls.splice(0).forEach((u) => URL.revokeObjectURL(u));
  }

  /* ---------- images ---------- */

  let zoom = 'fit';
  let natural = { w: 0, h: 0 };

  const fitScale = () => {
    const box = stage.getBoundingClientRect();
    const pad = window.innerWidth <= 768 ? 16 : 48;
    if (!natural.w || !natural.h) return 1;
    return Math.min(1, (box.width - pad) / natural.w, (box.height - pad) / natural.h);
  };
  const scaleNow = () => (zoom === 'fit' ? fitScale() : zoom);

  function applyZoom() {
    const s = scaleNow();
    setText('.fv-zoom-level', `${Math.round(s * 100)}%`);
    if (view.kind === 'image') {
      const img = stage.querySelector('.fv-image');
      if (!img) return;
      img.style.width = `${Math.max(1, natural.w * s)}px`;
      img.style.height = `${Math.max(1, natural.h * s)}px`;
      stage.classList.toggle('is-zoomed', zoom !== 'fit' && (natural.w * s > stage.clientWidth || natural.h * s > stage.clientHeight));
    } else if (view.kind === 'pdf') view.repaintPdf?.();
  }
  function setZoom(z) {
    zoom = z === 'fit' ? 'fit' : Math.min(8, Math.max(0.1, z));
    applyZoom();
  }
  const zoomBy = (f) => setZoom(scaleNow() * f);

  /* ---------- the renderers ---------- */

  const RENDER = {
    async image(blob) {
      const src = objectUrl(blob);
      stage.innerHTML = `<div class="fv-canvas"><img class="fv-image" alt="${esc(view.ref.name)}" draggable="false"></div>`;
      const img = stage.querySelector('img');
      await new Promise((resolve) => { img.onload = resolve; img.onerror = resolve; img.src = src; });
      natural = { w: img.naturalWidth || 800, h: img.naturalHeight || 600 };
      if (!img.naturalWidth && extOf(view.ref.name) === 'svg') natural = { w: 800, h: 800 };
      setText('[data-fv-meta]', `${meta(blob)}${img.naturalWidth ? ` · ${img.naturalWidth} × ${img.naturalHeight}` : ''}`);
      if (img.naturalWidth) {
        const g = (a, b) => (b ? g(b, a % b) : a);
        const d = g(img.naturalWidth, img.naturalHeight);
        const ratio = `${img.naturalWidth / d}:${img.naturalHeight / d}`;
        setSpecs({ Dimensions: `${num(img.naturalWidth)} × ${num(img.naturalHeight)} px`, Megapixels: (img.naturalWidth * img.naturalHeight / 1e6).toFixed(2), 'Aspect ratio': ratio.length <= 7 ? ratio : (img.naturalWidth / img.naturalHeight).toFixed(2) + ':1' });
      }
      if (/jpe?g$/i.test(extOf(view.ref.name)) || blob.type === 'image/jpeg') {
        import('./file-engine.js').then(({ readExif }) => readExif(blob)).then((exif) => {
          if (!exif?.present || view.blob !== blob) return;
          const extra = {};
          for (const t of exif.tags.slice(0, 10)) extra[t.name] = String(t.value);
          extra['Location data'] = exif.gps ? 'Yes (GPS in the file)' : 'None';
          setSpecs(extra);
        }).catch(() => {});
      }
      applyZoom();
      // Drag to pan a zoomed picture; double click to switch between fit and actual size.
      let drag = null;
      const down = (e) => { if (!stage.classList.contains('is-zoomed') || e.button) return; drag = { x: e.clientX, y: e.clientY, l: stage.scrollLeft, t: stage.scrollTop }; stage.setPointerCapture?.(e.pointerId); stage.classList.add('is-panning'); };
      const move = (e) => { if (!drag) return; stage.scrollLeft = drag.l - (e.clientX - drag.x); stage.scrollTop = drag.t - (e.clientY - drag.y); };
      const up = () => { drag = null; stage.classList.remove('is-panning'); };
      const dbl = () => setZoom(zoom === 'fit' ? 1 : 'fit');
      const wheel = (e) => { if (!(e.ctrlKey || e.metaKey)) return; e.preventDefault(); zoomBy(e.deltaY < 0 ? 1.1 : 0.9); };
      stage.addEventListener('pointerdown', down);
      stage.addEventListener('pointermove', move);
      stage.addEventListener('pointerup', up);
      stage.addEventListener('pointercancel', up);
      img.addEventListener('dblclick', dbl);
      stage.addEventListener('wheel', wheel, { passive: false });
      view.cleanup.push(() => {
        stage.removeEventListener('pointerdown', down); stage.removeEventListener('pointermove', move);
        stage.removeEventListener('pointerup', up); stage.removeEventListener('pointercancel', up);
        stage.removeEventListener('wheel', wheel); stage.classList.remove('is-zoomed', 'is-panning');
      });
    },

    async pdf(blob, token) {
      const { openPdfJs } = await import('./pdf/pdfjs-loader.js');
      let doc;
      try {
        ({ doc } = await openPdfJs(new Uint8Array(await blob.arrayBuffer()), {
          onPassword: async (why) => {
            const { tbPrompt } = await import('./dialog.js');
            return tbPrompt(why === 'incorrect' ? 'That password is not right. Try again:' : 'This PDF is protected. Enter its password:', '', { title: view.ref.name });
          },
        }));
      } catch (err) {
        if (token !== loadToken) return;
        if (err?.name === 'PasswordCancelled' || /password/i.test(err?.message || '')) { stage.innerHTML = `<div class="fv-empty">${icon('alert')}<p>This PDF is password protected.</p></div>`; return; }
        // pdf.js could not read it; the browser's own viewer may.
        stage.innerHTML = `<iframe class="fv-frame" src="${objectUrl(blob)}" title="${esc(view.ref.name)}"></iframe>`;
        return;
      }
      if (token !== loadToken) { doc.destroy?.(); return; }
      view.cleanup.push(() => doc.destroy?.());
      view.pdfDoc = doc;
      // The text is editable where it sits, like a Word document's: click a line and type.
      const { createPdfTextLayer } = await import('./pdf/live-edit.js');
      if (token !== loadToken) return;
      const textLayer = createPdfTextLayer({ doc, onChange: (n) => { view.dirty = n > 0; view.editing = n > 0; paintChrome(); } });
      view.textLayer = textLayer;
      view.cleanup.push(() => { textLayer.destroy(); if (view.textLayer === textLayer) view.textLayer = null; });
      const first = await doc.getPage(1);
      const base = first.getViewport({ scale: 1 });
      natural = { w: base.width, h: base.height };
      stage.innerHTML = `<div class="fv-pages">${Array.from({ length: doc.numPages }, (_, i) => `<div class="fv-page" data-page="${i + 1}"><canvas></canvas><span class="fv-page-no">${i + 1}</span></div>`).join('')}</div>`;
      setText('[data-fv-meta]', `${meta(blob)} · ${doc.numPages} page${doc.numPages === 1 ? '' : 's'}`);
      {
        const mm = (pt) => Math.round(pt / 72 * 25.4);
        const named = [['A4', 210, 297], ['Letter', 216, 279], ['Legal', 216, 356], ['A3', 297, 420], ['A5', 148, 210]].find(([, w, h]) => Math.abs(Math.min(mm(base.width), mm(base.height)) - w) <= 2 && Math.abs(Math.max(mm(base.width), mm(base.height)) - h) <= 2)?.[0];
        setSpecs({ Pages: num(doc.numPages), 'Page size': `${named ? `${named}, ` : ''}${mm(base.width)} × ${mm(base.height)} mm${base.width > base.height ? ', landscape' : ''}` });
        doc.getMetadata?.().then(({ info = {} } = {}) => {
          if (token !== loadToken) return;
          const pdfDate = (d) => { const m = /D:(\d{4})(\d{2})?(\d{2})?(\d{2})?(\d{2})?/.exec(d || ''); return m ? fmtDate(new Date(+m[1], (+m[2] || 1) - 1, +m[3] || 1, +m[4] || 0, +m[5] || 0)) : ''; };
          setSpecs({ Title: info.Title || '', Author: info.Author || '', 'Made with': [...new Set([info.Creator, info.Producer].filter(Boolean))].join(' · '), 'PDF version': info.PDFFormatVersion || '', 'Created on': pdfDate(info.CreationDate), Encrypted: info.IsEncrypted ? 'Yes' : '' });
        }).catch(() => {});
      }
      const drawn = new Map();   // page → scale it was drawn at
      const pdfScale = () => (zoom === 'fit' ? Math.min(stage.clientWidth - (window.innerWidth <= 768 ? 16 : 64), 920) / natural.w : zoom);
      const draw = async (box) => {
        const n = Number(box.dataset.page);
        const s = pdfScale();
        if (drawn.get(n) === s) return;
        drawn.set(n, s);
        const page = n === 1 ? first : await doc.getPage(n);
        const vp = page.getViewport({ scale: s });
        const dpr = Math.min(window.devicePixelRatio || 1, 2);
        const canvas = box.querySelector('canvas');
        canvas.width = Math.floor(vp.width * dpr);
        canvas.height = Math.floor(vp.height * dpr);
        try {
          await page.render({ canvasContext: canvas.getContext('2d', { willReadFrequently: true }), viewport: vp, transform: dpr !== 1 ? [dpr, 0, 0, dpr, 0, 0] : null }).promise;
          if (drawn.get(n) === s) textLayer.attach(box, n, s).catch(() => {});
        } catch { drawn.delete(n); }
      };
      const sizeBoxes = () => {
        const s = pdfScale();
        stage.querySelectorAll('.fv-page').forEach((box) => {
          box.style.width = `${natural.w * s}px`;
          box.style.height = `${natural.h * s}px`;
        });
        setText('.fv-zoom-level', `${Math.round(s * 100)}%`);
      };
      const seen = new IntersectionObserver((entries) => entries.forEach((e) => e.isIntersecting && draw(e.target)), { root: stage, rootMargin: '600px 0px' });
      stage.querySelectorAll('.fv-page').forEach((box) => seen.observe(box));
      view.repaintPdf = () => { sizeBoxes(); textLayer.layout(pdfScale()); stage.querySelectorAll('.fv-page').forEach((box) => { const r = box.getBoundingClientRect(); if (r.bottom > -600 && r.top < innerHeight + 600) draw(box); }); };
      view.cleanup.push(() => seen.disconnect());
      sizeBoxes();
    },

    async office(blob, token) {
      const id = editorIdFor(view.ref.name);
      const mod = await EDITORS[id]();
      if (token !== loadToken) return;
      // An instance of its own, so a Scribe open elsewhere keeps its document.
      const instance = Object.create(mod.default);
      stage.innerHTML = '<div class="fv-doc is-viewing"></div>';
      const host = stage.firstElementChild;
      await instance.render(host, {});
      view.editor = { id, instance, host };
      await instance.setArtifact({ name: view.ref.name, path: view.ref.path || null, storage: view.ref.storage || 'offline', blob, content: blob });
      if (token !== loadToken) return;
      const dx = host.querySelector('.dx');
      officeSpecs();
      let specTimer = 0;
      const refreshSpecs = () => { clearTimeout(specTimer); specTimer = setTimeout(officeSpecs, 300); };
      host.addEventListener('input', refreshSpecs);
      host.addEventListener('click', refreshSpecs);
      view.cleanup.push(() => { clearTimeout(specTimer); host.removeEventListener('input', refreshSpecs); host.removeEventListener('click', refreshSpecs); });
      // The shell marks the document dirty on any change; follow it.
      const watch = new MutationObserver(() => {
        const dirty = dx.classList.contains('is-dirty');
        if (dirty && !view.editing) startEditing();
        if (dirty !== view.dirty) { view.dirty = dirty; paintChrome(); }
      });
      watch.observe(dx, { attributes: true, attributeFilter: ['class'] });
      // Typing anywhere in the document starts an edit session.
      const typing = (e) => {
        if (view.editing || e.ctrlKey || e.metaKey || e.altKey) return;
        if (e.key.length === 1 || ['Backspace', 'Delete', 'Enter'].includes(e.key)) startEditing();
      };
      host.addEventListener('keydown', typing, true);
      host.addEventListener('beforeinput', () => startEditing(), true);
      host.addEventListener('paste', () => startEditing(), true);
      view.cleanup.push(() => { watch.disconnect(); host.removeEventListener('keydown', typing, true); });
    },

    async markdown(blob) {
      const { renderMarkdown } = await import('../views/saved.js');
      const text = await textOf(blob);
      stage.innerHTML = `<article class="fv-sheet sv-md">${renderMarkdown(text)}</article>`;
      setSpecs({ ...textStats(text), Headings: num((text.match(/^#{1,6}\s/gm) || []).length), Links: num((text.match(/\]\(/g) || []).length) });
    },
    async csv(blob) {
      const { renderCsvTable } = await import('../views/saved.js');
      const text = await textOf(blob);
      stage.innerHTML = `<div class="fv-sheet fv-table">${renderCsvTable(text, extOf(view.ref.name) === 'tsv' ? '\t' : ',')}</div>`;
      const rowsN = stage.querySelectorAll('tbody tr').length, colsN = stage.querySelector('tr')?.children.length || 0;
      setSpecs({ Rows: num(rowsN), Columns: num(colsN), Characters: num([...text].length) });
    },
    async json(blob) {
      let text = await textOf(blob);
      const raw = text;
      try {
        const data = JSON.parse(text);
        text = JSON.stringify(data, null, 2);
        setSpecs({ Valid: 'Yes', Contains: Array.isArray(data) ? `A list of ${num(data.length)}` : data && typeof data === 'object' ? `An object with ${num(Object.keys(data).length)} keys` : typeof data, Characters: num([...raw].length), Lines: num(raw.split(/\n/).length) });
      } catch (err) { setSpecs({ Valid: `No: ${String(err.message || '').slice(0, 80)}`, Characters: num([...raw].length) }); }
      stage.innerHTML = `<pre class="fv-sheet fv-code">${esc(text)}</pre>`;
    },
    async html(blob) {
      // Scripts may run, but never with this page's origin.
      const text = await textOf(blob);
      stage.innerHTML = `<iframe class="fv-frame fv-frame-page" sandbox="allow-scripts" srcdoc="${esc(text)}" title="${esc(view.ref.name)}"></iframe>`;
      const title = /<title[^>]*>([^<]*)<\/title>/i.exec(text)?.[1]?.trim();
      setSpecs({ 'Page title': title || '', Lines: num(text.split(/\n/).length), Characters: num([...text].length), Scripts: num((text.match(/<script\b/gi) || []).length), Images: num((text.match(/<img\b/gi) || []).length) });
    },
    async text(blob) {
      const text = await textOf(blob);
      setSpecs({ ...textStats(text), Encoding: 'UTF-8', 'Line endings': /\r\n/.test(text) ? 'Windows (CRLF)' : 'Unix (LF)' });
      stage.innerHTML = text.length ? `<pre class="fv-sheet fv-code">${esc(text)}</pre>` : `<div class="fv-empty">${icon('file')}<p>This file is empty.</p></div>`;
    },
        async audio(blob) {
// The bar under the player shows the part kept by Trim (with the waveform) while there is an edit.
stage.innerHTML = `<div class="fv-media fv-audio"><span class="fv-audio-art">${icon('music')}</span><strong>${esc(view.ref.name)}</strong><audio controls autoplay src="${objectUrl(blob)}"></audio><div class="fv-media-bar" hidden></div></div>`;
mediaSpecs(stage.querySelector('audio'));
},
async video(blob) {
stage.innerHTML = `<div class="fv-media fv-video"><video controls autoplay playsinline src="${objectUrl(blob)}"></video><div class="fv-media-bar" hidden></div></div>`;
mediaSpecs(stage.querySelector('video'));
},
    async binary(blob) {
      const { getFileTypeIcon } = await import('./file-icons.js');
      // Plenty of files with unknown endings are just text (configs, scripts, logs): show them as text.
      if (blob && !KNOWN_BINARY.test(view.ref.name || '') && await looksLikeText(blob)) {
        view.kind = 'text';
        root.dataset.kind = 'text';
        await RENDER.text(blob);
        paintChrome();
        return;
      }
      // An archive shows what is inside; any entry goes to the results to save or download.
      if (/\.(zip|tar|tgz|gz)$/i.test(view.ref.name || '') && blob) {
        try {
          const { unpackArchive } = await import('../tools/file-decompressor.js');
          const entries = await unpackArchive(view.ref.name, await blob.arrayBuffer());
          const total = entries.reduce((n, e) => n + (e.data?.byteLength || 0), 0);
          setSpecs({ Files: num(entries.length), 'Unpacked size': formatSize(total), ...(total ? { 'Space saved': `${Math.max(0, Math.round((1 - blob.size / total) * 100))}%` } : {}) });
          stage.innerHTML = entries.length ? `<div class="fv-sheet fv-archive" role="list">${entries.map((e, i) => `<button type="button" class="fv-archive-row" role="listitem" data-entry="${i}" title="Take ${esc(e.name)} out">${getFileTypeIcon(e.name, '', 20)}<span>${esc(e.name)}</span><small>${formatSize(e.data?.byteLength || 0)}</small>${icon('download')}</button>`).join('')}</div>`
            : `<div class="fv-empty">${icon('file')}<p>This archive is empty.</p></div>`;
          stage.querySelector('.fv-archive')?.addEventListener('click', (ev) => {
            const row = ev.target.closest('[data-entry]');
            const e = row && entries[Number(row.dataset.entry)];
            if (e) addOutput(new Blob([e.data]), e.name.split('/').pop());
          });
          return;
        } catch { /* not readable: fall through to the plain card */ }
      }
      stage.innerHTML = `<div class="fv-empty">${getFileTypeIcon(view.ref.name, '', 48)}<p>There's no preview for this kind of file.</p>
        <span class="fv-empty-actions">
          <button type="button" class="btn btn-secondary btn-sm" data-fv="download">${icon('download')}<span>Download</span></button>
          ${openWith[0] ? `<button type="button" class="btn btn-primary btn-sm" data-fv="open-top">${openWith[0].icon || icon('sparkle')}<span>${esc(actionLabel(openWith[0]))}</span></button>` : ''}
        </span></div>`;
    },
  };

  function mediaSpecs(el) {
    el?.addEventListener('loadedmetadata', () => {
      const d = el.duration;
      const len = Number.isFinite(d) ? `${Math.floor(d / 3600) ? `${Math.floor(d / 3600)}:` : ''}${String(Math.floor(d / 60) % 60).padStart(Math.floor(d / 3600) ? 2 : 1, '0')}:${String(Math.floor(d % 60)).padStart(2, '0')}` : '';
      setSpecs({ Length: len, ...(el.videoWidth ? { Dimensions: `${num(el.videoWidth)} × ${num(el.videoHeight)} px` } : {}), ...(view.blob?.size && Number.isFinite(d) && d > 0 ? { 'Average bitrate': `${Math.round(view.blob.size * 8 / d / 1000)} kbps` } : {}) });
    }, { once: true });
  }

  const textOf = async (blob) => (blob.size > 4_000_000 ? `${await blob.slice(0, 4_000_000).text()}\n…` : blob.text());

  /* ---------- editing office files ---------- */

  function startEditing({ focus = false } = {}) {
    if (view.kind !== 'office' || view.editing) return;
    view.editing = true;
    view.editor?.host.querySelector('.fv-doc, .dx')?.closest('.fv-doc')?.classList.remove('is-viewing');
    stage.querySelector('.fv-doc')?.classList.remove('is-viewing');
    paintChrome();
    if (focus) stage.querySelector('[contenteditable="true"], .dx-body [tabindex]')?.focus?.();
  }

    async function save({ copy = false } = {}) {
if (view.kind === 'pdf') return savePdfText();
if (isMediaKind(view.kind)) return saveMediaFromBar(copy);
    const shell = view.editor?.instance?._shell;
    if (!shell) return;
    await shell.save();
    view.dirty = shell.state.dirty;
    // A legacy format is saved beside the original as its modern sibling.
    if (shell.state.path && shell.state.path !== view.ref.path) files[at] = view.ref = { ...view.ref, path: shell.state.path, name: shell.state.name, blob: null };
    else if (!view.dirty) view.ref.blob = null;
    setText('[data-fv-meta]', meta(null));
    paintChrome();
  }

  /* ---------- the phone dock's More ---------- */

  async function dockMore(button) {
    const primary = (DOCK_PRIMARY[view.kind] || []).map(([id]) => id);
    const rest = toolsFor_(view.kind).filter((t) => !primary.includes(t.id) && !(t.id === 'pdf-colour' && primary.includes('colour-filters')));
    const extra = view.kind === 'pdf' ? [{ label: 'Annotate & fill forms', icon: icon('pencil'), action: () => openPdfEditor() }] : [];
    const { openMenuFromButton } = await import('./context-menu.js');
    openMenuFromButton(button, { label: 'More tools', items: [...extra, ...rest.map((t) => ({ label: t.label, icon: icon(t.icon), action: () => openTool(t.id) })), ...(isMediaKind(view.kind) && view.dirty ? [{ label: 'Discard changes', icon: icon('refresh'), destructive: true, action: () => view.media?.reset() }] : [])] });
  }

  /* ---------- colour filters, live ----------
     The filter shows on the picture or the pages as it is chosen; Save writes it into the file
     (Save as copy keeps the original). Nothing is downloaded. */

  async function openFilters() {
    if (!['image', 'pdf'].includes(view.kind) || !view.blob) return;
    if (tool?.id === 'colour-filters') { closeTool(); return; }
    await closeTool({ keepBatch: true });
    const F = await import('./viewer-filters.js');
    const state = { ...F.DEFAULT_STATE };
    const apply = () => {
      stage.style.setProperty('--fv-filter', F.cssFilter(state));
      host.querySelectorAll('[data-preset]').forEach((b) => { const on = b.dataset.preset === state.preset; b.classList.toggle('is-on', on); b.setAttribute('aria-checked', String(on)); });
      host.querySelectorAll('[data-adjust]').forEach((r) => { r.value = state[r.dataset.adjust]; r.nextElementSibling.textContent = `${state[r.dataset.adjust]}%`; });
      const same = F.isIdentity(state);
      host.querySelectorAll('[data-filter-save]').forEach((b) => { b.disabled = same; });
    };
    // A small picture of the file for each preset's swatch.
    let thumb = '';
    if (view.kind === 'image') thumb = objectUrl(view.blob);
    else {
      const c = stage.querySelector('.fv-page canvas');
      if (c?.width) { const t = document.createElement('canvas'); t.width = 120; t.height = Math.round(120 * c.height / c.width); t.getContext('2d').drawImage(c, 0, 0, t.width, t.height); thumb = t.toDataURL('image/jpeg', 0.8); }
    }
    panel.hidden = false;
    root.classList.add('has-panel', 'has-compact-panel');
    holdPanelBack();
    root.classList.remove('has-wide-panel');
    setText('[data-fv-panel-title]', 'Colour filters');
    setText('[data-fv-panel-note]', batchRefs ? `${batchRefs.length} images` : view.ref.name);
    root.querySelectorAll('[data-fv-tool]').forEach((b) => b.classList.toggle('is-active', b.dataset.fvTool === 'colour-filters'));
    const many = (batchRefs || []).length > 1;
    const sliders = [['brightness', 'Brightness', 50, 150], ['contrast', 'Contrast', 50, 200], ['saturation', 'Saturation', 0, 200]];
    panelBody.innerHTML = `<div class="fv-tool fv-filters">
      <div class="fv-filter-set" role="radiogroup" aria-label="Filter">${F.PRESETS.map((p) => `<button type="button" class="fv-filter" data-preset="${p.id}" role="radio" aria-checked="false"><span class="fv-filter-thumb"${thumb ? ` style="background-image:url('${thumb}');filter:${F.cssFilter({ ...F.DEFAULT_STATE, preset: p.id })}"` : ''}></span><span class="fv-filter-name">${esc(p.label)}</span></button>`).join('')}</div>
      <div class="fv-filter-sliders">${sliders.map(([k, label, min, max]) => `<label class="fv-filter-slider"><span>${label}</span><input type="range" min="${min}" max="${max}" step="1" data-adjust="${k}" aria-label="${label}"><output></output></label>`).join('')}</div>
      ${view.kind === 'pdf' ? '<p class="fv-filter-note">Saving draws each page as a picture with the filter, so its text can no longer be selected or edited. Save as copy keeps the original.</p>' : ''}
      <div class="fv-filter-actions">
        <button type="button" class="btn btn-secondary btn-sm" data-filter-reset>Reset</button>
        <span></span>
        <button type="button" class="btn btn-secondary btn-sm" data-filter-save="copy">Save as copy</button>
        <button type="button" class="btn btn-primary btn-sm" data-filter-save="replace">${many ? `Save ${batchRefs.length}` : 'Save'}</button>
      </div>
    </div>`;
    const host = panelBody.firstElementChild;
    tool = { id: 'colour-filters', instance: { destroy: () => stage.style.removeProperty('--fv-filter') } };
    host.addEventListener('click', async (e) => {
      const preset = e.target.closest('[data-preset]')?.dataset.preset;
      if (preset) { state.preset = preset; apply(); return; }
      if (e.target.closest('[data-filter-reset]')) { Object.assign(state, F.DEFAULT_STATE); apply(); return; }
      const mode = e.target.closest('[data-filter-save]')?.dataset.filterSave;
      if (mode) await saveFiltered(F, state, mode === 'copy', host);
    });
    host.addEventListener('input', (e) => { const k = e.target.dataset?.adjust; if (k) { state[k] = Number(e.target.value); apply(); } });
    apply();
    if (window.innerWidth > 768 && view.kind === 'image') requestAnimationFrame(applyZoom);
  }

  async function saveFiltered(F, state, copy, host) {
    const { fs } = await import('./filesystem.js');
    const buttons = host.querySelectorAll('button');
    buttons.forEach((b) => { b.disabled = true; });
    const busy = host.querySelector(copy ? '[data-filter-save="copy"]' : '[data-filter-save="replace"]');
    const label = busy.textContent;
    busy.textContent = 'Saving…';
    try {
      const refs = batchRefs || [view.ref];
      let wrote = 0;
      for (const r of refs) {
        const blob = r === view.ref ? view.blob : await surface.blobOf(r);
        const out = view.kind === 'pdf'
          ? await F.filterPdfBlob(view.pdfDoc, state, { onProgress: (f) => { busy.textContent = `Saving… ${Math.round(f * 100)}%`; } })
          : await F.filterImageBlob(blob, state);
        const sameType = out.type === (blob.type || mimeOf(r.name));
        const preset = F.PRESETS.find((p) => p.id === state.preset);
        const name = `${stemOf(r.name || 'file')}${copy || !sameType ? ` (${(preset?.id === 'none' ? 'adjusted' : preset.label).toLowerCase()})` : ''}.${out.type === 'application/pdf' ? 'pdf' : out.type.split('/')[1].replace('jpeg', 'jpg')}`;
        if (!r.path) { addOutput(out, name); continue; }
        const target = copy || !sameType ? await uniquePath(folderOf(r.path), name) : r.path;
        await fs.writeFile(target, out, { mimeType: out.type, storage: r.storage || 'offline' });
        wrote++;
      }
      if (wrote) {
        flash(copy ? `Saved a copy beside ${refs.length > 1 ? 'each picture' : view.ref.name}.` : `Saved ${refs.length > 1 ? `${refs.length} pictures` : view.ref.name}.`, 'success');
        files[at] = view.ref = { ...view.ref, blob: null };
        closeTool();
        await show(at, { force: true });
      } else {
        buttons.forEach((b) => { b.disabled = false; });
        busy.textContent = label;
      }
    } catch (err) {
      buttons.forEach((b) => { b.disabled = false; });
      busy.textContent = label;
      flash(err?.message || 'Could not save the filter.', 'error');
    }
  }

  /* ---------- audio and video, edited live ----------

One edit per file: trim, sound, speed and size play on the file as they are chosen

(js/lib/media/viewer-media.js). Save runs it once in ffmpeg.wasm and writes the file back;

Save as copy keeps the original. A GIF, the extracted audio or a converted file go to the

tray to save or download. */


async function mediaEditor() {

if (view.media) return view.media;

const el = stage.querySelector('.fv-media audio, .fv-media video');

const bar = stage.querySelector('.fv-media-bar');

if (!el || !bar || !view.blob) return null;

const M = await import('./media/viewer-media.js');

if (!el.isConnected || !bar.isConnected || stage.querySelector('.fv-media audio, .fv-media video') !== el) return null;

if (view.media) return view.media;

const ed = M.createMediaEditor({

media: el, bar, kind: view.kind, name: view.ref.name, size: view.blob.size,

onChange: (dirty) => { if (view.media !== ed) return; view.dirty = dirty; view.editing = dirty; paintChrome(); },

});

view.media = ed;

view.cleanup.push(() => { ed.destroy(); if (view.media === ed) view.media = null; });

ed.loadWave(view.blob);

return ed;

}


async function openMediaTool(id) {

if (!isMediaKind(view.kind) || !view.blob) return;

if (tool?.id === id) { closeTool(); return; }

await closeTool({ keepBatch: true });

const ed = await mediaEditor();

if (!ed) return;

const section = id.replace(/^media-/, '');

const exporting = ['gif', 'extract', 'convert'].includes(section);

const label = toolsFor_(view.kind).find((t) => t.id === id)?.label || 'Edit';

panel.hidden = false;

root.classList.add('has-panel', 'has-compact-panel');

root.classList.remove('has-wide-panel');

holdPanelBack();

const many = (batchRefs || []).length > 1;

setText('[data-fv-panel-title]', exporting || many ? label : view.kind === 'video' ? 'Edit video' : 'Edit audio');

setText('[data-fv-panel-note]', many ? `${batchRefs.length} ${view.kind === 'video' ? 'videos' : 'audio files'}` : view.ref.name);

const mark = (tid) => root.querySelectorAll('[data-fv-tool]').forEach((b) => b.classList.toggle('is-active', b.dataset.fvTool === tid));

mark(id);

tool = { id, instance: { destroy: () => ed.closePanel() } };

ed.renderPanel(panelBody, section, {

batch: batchRefs,

onSave: (o) => saveMedia(o),

onExport: (o) => exportMedia(o),

onSection: (s) => { if (tool) tool.id = `media-${s}`; mark(`media-${s}`); },

});

}


// Save from the header or Ctrl+S with the panel closed: the panel opens to show the progress.

async function saveMediaFromBar(copy) {

if (!view.media?.dirty) return;

if (!tool?.id?.startsWith('media-') || ['media-gif', 'media-extract', 'media-convert'].includes(tool.id)) await openMediaTool('media-trim');

panelBody.querySelector(`[data-save="${copy ? 'copy' : 'replace'}"]`)?.click();

}


const mediaWord = () => (view.kind === 'video' ? 'video' : 'audio file');

async function mediaInputs() {

const M = await import('./media/viewer-media.js');

const refs = batchRefs || [view.ref];

return { M, refs, read: async (r) => {

const blob = r === view.ref ? view.blob : await surface.blobOf(r);

const duration = r === view.ref && view.media?.duration ? view.media.duration : await M.durationOf(blob, r.name);

return { blob, duration };

} };

}

const stepLabel = (i, n, label) => `${n > 1 ? `${i + 1} of ${n} · ` : ''}${label === 'Processing' ? 'Working' : label}`;


async function saveMedia({ copy, signal, progress }) {

const ed = view.media;

if (!ed) return;

const [P, { fs }, { M, refs, read }] = await Promise.all([import('./media/edit-plan.js'), import('./filesystem.js'), mediaInputs()]);

let wrote = 0;

try {

for (const [i, r] of refs.entries()) {

const { blob, duration } = await read(r);

const kept = duration ? (P.outputLength(ed.state, duration) || duration) / duration : 1;

const problem = M.sizeProblem(blob.size, kept);

if (problem) throw new Error(problem);

const plan = { ...P.planEdit(view.kind, r.name, ed.state, { duration, size: blob.size }), length: P.outputLength(ed.state, duration) };

const out = await M.runPlan(blob, plan, { signal, onProgress: (f, label) => progress(f, stepLabel(i, refs.length, label)) });

if (signal?.aborted) throw Object.assign(new Error('Cancelled'), { cancelled: true });

const sameType = plan.format === extOf(r.name);

const name = copy || !sameType ? P.outputName(r.name, { format: plan.format, suffix: copy ? 'edited' : '' }) : r.name;

if (!r.path) { addOutput(out, name); continue; }

const target = copy || !sameType ? await uniquePath(folderOf(r.path), name) : r.path;

await fs.writeFile(target, out, { mimeType: out.type, storage: r.storage || 'offline' });

wrote++;

}

if (wrote) {

const before = view.blob?.size;

flash(copy ? `Saved a copy beside ${refs.length > 1 ? `each ${mediaWord()}` : view.ref.name}.` : `Saved ${refs.length > 1 ? `${refs.length} files` : view.ref.name}.`, 'success');

view.dirty = false;

files[at] = view.ref = { ...view.ref, blob: null };

closeTool();

await show(at, { force: true });

if (!copy && before && view.blob && refs.length === 1) setSpecs({ 'Before saving': formatSize(before) });

}

} catch (err) {

const partial = wrote ? `${wrote} ${wrote === 1 ? 'file was' : 'files were'} saved before stopping.` : 'Nothing was changed.';
flash(err?.cancelled ? `Stopped. ${partial}` : `${err?.message || 'Could not save.'}${wrote ? ` ${partial}` : ''}`, err?.cancelled ? 'info' : 'error');

}

}


async function exportMedia({ tool: kind, opts, signal, progress }) {

const ed = view.media;

if (!ed) return;

const [P, { M, refs, read }] = await Promise.all([import('./media/edit-plan.js'), mediaInputs()]);

try {

for (const [i, r] of refs.entries()) {

const { blob, duration } = await read(r);

// Several files: each is taken as it is; one: with this file's trim (and, to convert, its edits).

const state = refs.length > 1 ? P.defaultState(view.kind) : ed.state;

const plan = P.planExport(kind, view.kind, r.name, state, opts, { duration, size: blob.size });

const problem = M.sizeProblem(blob.size, duration && plan.length ? plan.length / duration : 1);

if (problem) throw new Error(problem);

const out = await M.runPlan(blob, plan, { signal, onProgress: (f, label) => progress(f, stepLabel(i, refs.length, label)) });

addOutput(out, plan.name);

}

} catch (err) {

flash(err?.cancelled ? 'Stopped.' : err?.message || 'Could not make it.', err?.cancelled ? 'info' : 'error');

}

}

  /* ---------- PDF text, edited in place ---------- */

  // Shows which lines can be edited and puts the caret in the first one.
  function editPdfText() {
    if (view.kind !== 'pdf') return;
    root.classList.add('is-pdf-text');
    const first = stage.querySelector('.fv-tl');
    if (first) { first.focus(); const r = document.createRange(); r.selectNodeContents(first); r.collapse(false); const sel = getSelection(); sel.removeAllRanges(); sel.addRange(r); }
    root.querySelector('.fv-dock [data-fv="edit-text"]')?.classList.add('is-active');
    const touch = matchMedia('(hover: none)').matches;
    flash(first ? (touch ? 'Tap any text to change it. Double-tap empty space to add a line.' : 'Click any text to change it. Double-click empty space to add a line.') : 'This PDF has no text to edit (it may be a scan: Make searchable first).');
  }

  async function savePdfText() {
    const changes = view.textLayer?.changes() || [];
    if (!changes.length || !view.blob) return;
    setText('[data-fv-meta]', 'Saving…');
    try {
      const { bakeTextEdits } = await import('./pdf/live-edit.js');
      const bytes = await bakeTextEdits(new Uint8Array(await view.blob.arrayBuffer()), changes);
      const blob = new Blob([bytes], { type: 'application/pdf' });
      view.dirty = false;
      if (view.ref.path) {
        const { fs } = await import('./filesystem.js');
        await fs.writeFile(view.ref.path, blob, { mimeType: 'application/pdf', storage: storageOf() });
        files[at] = view.ref = { ...view.ref, blob: null, size: blob.size };
        flash(`Saved ${view.ref.name}.`);
        await show(at, { force: true });
      } else {
        addOutput(blob, view.ref.name || 'edited.pdf');
        paintChrome();
      }
    } catch (err) {
      setText('[data-fv-meta]', meta(view.blob));
      flash(err?.message || 'Could not save the PDF.');
    }
  }

  async function flash(text, type = 'info') {
    const { showToast } = await import('../utils.js');
    showToast(text, type);
  }

  async function confirmDiscard() {
    const { tbConfirm } = await import('./dialog.js');
    return tbConfirm(`${view.ref.name} has changes that are not saved. Close it anyway?`, { title: 'Unsaved changes', confirmText: 'Discard changes', destructive: true });
  }

  /* ---------- the image tools ---------- */

  // The images a tool works on: the one on screen, or a whole selection from a context menu.
  let batchRefs = null;
  let outputs = [];          // what the tool produced: { blob, name, url }
  let releaseSink = null;
  // Back closes an open tool sheet (filters, a tool, Edit PDF) before it closes the viewer.
  let panelBack = null;
  const holdPanelBack = () => { if (!panelBack) panelBack = pushBack(() => { panelBack = null; closeTool(); }); };
  const dropPanelBack = () => { if (panelBack) { const d = panelBack; panelBack = null; d(); } };

    async function openTool(id) {
if (id === 'colour-filters' || id === 'pdf-colour') return openFilters();
if (isMediaKind(view.kind) && toolsFor_(view.kind).some((t) => t.id === mediaToolId(id, view.kind))) return openMediaTool(mediaToolId(id, view.kind));
    const reg = openWith.find((t) => t.id === id);
    const meta = toolsFor_(view.kind).find((t) => t.id === id) || (reg && { id, label: actionLabel(reg), wide: true });
    if (!meta || !view.blob) return;
    if (tool?.id === id) { closeTool(); return; }
    await closeTool({ keepBatch: true });
    panel.hidden = false;
    root.classList.add('has-panel');
    holdPanelBack();
    root.classList.toggle('has-wide-panel', WIDE_TOOLS.has(id) || !!meta.wide);
    setText('[data-fv-panel-title]', meta?.label || 'Tool');
    setText('[data-fv-panel-note]', batchRefs ? `${batchRefs.length} ${view.kind === 'pdf' ? 'PDFs' : 'images'}` : view.ref.name);
    root.querySelectorAll('[data-fv-tool]').forEach((b) => b.classList.toggle('is-active', b.dataset.fvTool === id));
    panelBody.innerHTML = '<div class="fv-loading"><span class="fv-spinner" aria-hidden="true"></span></div>';
    const mod = await loadTool(id);
    const instance = Object.create(mod.default);
    tool = { id, instance };
    panelBody.innerHTML = '';
    const host = document.createElement('div');
    host.className = `fv-tool fv-tool-${id}`;
    panelBody.appendChild(host);
    // While the tool is open its "download" lands in the tray below, to save or download from there.
    const engine = await import('./file-engine.js');
    releaseSink = engine.setOutputSink((blob, name) => addOutput(blob, name));
    const { toolSession } = await import('./analytics.js');
    await instance.render(host, { analytics: toolSession(id, view.kind === 'pdf' ? 'pdf' : 'images-files') });
    if (tool?.instance !== instance) return;
    relabel(host);
    // Straight in through the tool's own file input: no upload step for the person.
    const refs = batchRefs || [view.ref];
    const files = await Promise.all(refs.map(async (r) => {
      const b = r === view.ref ? view.blob : await surface.blobOf(r);
      return new File([b], r.name || 'file', { type: b.type || mimeOf(r.name) });
    }));
    if (tool?.instance !== instance) return;
    const input = host.querySelector('input[type="file"]');
    if (input && typeof DataTransfer === 'function') {
      const dt = new DataTransfer();
      files.forEach((f) => dt.items.add(f));
      input.files = dt.files;
      input.dispatchEvent(new Event('change', { bubbles: true }));
    } else {
      const { giveToTool } = await import('./interop.js');
      await giveToTool(instance, host, { name: view.ref.name, kind: 'image', blob: view.blob, type: view.blob.type, from: 'files' });
    }
    if (window.innerWidth > 768) requestAnimationFrame(applyZoom);
  }

  // The tools' own words assume a download; here the result goes to the tray.
  function relabel(host) {
    const words = [[/^Download all$/, 'Get results'], [/^Crop & download$/, 'Crop'], [/^Download Cleaned Image$/, 'Use cleaned image'], [/^Create PDF$/, 'Make PDF']];
    const walk = document.createTreeWalker(host, NodeFilter.SHOW_TEXT);
    for (let n = walk.nextNode(); n; n = walk.nextNode()) {
      const t = n.nodeValue.trim();
      for (const [re, to] of words) if (re.test(t) && n.parentElement?.closest('button')) n.nodeValue = n.nodeValue.replace(t, to);
    }
  }

  function closeTool({ keepBatch = false } = {}) {
    if (!keepBatch) dropPanelBack();
    releaseSink?.(); releaseSink = null;
    clearOutputs();
    if (!keepBatch) batchRefs = null;
    if (!tool) { panel.hidden = true; root.classList.remove('has-panel'); return; }
    try { tool.instance.destroy?.(); } catch { /* gone */ }
    tool = null;
    panel.hidden = true;
    panelBody.innerHTML = '';
    root.classList.remove('has-panel', 'has-wide-panel', 'has-compact-panel');
    root.querySelectorAll('[data-fv-tool]').forEach((b) => b.classList.remove('is-active'));
    if (view.kind === 'image') requestAnimationFrame(applyZoom);
    if (view.pdfEditing) { view.pdfEditing = false; return show(at, { force: true }); }
    return null;
  }

  /* ---------- Edit PDF: the full editor in the main area ---------- */

  async function openPdfEditor() {
    if (view.kind !== 'pdf' || !view.blob || view.pdfEditing) return;
    closeTool({ keepBatch: false });
    const blob = view.blob;
    view.cleanup.forEach((fn) => { try { fn(); } catch { /* gone */ } });
    view.cleanup = [];
    view.pdfEditing = true;
    stage.className = 'fv-stage fv-stage-pdfedit';
    stage.innerHTML = '<div class="fv-pdfedit"></div>';
    // The side panel names what is happening and collects what the editor exports.
    panel.hidden = false;
    holdPanelBack();
    root.classList.add('has-panel');
    setText('[data-fv-panel-title]', 'Edit PDF');
    setText('[data-fv-panel-note]', view.ref.name);
    panelBody.innerHTML = '<p class="fv-panel-hint">Edit in the main area. What you save or export appears here, ready to keep in Files or download. Close this panel to go back to viewing.</p>';
    const engine = await import('./file-engine.js');
    releaseSink = engine.setOutputSink((b, name) => addOutput(b, name));
    const mod = await PDF_TOOL_MODULES['pdf-editor']();
    const instance = Object.create(mod.default);
    tool = { id: 'pdf-editor', instance };
    const host = stage.firstElementChild;
    const { toolSession } = await import('./analytics.js');
    await instance.render(host, { analytics: toolSession('pdf-editor', 'pdf') });
    if (tool?.instance !== instance) return;
    await instance.setArtifact?.({ name: view.ref.name, path: view.ref.path || null, storage: view.ref.storage || 'offline', blob, content: blob, kind: 'pdf' });
    paintChrome();
  }

  /* ---------- results: save to Files, or download ---------- */

  const resultsEl = $('[data-fv-results]');
  function clearOutputs() {
    outputs.forEach((o) => URL.revokeObjectURL(o.url));
    outputs = [];
    paintOutputs();
  }
  function addOutput(blob, name) {
    // The same name again replaces the earlier result (a second try with other settings).
    const old = outputs.find((o) => o.name === name);
    if (old) { URL.revokeObjectURL(old.url); outputs = outputs.filter((o) => o !== old); }
    outputs.push({ blob, name, url: URL.createObjectURL(blob) });
    paintOutputs();
    resultsEl.scrollIntoView?.({ block: 'nearest', behavior: 'smooth' });
  }
  function paintOutputs() {
    resultsEl.hidden = !outputs.length;
    // Results without a tool (files taken out of an archive) still get the panel to sit in.
    if (!tool) {
      panel.hidden = !outputs.length;
      root.classList.toggle('has-panel', outputs.length > 0);
      if (outputs.length) { setText('[data-fv-panel-title]', 'Taken out'); setText('[data-fv-panel-note]', view.ref.name); }
    }
    root.classList.toggle('has-results', outputs.length > 0);
    if (!outputs.length) { resultsEl.querySelector('ul').innerHTML = ''; return; }
    const many = outputs.length > 1;
    setText('[data-fv-results-title]', many ? `${outputs.length} results ready` : 'Result ready');
    resultsEl.querySelector('[data-fv="save-all"] span').textContent = many ? 'Save all to…' : 'Save to…';
    resultsEl.querySelector('[data-fv="download-all"] span').textContent = many ? 'Download all' : 'Download';
    const source = (o) => (batchRefs || [view.ref]).find((r) => stemOf(r.name) && o.name.startsWith(stemOf(r.name)));
    resultsEl.querySelector('ul').innerHTML = outputs.map((o, i) => {
      const from = source(o);
      const before = from === view.ref ? view.blob?.size : from?.size;
      const delta = before ? Math.round((o.blob.size / before - 1) * 100) : null;
      const img = /^image\//.test(o.blob.type);
      return `<li class="fv-result">
        <span class="fv-result-thumb">${img ? `<img src="${o.url}" alt="">` : icon('file')}</span>
        <span class="fv-result-text"><strong>${esc(o.name)}</strong><small>${formatSize(o.blob.size)}${delta != null && delta !== 0 ? ` · ${delta > 0 ? '+' : '−'}${Math.abs(delta)}%` : ''}</small></span>
        <button type="button" class="fv-icon" data-fv-save="${i}" title="Save to…" aria-label="Save ${esc(o.name)} to Files">${icon('folder')}</button>
        <button type="button" class="fv-icon" data-fv-download="${i}" title="Download to this device" aria-label="Download ${esc(o.name)}">${icon('download')}</button>
      </li>`;
    }).join('');
  }

  const stemOf = (n = '') => n.replace(/\.[^.]+$/, '');
  const folderOf = (p) => (p ? p.split('/').slice(0, -1).join('/') || '/' : null);
  const storageOf = () => view.ref.storage || 'offline';

  async function uniquePath(dir, name) {
    const { fs } = await import('./filesystem.js');
    const stem = stemOf(name), ext = name.slice(stem.length);
    let candidate = `${dir}/${name}`;
    for (let n = 2; n < 500 && await fs.stat(candidate, { storage: storageOf() }).catch(() => null); n++) candidate = `${dir}/${stem} ${n}${ext}`;
    return candidate;
  }

  async function saveOutputs(list, dir, { replace = false } = {}) {
    const { fs } = await import('./filesystem.js');
    const { showToast } = await import('../utils.js');
    try {
      const saved = [];
      for (const o of list) {
        const target = replace ? view.ref.path : await uniquePath(dir, o.name);
        await fs.writeFile(target, o.blob, { mimeType: o.blob.type || mimeOf(o.name), storage: storageOf() });
        saved.push(target);
      }
      showToast(saved.length === 1 ? `Saved to ${saved[0]}` : `Saved ${saved.length} files to ${dir}`, 'success');
      if (replace) { files[at] = view.ref = { ...view.ref, blob: null }; files[at] = view.ref; closeTool(); show(at, { force: true }); }
    } catch (err) {
      showToast(`Couldn't save: ${err?.message || err}`, 'error');
    }
  }

  /** "Save to…": beside the original, one of the usual folders, or over the original. */
  async function saveMenu(anchor, list) {
    const { openMenuFromButton } = await import('./context-menu.js');
    const here = folderOf(view.ref.path);
    const online = storageOf() === 'online';
    const folders = online ? [['/Online', 'Online Files']] : [['/Images', 'Images'], ['/Downloads', 'Downloads'], ['/Documents', 'Documents'], ['/Home', 'Home']];
    const sameKind = list.length === 1 && view.ref.path && extOf(list[0].name) === extOf(view.ref.name) && !batchRefs;
    const items = [
      ...(here ? [{ label: `Next to the original (${here.split('/').pop() || 'Files'})`, icon: icon('folder'), action: () => saveOutputs(list, here) }] : []),
      ...folders.filter(([p]) => p !== here).map(([p, label]) => ({ label, icon: icon('folder'), action: () => saveOutputs(list, p) })),
      ...(sameKind ? [{ separator: true }, { label: `Replace ${view.ref.name}`, icon: icon('replace'), destructive: true, action: async () => {
        const { tbConfirm } = await import('./dialog.js');
        if (await tbConfirm(`Replace ${view.ref.name} with this result? The original can't be brought back.`, { title: 'Replace original', confirmText: 'Replace', destructive: true })) saveOutputs(list, here, { replace: true });
      } }] : []),
    ];
    openMenuFromButton(anchor, { items, label: 'Save to' });
  }

  async function downloadOutputs(list) {
    const { saveToDevice } = await import('./file-engine.js');
    list.forEach((o, i) => setTimeout(() => saveToDevice(o.blob, o.name), i * 250));
  }

  resultsEl.addEventListener('click', (e) => {
    const save = e.target.closest('[data-fv-save]');
    const dl = e.target.closest('[data-fv-download]');
    if (save) saveMenu(save, [outputs[Number(save.dataset.fvSave)]].filter(Boolean));
    else if (dl) downloadOutputs([outputs[Number(dl.dataset.fvDownload)]].filter(Boolean));
    else if (e.target.closest('[data-fv="save-all"]')) saveMenu(e.target.closest('button'), outputs);
    else if (e.target.closest('[data-fv="download-all"]')) downloadOutputs(outputs);
  });

  /* ---------- Ask Assistant: beside the document, with the file attached ---------- */

  /* The mini Assistant: a small floating box over the file; the file is simply known. */
  let mini = null;
  // One talk per file, for as long as the viewer is open; gone when it closes.
  const miniSessions = new Map();
  async function askHere() {
    if (mini?.open) { if (mini.collapsed) mini.expand(); else mini.close(); return; }
    if (!view.blob) return;
    const { openMiniAssistant } = await import('./mini-assistant.js');
    const ref = view.ref, blob = view.blob, kind = view.kind, editor = view.editor;
    mini = openMiniAssistant({
      host: root.querySelector('.fv-main'),
      placeholder: kind === 'image' ? 'Ask about this picture…' : kind === 'pdf' || kind === 'office' ? 'Ask about this document…' : 'Ask about this file…',
      context: () => fileContext({ ref, blob, kind, editor }),
      onContinue: ({ question }) => continueInChat(question),
      session: (() => { const key = ref.path || ref.name; if (!miniSessions.has(key)) miniSessions.set(key, { turns: [], history: [] }); return miniSessions.get(key); })(),
    });
    root.classList.add('has-mini');
    // Folded into its corner button, the box gives the dock and the details button back.
    mini.onCollapse = (folded) => root.classList.toggle('has-mini', !folded);
    mini.onClose = () => { root.classList.remove('has-mini'); mini = null; stage.focus({ preventScroll: true }); };
  }

  /** What the Assistant should know about the open file, as text (and a picture for images). */
  async function fileContext({ ref, blob, kind, editor }) {
    const base = { name: ref.name || 'file', kind: kindLabel(ref.name || '', kind) };
    try {
      if (kind === 'office' && editor) {
        const host = editor.host;
        if (editor.id === 'scribe') return { ...base, text: host.querySelector('.dx-page')?.innerText || '' };
        if (editor.id === 'ledger') return { ...base, text: editor.instance.getArtifact?.()?.text || '' };
        if (editor.id === 'podium') {
          const deck = editor.instance._deck?.();
          const text = (deck?.slides || []).map((sl, i) => `Slide ${i + 1}:\n${sl.elements.map((el) => (el.paragraphs || []).map((p) => (p.runs || []).map((r) => r.text || '').join('')).join('\n')).filter(Boolean).join('\n')}${sl.notes ? `\nNotes: ${sl.notes}` : ''}`).join('\n\n');
          return { ...base, text };
        }
      }
      if (kind === 'pdf') {
        const [{ openPdfJs }, { extractText, pagesToText }] = await Promise.all([import('./pdf/pdfjs-loader.js'), import('./pdf/text.js')]);
        const { doc } = await openPdfJs(new Uint8Array(await blob.arrayBuffer()));
        const pages = await extractText(doc, { pages: Array.from({ length: Math.min(doc.numPages, 40) }, (_, i) => i) });
        doc.destroy?.();
        return { ...base, text: `(${doc.numPages} pages)\n${pagesToText(pages)}` };
      }
      if (kind === 'image') {
        const bmp = await createImageBitmap(blob);
        const s = Math.min(1, 1024 / Math.max(bmp.width, bmp.height));
        const c = document.createElement('canvas');
        c.width = Math.round(bmp.width * s); c.height = Math.round(bmp.height * s);
        c.getContext('2d').drawImage(bmp, 0, 0, c.width, c.height);
        return { ...base, text: `A picture, ${bmp.width} × ${bmp.height} pixels.`, image: c.toDataURL('image/jpeg', 0.85) };
      }
      if (['text', 'markdown', 'csv', 'json', 'html'].includes(kind)) return { ...base, text: await blob.text() };
    } catch (err) { console.warn('Could not read the file for the Assistant', err); }
    return { ...base, text: `A ${base.kind.toLowerCase()} of ${formatSize(blob.size)}.` };
  }

  /** The full Assistant, beside the document, with the file and the question. */
  async function continueInChat(question = '') {
    if (!view.blob) return;
    const { openAssistant, closeAssistant } = await import('./assistant-popup.js');
    root.classList.add('has-assistant');
    document.documentElement.classList.add('fv-assistant');
    const file = new File([view.blob], view.ref.name || 'file', { type: view.blob.type || mimeOf(view.ref.name) });
    await openAssistant({ full: true, artifact: { from: 'ask-assistant', name: file.name, file, prompt: question }, send: !!question, forcePopup: true });
    requestAnimationFrame(() => { if (zoom === 'fit') applyZoom(); });
    // Follow the pop-up: when it closes, the document takes the room back.
    const watch = new MutationObserver(() => {
      if (document.body.classList.contains('has-assistant-popup')) return;
      watch.disconnect();
      root.classList.remove('has-assistant');
      document.documentElement.classList.remove('fv-assistant');
      requestAnimationFrame(() => { if (zoom === 'fit') applyZoom(); });
    });
    watch.observe(document.body, { attributes: true, attributeFilter: ['class'] });
    closeAssistantWithViewer = () => { watch.disconnect(); document.documentElement.classList.remove('fv-assistant'); closeAssistant({ restoreFocus: false }); };
  }
  let closeAssistantWithViewer = null;

  /* ---------- small actions ---------- */

  async function copyImage() {
    const { showToast } = await import('../utils.js');
    try {
      let blob = view.blob;
      if (blob.type !== 'image/png') {
        const bmp = await createImageBitmap(blob);
        const c = document.createElement('canvas');
        c.width = bmp.width; c.height = bmp.height;
        c.getContext('2d').drawImage(bmp, 0, 0);
        blob = await new Promise((r) => c.toBlob(r, 'image/png'));
      }
      await navigator.clipboard.write([new ClipboardItem({ 'image/png': blob })]);
      showToast('Image copied', 'success');
    } catch { showToast('This browser could not copy the image.', 'error'); }
  }
  async function copyText() {
    const { showToast } = await import('../utils.js');
    try { await navigator.clipboard.writeText(await view.blob.text()); showToast('Copied', 'success'); } catch { showToast('Could not copy.', 'error'); }
  }
  function toggleFullscreen() {
    if (document.fullscreenElement) document.exitFullscreen?.();
    else root.requestFullscreen?.().catch(() => {});
  }
  async function openElsewhere(toolId) {
    if (view.dirty && !(await confirmDiscard())) return;
    const ref = view.ref;
    await close({ force: true });
    if (ref.path) {
      const { toItem, openIn } = await import('./interop.js');
      const blob = await surface.blobOf(ref);
      openIn(toolId, { ...toItem({ name: ref.name, type: ref.type || blob.type, blob, from: 'files' }), path: ref.path, storage: ref.storage || 'offline' });
    } else {
      const { toItem, openIn } = await import('./interop.js');
      const blob = await surface.blobOf(ref);
      openIn(toolId, toItem({ name: ref.name, type: ref.type || blob.type, blob, from: ref.from || null }));
    }
  }
  const step = (d) => { const n = at + d; if (n >= 0 && n < files.length) show(n); };

  /* ---------- wiring ---------- */

  root.addEventListener('click', (e) => {
    const toolBtn = e.target.closest('[data-fv-tool]');
    if (toolBtn) { openTool(toolBtn.dataset.fvTool); return; }
    const act = e.target.closest('[data-fv]')?.dataset.fv;
    if (act === 'close') close();
    else if (act === 'prev') step(-1);
    else if (act === 'next') step(1);
    else if (act === 'zoom-in') zoomBy(1.25);
    else if (act === 'zoom-out') zoomBy(0.8);
    else if (act === 'fit') setZoom(zoom === 'fit' ? 1 : 'fit');
    else if (act === 'edit') startEditing({ focus: true });
    else if (act === 'save') save();
    else if (act === 'panel-close') closeTool();
    else if (act === 'details-close') toggleDetails(false);
    else if (act === 'details') toggleDetails();
    else if (act === 'edit-pdf') openPdfEditor();
    else if (act === 'edit-text') editPdfText();
    else if (act === 'dock-more') dockMore(e.target.closest('button'));
    else if (act === 'download') surface.openDownloadMenu(view.ref, e.target.closest('button'));
    else if (act === 'open-top' && openWith[0]) runAction(openWith[0]);
  });

  const typingIn = (el) => !!el?.closest?.('input, textarea, select, [contenteditable=""], [contenteditable="true"], .fv-panel, .fv-doc');
  const keys = (e) => {
    if (!root.isConnected || document.querySelector('.custom-dialog-backdrop')) return;
    if (e.target?.closest?.('.asp, .mini-ast')) return;   // the Assistant (full or mini) has its own keys
    if (document.getElementById('toolbox-context-menu')) return;
    if (e.key === 'Escape') {
      e.preventDefault(); e.stopPropagation();
      if (tool) closeTool();
      else close();
      return;
    }
    if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's' && view.kind !== 'office') { e.preventDefault(); if (['pdf', 'audio', 'video'].includes(view.kind) && view.dirty) save(); return; }
    if (e.ctrlKey || e.metaKey || e.altKey || typingIn(e.target)) return;
    const k = e.key;
    if (k === 'ArrowLeft' || k === 'ArrowRight') { e.preventDefault(); e.stopPropagation(); step(k === 'ArrowRight' ? 1 : -1); }
    else if (['image', 'pdf'].includes(view.kind) && (k === '+' || k === '=')) { e.preventDefault(); e.stopPropagation(); zoomBy(1.25); }
    else if (['image', 'pdf'].includes(view.kind) && (k === '-' || k === '_')) { e.preventDefault(); e.stopPropagation(); zoomBy(0.8); }
    else if (['image', 'pdf'].includes(view.kind) && k === '0') { e.preventDefault(); e.stopPropagation(); setZoom('fit'); }
    else if (['image', 'pdf'].includes(view.kind) && k === '1') { e.preventDefault(); e.stopPropagation(); setZoom(1); }
    else if (k.toLowerCase() === 'e' && view.kind === 'pdf') { e.preventDefault(); e.stopPropagation(); editPdfText(); }
    else if (k.toLowerCase() === 'e' && view.kind === 'office') { e.preventDefault(); e.stopPropagation(); startEditing({ focus: true }); }
    else if (k.toLowerCase() === 'f') { e.preventDefault(); e.stopPropagation(); toggleFullscreen(); }
    else if (k.toLowerCase() === 'i') { e.preventDefault(); e.stopPropagation(); toggleDetails(); }
  };
  document.addEventListener('keydown', keys, true);
  const onResize = () => { if (zoom === 'fit') applyZoom(); };
  window.addEventListener('resize', onResize);

  // The system Back button (and Android's back gesture) closes the viewer.
  let dropBack = pushBack(() => { dropBack = null; close({ fromBack: true }); });

  let closing = false;
  async function close({ silent = false, force = false, fromBack = false } = {}) {
    if (closing || !root.isConnected) return true;
    if (!force && !silent && view.dirty && !(await confirmDiscard())) {
      // Back already left the history entry; register again so the next Back still closes.
      if (fromBack) dropBack = pushBack(() => { dropBack = null; close({ fromBack: true }); });
      return false;
    }
    closing = true;
    loadToken++;
    closeAssistantWithViewer?.();
    dropPanelBack();
    mini?.close();
    miniSessions.clear();
    teardownView();
    document.removeEventListener('keydown', keys, true);
    window.removeEventListener('resize', onResize);
    if (document.fullscreenElement === root) document.exitFullscreen?.().catch(() => {});
    root.classList.add('is-leaving');
    const finish = () => {
      root.remove();
      if (current === handle) current = null;
      if (!current) {
        document.documentElement.classList.remove('fv-open');
        if (returnFocus?.isConnected) returnFocus.focus?.({ preventScroll: true });
      }
    };
    if (matchMedia?.('(prefers-reduced-motion: reduce)').matches) finish(); else setTimeout(finish, 140);
    if (dropBack) { const d = dropBack; dropBack = null; d(); }
    onClose?.(view.ref);
    return true;
  }

  const handle = { close, root, get file() { return view.ref; }, show: (i) => show(i), openTool, startEditing, save, ask: () => askHere() };
  current = handle;
  stage.focus({ preventScroll: true });
  await show(at, { force: true });
  if (closing || current !== handle || revision !== openRevision) return null;
  if (startTool) {
    if (!toolsFor_(view.kind).some((t) => t.id === mediaToolId(startTool, view.kind))) openWith = await toolsFor().catch(() => openWith);
    batchRefs = Array.isArray(batch) && batch.length > 1 ? batch : null;
    if (isWorkspaceTool(startTool)) openElsewhere(startTool);
    else await openTool(startTool);
  }
  return handle;
}

function kindLabel(name, kind) {
  const ext = extOf(name).toUpperCase();
  return ({
    image: `${ext} image`, pdf: 'PDF document', markdown: 'Markdown', csv: ext === 'TSV' ? 'TSV table' : 'CSV table', json: 'JSON', html: 'Web page',
    audio: `${ext} audio`, video: `${ext} video`, text: ext ? `${ext} file` : 'Text',
    office: ['XLSX', 'XLS', 'ODS'].includes(ext) ? 'Spreadsheet' : ['PPTX', 'PPT', 'ODP'].includes(ext) ? 'Presentation' : 'Document',
  })[kind] || (ext ? `${ext} file` : 'File');
}
