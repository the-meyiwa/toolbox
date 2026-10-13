// Browsing and executing are separate: these actions belong beside their input.
export const CONTEXTUAL_CONVERTERS = new Set([
  'case-converter', 'timestamp-converter', 'number-base-converter', 'unit-converter',
  'color-converter', 'salary-converter', 'data-converter', 'image-converter',
  'audio-converter', 'image-to-pdf', 'pdf-to-image', 'pdf-tables', 'video-to-gif',
  'number-to-words', 'flowchart',
]);
export const listedTool = tool => !!tool && !tool.hidden && !CONTEXTUAL_CONVERTERS.has(tool.id);
