// Shared file capabilities stay lightweight; opening a viewer loads its UI separately.
const extOf = (name = '') => { const i = name.lastIndexOf('.'); return i > 0 ? name.slice(i + 1).toLowerCase() : ''; };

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

