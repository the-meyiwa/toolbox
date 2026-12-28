export type CustomIconFamily = 'system' | 'application';

export type SystemIconId =
  | 'files'
  | 'settings'
  | 'launcher'
  | 'store'
  | 'notifications'
  | 'workspaces';

export type ApplicationIconId =
  // Phase 2/4 Reference Application Icons (6)
  | 'terminal'
  | 'browser'
  | 'assistant'
  | 'learn'
  | 'developer-studio'
  | 'loom'
  // Phase 5 Batch 1 — Core Documents & Knowledge (5)
  | 'text-editor'
  | 'scribe'
  | 'notes'
  | 'books-library'
  | 'markdown-preview'
  // Phase 5 Batch 1 — Files, Archives & Transfer (4)
  | 'file-compressor'
  | 'file-decompressor'
  | 'file-drop'
  | 'lossless-archiver'
  // Phase 5 Batch 1 — PDF Precision Instruments (16)
  | 'pdf-editor'
  | 'pdf-merge'
  | 'pdf-split'
  | 'image-to-pdf'
  | 'pdf-to-image'
  | 'pdf-ocr'
  | 'pdf-compare'
  | 'pdf-nup'
  | 'pdf-page-tools'
  | 'pdf-colour'
  | 'pdf-crop'
  | 'pdf-attachments'
  | 'pdf-tables'
  | 'pdf-protect'
  | 'pdf-repair'
  | 'pdf-workflow'
  // Phase 5 Batch 1 — Text & Typography Instruments (12)
  | 'word-studio'
  | 'case-converter'
  | 'find-replace'
  | 'slug-generator'
  | 'lorem-ipsum'
  | 'text-diff'
  | 'text-cleaner'
  | 'list-tools'
  | 'text-transformer'
  | 'text-extractor'
  | 'hidden-characters'
  | 'morse-code';

export type CustomIconId = SystemIconId | ApplicationIconId;

export interface CustomIconDescriptor {
  readonly id: CustomIconId;
  readonly family: CustomIconFamily;
  readonly label: string;
  readonly src: string;
  readonly appIds: readonly string[];
}

/**
 * Authoritative registry for Toolbox System Icons (graphite, brushed silver,
 * smoked glass, and restrained Toolbox slate-blue).
 */
export const SYSTEM_ICON_REGISTRY: Readonly<Record<SystemIconId, CustomIconDescriptor>> =
  Object.freeze({
    files: Object.freeze({
      id: 'files',
      family: 'system',
      label: 'Files',
      src: '/app-icons/system/files.svg',
      appIds: ['com.toolbox.files'],
    }),
    settings: Object.freeze({
      id: 'settings',
      family: 'system',
      label: 'Settings',
      src: '/app-icons/system/settings.svg',
      appIds: ['com.toolbox.settings'],
    }),
    launcher: Object.freeze({
      id: 'launcher',
      family: 'system',
      label: 'App Launcher',
      src: '/app-icons/system/launcher.svg',
      appIds: [],
    }),
    store: Object.freeze({
      id: 'store',
      family: 'system',
      label: 'Store',
      src: '/app-icons/system/store.svg',
      appIds: ['com.toolbox.apps'],
    }),
    notifications: Object.freeze({
      id: 'notifications',
      family: 'system',
      label: 'Notifications',
      src: '/app-icons/system/notifications.svg',
      appIds: [],
    }),
    workspaces: Object.freeze({
      id: 'workspaces',
      family: 'system',
      label: 'Workspaces',
      src: '/app-icons/system/workspaces.svg',
      appIds: [],
    }),
  });

/**
 * Authoritative registry for Toolbox Application Icons (individual richer palettes
 * and materials sharing the master 128×128 squircle geometry and lighting).
 */
export const APPLICATION_ICON_REGISTRY: Readonly<Record<ApplicationIconId, CustomIconDescriptor>> =
  Object.freeze({
    terminal: Object.freeze({
      id: 'terminal',
      family: 'application',
      label: 'Terminal',
      src: '/app-icons/apps/terminal.svg',
      appIds: ['com.toolbox.terminal'],
    }),
    browser: Object.freeze({
      id: 'browser',
      family: 'application',
      label: 'Browser',
      src: '/app-icons/apps/browser.svg',
      appIds: ['dev.madselkie.browser'],
    }),
    assistant: Object.freeze({
      id: 'assistant',
      family: 'application',
      label: 'Assistant',
      src: '/app-icons/apps/assistant.svg',
      appIds: ['com.toolbox.assistant'],
    }),
    learn: Object.freeze({
      id: 'learn',
      family: 'application',
      label: 'Learn',
      src: '/app-icons/apps/learn.svg',
      appIds: ['dev.madselkie.study'],
    }),
    'developer-studio': Object.freeze({
      id: 'developer-studio',
      family: 'application',
      label: 'Developer Studio',
      src: '/app-icons/apps/developer-studio.svg',
      appIds: ['com.toolbox.studio'],
    }),
    loom: Object.freeze({
      id: 'loom',
      family: 'application',
      label: 'Loom',
      src: '/app-icons/apps/loom.svg',
      appIds: [],
    }),
    // Phase 5 Batch 1 — Core Documents & Knowledge (5)
    'text-editor': Object.freeze({
      id: 'text-editor',
      family: 'application',
      label: 'Text Editor',
      src: '/app-icons/apps/text-editor.svg',
      appIds: ['com.toolbox.text'],
    }),
    scribe: Object.freeze({
      id: 'scribe',
      family: 'application',
      label: 'Scribe',
      src: '/app-icons/apps/scribe.svg',
      appIds: ['dev.madselkie.scribe'],
    }),
    notes: Object.freeze({
      id: 'notes',
      family: 'application',
      label: 'Notes',
      src: '/app-icons/apps/notes.svg',
      appIds: ['dev.madselkie.notes'],
    }),
    'books-library': Object.freeze({
      id: 'books-library',
      family: 'application',
      label: 'Books Library',
      src: '/app-icons/apps/books-library.svg',
      appIds: ['dev.madselkie.books-library'],
    }),
    'markdown-preview': Object.freeze({
      id: 'markdown-preview',
      family: 'application',
      label: 'Markdown Preview',
      src: '/app-icons/apps/markdown-preview.svg',
      appIds: ['dev.madselkie.markdown-preview'],
    }),
    // Phase 5 Batch 1 — Files, Archives & Transfer (4)
    'file-compressor': Object.freeze({
      id: 'file-compressor',
      family: 'application',
      label: 'File Compressor',
      src: '/app-icons/apps/file-compressor.svg',
      appIds: ['dev.madselkie.file-compressor'],
    }),
    'file-decompressor': Object.freeze({
      id: 'file-decompressor',
      family: 'application',
      label: 'File Decompressor',
      src: '/app-icons/apps/file-decompressor.svg',
      appIds: ['dev.madselkie.file-decompressor'],
    }),
    'file-drop': Object.freeze({
      id: 'file-drop',
      family: 'application',
      label: 'Local File Drop',
      src: '/app-icons/apps/file-drop.svg',
      appIds: ['dev.madselkie.file-drop'],
    }),
    'lossless-archiver': Object.freeze({
      id: 'lossless-archiver',
      family: 'application',
      label: 'Lossless Archiver',
      src: '/app-icons/apps/lossless-archiver.svg',
      appIds: ['dev.madselkie.lossless-archiver'],
    }),
    // Phase 5 Batch 1 — PDF Precision Instruments (16)
    'pdf-editor': Object.freeze({
      id: 'pdf-editor',
      family: 'application',
      label: 'PDF Editor',
      src: '/app-icons/apps/pdf-editor.svg',
      appIds: ['dev.madselkie.pdf-editor'],
    }),
    'pdf-merge': Object.freeze({
      id: 'pdf-merge',
      family: 'application',
      label: 'PDF Merge',
      src: '/app-icons/apps/pdf-merge.svg',
      appIds: ['dev.madselkie.pdf-merge'],
    }),
    'pdf-split': Object.freeze({
      id: 'pdf-split',
      family: 'application',
      label: 'PDF Split',
      src: '/app-icons/apps/pdf-split.svg',
      appIds: ['dev.madselkie.pdf-split'],
    }),
    'image-to-pdf': Object.freeze({
      id: 'image-to-pdf',
      family: 'application',
      label: 'Image to PDF',
      src: '/app-icons/apps/image-to-pdf.svg',
      appIds: ['dev.madselkie.image-to-pdf'],
    }),
    'pdf-to-image': Object.freeze({
      id: 'pdf-to-image',
      family: 'application',
      label: 'PDF to Image',
      src: '/app-icons/apps/pdf-to-image.svg',
      appIds: ['dev.madselkie.pdf-to-image'],
    }),
    'pdf-ocr': Object.freeze({
      id: 'pdf-ocr',
      family: 'application',
      label: 'OCR PDF',
      src: '/app-icons/apps/pdf-ocr.svg',
      appIds: ['dev.madselkie.pdf-ocr'],
    }),
    'pdf-compare': Object.freeze({
      id: 'pdf-compare',
      family: 'application',
      label: 'Compare PDFs',
      src: '/app-icons/apps/pdf-compare.svg',
      appIds: ['dev.madselkie.pdf-compare'],
    }),
    'pdf-nup': Object.freeze({
      id: 'pdf-nup',
      family: 'application',
      label: 'N-up & Booklet',
      src: '/app-icons/apps/pdf-nup.svg',
      appIds: ['dev.madselkie.pdf-nup'],
    }),
    'pdf-page-tools': Object.freeze({
      id: 'pdf-page-tools',
      family: 'application',
      label: 'PDF Page Tools',
      src: '/app-icons/apps/pdf-page-tools.svg',
      appIds: ['dev.madselkie.pdf-page-tools'],
    }),
    'pdf-colour': Object.freeze({
      id: 'pdf-colour',
      family: 'application',
      label: 'PDF Colour Filters',
      src: '/app-icons/apps/pdf-colour.svg',
      appIds: ['dev.madselkie.pdf-colour'],
    }),
    'pdf-crop': Object.freeze({
      id: 'pdf-crop',
      family: 'application',
      label: 'Crop PDF',
      src: '/app-icons/apps/pdf-crop.svg',
      appIds: ['dev.madselkie.pdf-crop'],
    }),
    'pdf-attachments': Object.freeze({
      id: 'pdf-attachments',
      family: 'application',
      label: 'PDF Attachments',
      src: '/app-icons/apps/pdf-attachments.svg',
      appIds: ['dev.madselkie.pdf-attachments'],
    }),
    'pdf-tables': Object.freeze({
      id: 'pdf-tables',
      family: 'application',
      label: 'PDF Tables to Excel',
      src: '/app-icons/apps/pdf-tables.svg',
      appIds: ['dev.madselkie.pdf-tables'],
    }),
    'pdf-protect': Object.freeze({
      id: 'pdf-protect',
      family: 'application',
      label: 'PDF Password & Permissions',
      src: '/app-icons/apps/pdf-protect.svg',
      appIds: ['dev.madselkie.pdf-protect'],
    }),
    'pdf-repair': Object.freeze({
      id: 'pdf-repair',
      family: 'application',
      label: 'Repair & Optimise PDF',
      src: '/app-icons/apps/pdf-repair.svg',
      appIds: ['dev.madselkie.pdf-repair'],
    }),
    'pdf-workflow': Object.freeze({
      id: 'pdf-workflow',
      family: 'application',
      label: 'PDF Workflow',
      src: '/app-icons/apps/pdf-workflow.svg',
      appIds: ['dev.madselkie.pdf-workflow'],
    }),
    // Phase 5 Batch 1 — Text & Typography Instruments (12)
    'word-studio': Object.freeze({
      id: 'word-studio',
      family: 'application',
      label: 'Word & Text Studio',
      src: '/app-icons/apps/word-studio.svg',
      appIds: ['dev.madselkie.word-studio'],
    }),
    'case-converter': Object.freeze({
      id: 'case-converter',
      family: 'application',
      label: 'Case Converter',
      src: '/app-icons/apps/case-converter.svg',
      appIds: ['dev.madselkie.case-converter'],
    }),
    'find-replace': Object.freeze({
      id: 'find-replace',
      family: 'application',
      label: 'Find & Replace',
      src: '/app-icons/apps/find-replace.svg',
      appIds: ['dev.madselkie.find-replace'],
    }),
    'slug-generator': Object.freeze({
      id: 'slug-generator',
      family: 'application',
      label: 'Slug Generator',
      src: '/app-icons/apps/slug-generator.svg',
      appIds: ['dev.madselkie.slug-generator'],
    }),
    'lorem-ipsum': Object.freeze({
      id: 'lorem-ipsum',
      family: 'application',
      label: 'Lorem Ipsum',
      src: '/app-icons/apps/lorem-ipsum.svg',
      appIds: ['dev.madselkie.lorem-ipsum'],
    }),
    'text-diff': Object.freeze({
      id: 'text-diff',
      family: 'application',
      label: 'Text Diff',
      src: '/app-icons/apps/text-diff.svg',
      appIds: ['dev.madselkie.text-diff'],
    }),
    'text-cleaner': Object.freeze({
      id: 'text-cleaner',
      family: 'application',
      label: 'Clean Text',
      src: '/app-icons/apps/text-cleaner.svg',
      appIds: ['dev.madselkie.text-cleaner'],
    }),
    'list-tools': Object.freeze({
      id: 'list-tools',
      family: 'application',
      label: 'List Tools',
      src: '/app-icons/apps/list-tools.svg',
      appIds: ['dev.madselkie.list-tools'],
    }),
    'text-transformer': Object.freeze({
      id: 'text-transformer',
      family: 'application',
      label: 'Text Transformer',
      src: '/app-icons/apps/text-transformer.svg',
      appIds: ['dev.madselkie.text-transformer'],
    }),
    'text-extractor': Object.freeze({
      id: 'text-extractor',
      family: 'application',
      label: 'Text Extractor',
      src: '/app-icons/apps/text-extractor.svg',
      appIds: ['dev.madselkie.text-extractor'],
    }),
    'hidden-characters': Object.freeze({
      id: 'hidden-characters',
      family: 'application',
      label: 'Hidden Characters & Unicode',
      src: '/app-icons/apps/hidden-characters.svg',
      appIds: ['dev.madselkie.hidden-characters'],
    }),
    'morse-code': Object.freeze({
      id: 'morse-code',
      family: 'application',
      label: 'Morse Code',
      src: '/app-icons/apps/morse-code.svg',
      appIds: ['dev.madselkie.morse-code'],
    }),
  });

const BY_CUSTOM_ID = new Map<CustomIconId, CustomIconDescriptor>([
  ...(Object.values(SYSTEM_ICON_REGISTRY).map((d) => [d.id, d] as const)),
  ...(Object.values(APPLICATION_ICON_REGISTRY).map((d) => [d.id, d] as const)),
]);

const BY_APP_ID = new Map<string, CustomIconDescriptor>();
for (const entry of [
  ...Object.values(SYSTEM_ICON_REGISTRY),
  ...Object.values(APPLICATION_ICON_REGISTRY),
]) {
  for (const appId of entry.appIds) {
    BY_APP_ID.set(appId, entry);
  }
}

/**
 * Resolves a custom skeuomorphic icon strictly by explicit `customId` or authoritative `appId`.
 * Returns `undefined` for unmigrated built-in Store tools and all third-party applications
 * so their existing manifest icon (`builtin` or `svg`) renders unmodified.
 */
export function resolveCustomIcon(opts: {
  appId?: string;
  customId?: CustomIconId;
}): CustomIconDescriptor | undefined {
  if (opts.customId) {
    return BY_CUSTOM_ID.get(opts.customId);
  }
  if (opts.appId) {
    return BY_APP_ID.get(opts.appId);
  }
  return undefined;
}
