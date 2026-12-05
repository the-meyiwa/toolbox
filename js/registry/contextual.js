// Browsing and executing are separate: these actions belong beside their input.
export const CONTEXTUAL_CONVERTERS = new Set([
  'unit-converter', 'image-converter', 'audio-converter', 'image-to-pdf',
  'pdf-to-image', 'pdf-tables', 'video-to-gif', 'flowchart',
]);
export const listedTool = tool => !!tool && !tool.hidden && !CONTEXTUAL_CONVERTERS.has(tool.id);
