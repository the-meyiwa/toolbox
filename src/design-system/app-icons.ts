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
  | 'morse-code'
  // Phase 5 Batch 2 — Accounting & Bookkeeping (4)
  | 'ledger'
  | 'depreciation-calculator'
  | 'vat-calculator'
  | 'margin-markup'
  // Phase 5 Batch 2 — Banking, Loans & Payments (4)
  | 'currency-exchange'
  | 'amortization-schedule'
  | 'salary-converter'
  | 'payroll-cost'
  // Phase 5 Batch 2 — Invoicing, Billing & Quotations (4)
  | 'invoice-generator'
  | 'timesheet'
  | 'concrete-estimator'
  | 'business-days'
  // Phase 5 Batch 2 — Investment, Valuation & Markets (5)
  | 'compound-interest'
  | 'npv-irr'
  | 'break-even'
  | 'cap-table'
  | 'runway-calculator'
  // Phase 5 Batch 2 — Business Operations & Management (5)
  | 'podium'
  | 'meeting-cost'
  | 'pto-accrual'
  | 'email-signature'
  | 'unit-economics'
  // Phase 5 Batch 2 — Financial Analytics & Reporting (3)
  | 'financial-analyzer'
  | 'subscription-analyzer'
  | 'data-bot'
  // Phase 5 Batch 3 — Code, Compilers & Interactive Labs (6)
  | 'code-editor'
  | 'code-tutor'
  | 'algorithm-lab'
  | 'uml-diagram'
  | 'logic-lab'
  | 'flowchart'
  // Phase 5 Batch 3 — System Infrastructure, Monitoring & Admin (4)
  | 'environments'
  | 'system-monitor'
  | 'toolbox-admin'
  | 'cron-parser'
  // Phase 5 Batch 3 — Codecs, Parsers & Developer Utilities (9)
  | 'regex-tester'
  | 'timestamp-converter'
  | 'number-base-converter'
  | 'base64-codec'
  | 'url-codec'
  | 'html-entity-codec'
  | 'string-escaper'
  | 'gzip-codec'
  | 'uuid-generator'
  // Phase 5 Batch 3 — Data Formats, Queries & Databases (6)
  | 'json-tools'
  | 'jsonpath-tester'
  | 'xml-tools'
  | 'csv-tools'
  | 'data-converter'
  | 'sql-formatter'
  // Phase 5 Batch 3 — Networking, DNS & Web Infrastructure (10)
  | 'net-subnet'
  | 'ip-lookup'
  | 'net-dns-lookup'
  | 'net-whois'
  | 'net-domain-availability'
  | 'net-ssl-viewer'
  | 'net-url-analyzer'
  | 'net-sitemap'
  | 'net-mac-lookup'
  | 'speed-test'
  // Phase 5 Batch 3 — Security, Cryptography & Verification (6)
  | 'password-generator'
  | 'file-hash'
  | 'hash-encoder'
  | 'bcrypt-tool'
  | 'jwt-decoder'
  | 'cert-decoder'
  // Phase 5 Batch 4 — Playback, Studio Production & Instruments (5)
  | 'music'
  | 'composition-studio'
  | 'instruments'
  | 'beat-maker'
  | 'sound-effects'
  // Phase 5 Batch 4 — Precision Timing, Pitch & Tuning Instruments (3)
  | 'metronome'
  | 'tuner'
  | 'tempo-delay'
  // Phase 5 Batch 4 — Music Theory, Chords & Ear Training (3)
  | 'music-theory-library'
  | 'chord-finder'
  | 'ear-training'
  // Phase 5 Batch 4 — Audio Engineering, Editing & Acoustic Utilities (6)
  | 'audio-analysis'
  | 'audio-editor'
  | 'audio-converter'
  | 'audio-merger'
  | 'audio-tag-editor'
  | 'speaker-cleaner'
  // Phase 5 Batch 5 — Colour, Optics & Visual Design (6)
  | 'color-workbench'
  | 'color-palette-generator'
  | 'contrast-checker'
  | 'color-blindness-simulator'
  | 'aspect-ratio'
  | 'qr-generator'
  // Phase 5 Batch 5 — Photography & Image Processing (6)
  | 'image-compressor'
  | 'image-converter'
  | 'image-resizer'
  | 'image-cropper'
  | 'image-metadata'
  | 'watermark-remover'
  // Phase 5 Batch 5 — Cinema, Video Editing & Conversion (8)
  | 'video-editor'
  | 'video-player'
  | 'video-compressor'
  | 'video-trimmer'
  | 'video-merger'
  | 'video-speed'
  | 'video-to-gif'
  | 'add-audio-to-video'
  // Phase 5 Batch 5 — 3D & Spatial Design (3)
  | '3d-lab'
  | 'architecture-editor'
  | 'container-builder'
  // Phase 5 Batch 6 — Communication, Personal Productivity & Platform (7)
  | 'mail'
  | 'messaging'
  | 'calendar'
  | 'focus-timer'
  | 'automations'
  | 'mind'
  | 'about'
  // Phase 5 Batch 6 — Everyday World, Maps & Interactive Guides (4)
  | 'weather-forecast'
  | 'interactive-map'
  | 'device-comparisons'
  | 'automobile-guide'
  // Phase 5 Batch 6 — Dedicated Law & Legal Practice Family (5)
  | 'case-digest'
  | 'case-comparator'
  | 'legal-document-analyzer'
  | 'legal-research'
  | 'legal-pdf'
  // Phase 5 Batch 6 — Reference, Knowledge & Sacred Texts (4)
  | 'wiki'
  | 'dictionary'
  | 'bible'
  | 'quran'
  // Phase 5 Batch 6 — Science, Chemistry & Medicine (7)
  | 'periodic-table'
  | 'chemical-equation-balancer'
  | 'stoichiometry-calculator'
  | 'compound-database'
  | 'cosmetics-database'
  | 'diseases-database'
  | 'anatomy-explorer'
  // Phase 5 Batch 6 — Mathematics, Calculators & Engineering (12)
  | 'calculator'
  | 'calculator-pro'
  | 'math-utility'
  | 'percentage-calculator'
  | 'unit-converter'
  | 'random-number'
  | 'ohms-law'
  | 'resistor-code'
  | 'voltage-drop'
  | 'beam-calculator'
  | 'number-to-words'
  | 'date-calculator';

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
    // Phase 5 Batch 2 — Accounting & Bookkeeping (4)
    ledger: Object.freeze({
      id: 'ledger',
      family: 'application',
      label: 'Ledger',
      src: '/app-icons/apps/ledger.svg',
      appIds: ['dev.madselkie.ledger'],
    }),
    'depreciation-calculator': Object.freeze({
      id: 'depreciation-calculator',
      family: 'application',
      label: 'Depreciation Schedule',
      src: '/app-icons/apps/depreciation-calculator.svg',
      appIds: ['dev.madselkie.depreciation-calculator'],
    }),
    'vat-calculator': Object.freeze({
      id: 'vat-calculator',
      family: 'application',
      label: 'VAT & Sales Tax',
      src: '/app-icons/apps/vat-calculator.svg',
      appIds: ['dev.madselkie.vat-calculator'],
    }),
    'margin-markup': Object.freeze({
      id: 'margin-markup',
      family: 'application',
      label: 'Margin & Markup',
      src: '/app-icons/apps/margin-markup.svg',
      appIds: ['dev.madselkie.margin-markup'],
    }),
    // Phase 5 Batch 2 — Banking, Loans & Payments (4)
    'currency-exchange': Object.freeze({
      id: 'currency-exchange',
      family: 'application',
      label: 'Currency Exchange',
      src: '/app-icons/apps/currency-exchange.svg',
      appIds: ['dev.madselkie.currency-exchange'],
    }),
    'amortization-schedule': Object.freeze({
      id: 'amortization-schedule',
      family: 'application',
      label: 'Amortization Schedule',
      src: '/app-icons/apps/amortization-schedule.svg',
      appIds: ['dev.madselkie.amortization-schedule'],
    }),
    'salary-converter': Object.freeze({
      id: 'salary-converter',
      family: 'application',
      label: 'Salary Converter',
      src: '/app-icons/apps/salary-converter.svg',
      appIds: ['dev.madselkie.salary-converter'],
    }),
    'payroll-cost': Object.freeze({
      id: 'payroll-cost',
      family: 'application',
      label: 'Employee Cost Calculator',
      src: '/app-icons/apps/payroll-cost.svg',
      appIds: ['dev.madselkie.payroll-cost'],
    }),
    // Phase 5 Batch 2 — Invoicing, Billing & Quotations (4)
    'invoice-generator': Object.freeze({
      id: 'invoice-generator',
      family: 'application',
      label: 'Invoice Generator',
      src: '/app-icons/apps/invoice-generator.svg',
      appIds: ['dev.madselkie.invoice-generator'],
    }),
    timesheet: Object.freeze({
      id: 'timesheet',
      family: 'application',
      label: 'Timesheet & Billables',
      src: '/app-icons/apps/timesheet.svg',
      appIds: ['dev.madselkie.timesheet'],
    }),
    'concrete-estimator': Object.freeze({
      id: 'concrete-estimator',
      family: 'application',
      label: 'Construction Estimator',
      src: '/app-icons/apps/concrete-estimator.svg',
      appIds: ['dev.madselkie.concrete-estimator'],
    }),
    'business-days': Object.freeze({
      id: 'business-days',
      family: 'application',
      label: 'Business Days Calculator',
      src: '/app-icons/apps/business-days.svg',
      appIds: ['dev.madselkie.business-days'],
    }),
    // Phase 5 Batch 2 — Investment, Valuation & Markets (5)
    'compound-interest': Object.freeze({
      id: 'compound-interest',
      family: 'application',
      label: 'Compound Interest',
      src: '/app-icons/apps/compound-interest.svg',
      appIds: ['dev.madselkie.compound-interest'],
    }),
    'npv-irr': Object.freeze({
      id: 'npv-irr',
      family: 'application',
      label: 'NPV, IRR & Payback',
      src: '/app-icons/apps/npv-irr.svg',
      appIds: ['dev.madselkie.npv-irr'],
    }),
    'break-even': Object.freeze({
      id: 'break-even',
      family: 'application',
      label: 'Break-Even Analysis',
      src: '/app-icons/apps/break-even.svg',
      appIds: ['dev.madselkie.break-even'],
    }),
    'cap-table': Object.freeze({
      id: 'cap-table',
      family: 'application',
      label: 'Cap Table & Dilution',
      src: '/app-icons/apps/cap-table.svg',
      appIds: ['dev.madselkie.cap-table'],
    }),
    'runway-calculator': Object.freeze({
      id: 'runway-calculator',
      family: 'application',
      label: 'Runway & Burn Rate',
      src: '/app-icons/apps/runway-calculator.svg',
      appIds: ['dev.madselkie.runway-calculator'],
    }),
    // Phase 5 Batch 2 — Business Operations & Management (5)
    podium: Object.freeze({
      id: 'podium',
      family: 'application',
      label: 'Podium',
      src: '/app-icons/apps/podium.svg',
      appIds: ['dev.madselkie.podium'],
    }),
    'meeting-cost': Object.freeze({
      id: 'meeting-cost',
      family: 'application',
      label: 'Meeting Cost Calculator',
      src: '/app-icons/apps/meeting-cost.svg',
      appIds: ['dev.madselkie.meeting-cost'],
    }),
    'pto-accrual': Object.freeze({
      id: 'pto-accrual',
      family: 'application',
      label: 'PTO & Leave Tracker',
      src: '/app-icons/apps/pto-accrual.svg',
      appIds: ['dev.madselkie.pto-accrual'],
    }),
    'email-signature': Object.freeze({
      id: 'email-signature',
      family: 'application',
      label: 'Email Signature Builder',
      src: '/app-icons/apps/email-signature.svg',
      appIds: ['dev.madselkie.email-signature'],
    }),
    'unit-economics': Object.freeze({
      id: 'unit-economics',
      family: 'application',
      label: 'Unit Economics',
      src: '/app-icons/apps/unit-economics.svg',
      appIds: ['dev.madselkie.unit-economics'],
    }),
    // Phase 5 Batch 2 — Financial Analytics & Reporting (3)
    'financial-analyzer': Object.freeze({
      id: 'financial-analyzer',
      family: 'application',
      label: 'Financial Analyzer',
      src: '/app-icons/apps/financial-analyzer.svg',
      appIds: ['dev.madselkie.financial-analyzer'],
    }),
    'subscription-analyzer': Object.freeze({
      id: 'subscription-analyzer',
      family: 'application',
      label: 'Cost Analyzer',
      src: '/app-icons/apps/subscription-analyzer.svg',
      appIds: ['dev.madselkie.subscription-analyzer'],
    }),
    'data-bot': Object.freeze({
      id: 'data-bot',
      family: 'application',
      label: 'Data Bot',
      src: '/app-icons/apps/data-bot.svg',
      appIds: ['dev.madselkie.data-bot'],
    }),
    // Phase 5 Batch 3 — Code, Compilers & Interactive Labs (6)
    'code-editor': Object.freeze({
      id: 'code-editor',
      family: 'application',
      label: 'Code Editor',
      src: '/app-icons/apps/code-editor.svg',
      appIds: ['com.toolbox.code'],
    }),
    'code-tutor': Object.freeze({
      id: 'code-tutor',
      family: 'application',
      label: 'Code Tutor',
      src: '/app-icons/apps/code-tutor.svg',
      appIds: ['dev.madselkie.code-tutor'],
    }),
    'algorithm-lab': Object.freeze({
      id: 'algorithm-lab',
      family: 'application',
      label: 'Algorithm Lab',
      src: '/app-icons/apps/algorithm-lab.svg',
      appIds: ['dev.madselkie.algorithm-lab'],
    }),
    'uml-diagram': Object.freeze({
      id: 'uml-diagram',
      family: 'application',
      label: 'UML Diagram',
      src: '/app-icons/apps/uml-diagram.svg',
      appIds: ['dev.madselkie.uml-diagram'],
    }),
    'logic-lab': Object.freeze({
      id: 'logic-lab',
      family: 'application',
      label: 'Logic Lab',
      src: '/app-icons/apps/logic-lab.svg',
      appIds: ['dev.madselkie.logic-lab'],
    }),
    flowchart: Object.freeze({
      id: 'flowchart',
      family: 'application',
      label: 'Flowchart to Code',
      src: '/app-icons/apps/flowchart.svg',
      appIds: ['dev.madselkie.flowchart'],
    }),
    // Phase 5 Batch 3 — System Infrastructure, Monitoring & Admin (4)
    environments: Object.freeze({
      id: 'environments',
      family: 'application',
      label: 'Development Environments',
      src: '/app-icons/apps/environments.svg',
      appIds: ['com.toolbox.environments'],
    }),
    'system-monitor': Object.freeze({
      id: 'system-monitor',
      family: 'application',
      label: 'System Monitor',
      src: '/app-icons/apps/system-monitor.svg',
      appIds: ['com.toolbox.monitor'],
    }),
    'toolbox-admin': Object.freeze({
      id: 'toolbox-admin',
      family: 'application',
      label: 'Toolbox Admin',
      src: '/app-icons/apps/toolbox-admin.svg',
      appIds: ['dev.madselkie.toolbox-admin'],
    }),
    'cron-parser': Object.freeze({
      id: 'cron-parser',
      family: 'application',
      label: 'Cron Parser',
      src: '/app-icons/apps/cron-parser.svg',
      appIds: ['dev.madselkie.cron-parser'],
    }),
    // Phase 5 Batch 3 — Codecs, Parsers & Developer Utilities (9)
    'regex-tester': Object.freeze({
      id: 'regex-tester',
      family: 'application',
      label: 'Regex Tester',
      src: '/app-icons/apps/regex-tester.svg',
      appIds: ['dev.madselkie.regex-tester'],
    }),
    'timestamp-converter': Object.freeze({
      id: 'timestamp-converter',
      family: 'application',
      label: 'Timestamp Converter',
      src: '/app-icons/apps/timestamp-converter.svg',
      appIds: ['dev.madselkie.timestamp-converter'],
    }),
    'number-base-converter': Object.freeze({
      id: 'number-base-converter',
      family: 'application',
      label: 'Number Base',
      src: '/app-icons/apps/number-base-converter.svg',
      appIds: ['dev.madselkie.number-base-converter'],
    }),
    'base64-codec': Object.freeze({
      id: 'base64-codec',
      family: 'application',
      label: 'Base64 Codec',
      src: '/app-icons/apps/base64-codec.svg',
      appIds: ['dev.madselkie.base64-codec'],
    }),
    'url-codec': Object.freeze({
      id: 'url-codec',
      family: 'application',
      label: 'URL Codec',
      src: '/app-icons/apps/url-codec.svg',
      appIds: ['dev.madselkie.url-codec'],
    }),
    'html-entity-codec': Object.freeze({
      id: 'html-entity-codec',
      family: 'application',
      label: 'HTML Entity Codec',
      src: '/app-icons/apps/html-entity-codec.svg',
      appIds: ['dev.madselkie.html-entity-codec'],
    }),
    'string-escaper': Object.freeze({
      id: 'string-escaper',
      family: 'application',
      label: 'String Escaper',
      src: '/app-icons/apps/string-escaper.svg',
      appIds: ['dev.madselkie.string-escaper'],
    }),
    'gzip-codec': Object.freeze({
      id: 'gzip-codec',
      family: 'application',
      label: 'Gzip & Deflate',
      src: '/app-icons/apps/gzip-codec.svg',
      appIds: ['dev.madselkie.gzip-codec'],
    }),
    'uuid-generator': Object.freeze({
      id: 'uuid-generator',
      family: 'application',
      label: 'UUID Generator',
      src: '/app-icons/apps/uuid-generator.svg',
      appIds: ['dev.madselkie.uuid-generator'],
    }),
    // Phase 5 Batch 3 — Data Formats, Queries & Databases (6)
    'json-tools': Object.freeze({
      id: 'json-tools',
      family: 'application',
      label: 'JSON Tools',
      src: '/app-icons/apps/json-tools.svg',
      appIds: ['dev.madselkie.json-tools'],
    }),
    'jsonpath-tester': Object.freeze({
      id: 'jsonpath-tester',
      family: 'application',
      label: 'JSONPath Tester',
      src: '/app-icons/apps/jsonpath-tester.svg',
      appIds: ['dev.madselkie.jsonpath-tester'],
    }),
    'xml-tools': Object.freeze({
      id: 'xml-tools',
      family: 'application',
      label: 'XML Tools',
      src: '/app-icons/apps/xml-tools.svg',
      appIds: ['dev.madselkie.xml-tools'],
    }),
    'csv-tools': Object.freeze({
      id: 'csv-tools',
      family: 'application',
      label: 'CSV Tools',
      src: '/app-icons/apps/csv-tools.svg',
      appIds: ['dev.madselkie.csv-tools'],
    }),
    'data-converter': Object.freeze({
      id: 'data-converter',
      family: 'application',
      label: 'Data Converter',
      src: '/app-icons/apps/data-converter.svg',
      appIds: ['dev.madselkie.data-converter'],
    }),
    'sql-formatter': Object.freeze({
      id: 'sql-formatter',
      family: 'application',
      label: 'SQL Formatter',
      src: '/app-icons/apps/sql-formatter.svg',
      appIds: ['dev.madselkie.sql-formatter'],
    }),
    // Phase 5 Batch 3 — Networking, DNS & Web Infrastructure (10)
    'net-subnet': Object.freeze({
      id: 'net-subnet',
      family: 'application',
      label: 'Subnet Calculator',
      src: '/app-icons/apps/net-subnet.svg',
      appIds: ['dev.madselkie.net-subnet'],
    }),
    'ip-lookup': Object.freeze({
      id: 'ip-lookup',
      family: 'application',
      label: 'IP Lookup',
      src: '/app-icons/apps/ip-lookup.svg',
      appIds: ['dev.madselkie.ip-lookup'],
    }),
    'net-dns-lookup': Object.freeze({
      id: 'net-dns-lookup',
      family: 'application',
      label: 'DNS Lookup',
      src: '/app-icons/apps/net-dns-lookup.svg',
      appIds: ['dev.madselkie.net-dns-lookup'],
    }),
    'net-whois': Object.freeze({
      id: 'net-whois',
      family: 'application',
      label: 'WHOIS Lookup',
      src: '/app-icons/apps/net-whois.svg',
      appIds: ['dev.madselkie.net-whois'],
    }),
    'net-domain-availability': Object.freeze({
      id: 'net-domain-availability',
      family: 'application',
      label: 'Domain Availability',
      src: '/app-icons/apps/net-domain-availability.svg',
      appIds: ['dev.madselkie.net-domain-availability'],
    }),
    'net-ssl-viewer': Object.freeze({
      id: 'net-ssl-viewer',
      family: 'application',
      label: 'SSL Certificate Viewer',
      src: '/app-icons/apps/net-ssl-viewer.svg',
      appIds: ['dev.madselkie.net-ssl-viewer'],
    }),
    'net-url-analyzer': Object.freeze({
      id: 'net-url-analyzer',
      family: 'application',
      label: 'URL Analyzer',
      src: '/app-icons/apps/net-url-analyzer.svg',
      appIds: ['dev.madselkie.net-url-analyzer'],
    }),
    'net-sitemap': Object.freeze({
      id: 'net-sitemap',
      family: 'application',
      label: 'Sitemap & Robots Viewer',
      src: '/app-icons/apps/net-sitemap.svg',
      appIds: ['dev.madselkie.net-sitemap'],
    }),
    'net-mac-lookup': Object.freeze({
      id: 'net-mac-lookup',
      family: 'application',
      label: 'MAC Address Lookup',
      src: '/app-icons/apps/net-mac-lookup.svg',
      appIds: ['dev.madselkie.net-mac-lookup'],
    }),
    'speed-test': Object.freeze({
      id: 'speed-test',
      family: 'application',
      label: 'Speed Test',
      src: '/app-icons/apps/speed-test.svg',
      appIds: ['dev.madselkie.speed-test'],
    }),
    // Phase 5 Batch 3 — Security, Cryptography & Verification (6)
    'password-generator': Object.freeze({
      id: 'password-generator',
      family: 'application',
      label: 'Password Generator',
      src: '/app-icons/apps/password-generator.svg',
      appIds: ['dev.madselkie.password-generator'],
    }),
    'file-hash': Object.freeze({
      id: 'file-hash',
      family: 'application',
      label: 'File Checksum',
      src: '/app-icons/apps/file-hash.svg',
      appIds: ['dev.madselkie.file-hash'],
    }),
    'hash-encoder': Object.freeze({
      id: 'hash-encoder',
      family: 'application',
      label: 'Hash, Checksum & Bcrypt',
      src: '/app-icons/apps/hash-encoder.svg',
      appIds: ['dev.madselkie.hash-encoder'],
    }),
    'bcrypt-tool': Object.freeze({
      id: 'bcrypt-tool',
      family: 'application',
      label: 'Bcrypt Hash & Verify',
      src: '/app-icons/apps/bcrypt-tool.svg',
      appIds: ['dev.madselkie.bcrypt-tool'],
    }),
    'jwt-decoder': Object.freeze({
      id: 'jwt-decoder',
      family: 'application',
      label: 'JWT Decoder',
      src: '/app-icons/apps/jwt-decoder.svg',
      appIds: ['dev.madselkie.jwt-decoder'],
    }),
    'cert-decoder': Object.freeze({
      id: 'cert-decoder',
      family: 'application',
      label: 'Certificate Decoder',
      src: '/app-icons/apps/cert-decoder.svg',
      appIds: ['dev.madselkie.cert-decoder'],
    }),
    // Phase 5 Batch 4 — Playback, Studio Production & Instruments (5)
    music: Object.freeze({
      id: 'music',
      family: 'application',
      label: 'Music',
      src: '/app-icons/apps/music.svg',
      appIds: ['dev.madselkie.music'],
    }),
    'composition-studio': Object.freeze({
      id: 'composition-studio',
      family: 'application',
      label: 'Composition Studio',
      src: '/app-icons/apps/composition-studio.svg',
      appIds: ['dev.madselkie.composition-studio'],
    }),
    instruments: Object.freeze({
      id: 'instruments',
      family: 'application',
      label: 'Piano & Instruments',
      src: '/app-icons/apps/instruments.svg',
      appIds: ['dev.madselkie.instruments'],
    }),
    'beat-maker': Object.freeze({
      id: 'beat-maker',
      family: 'application',
      label: 'Beat Maker',
      src: '/app-icons/apps/beat-maker.svg',
      appIds: ['dev.madselkie.beat-maker'],
    }),
    'sound-effects': Object.freeze({
      id: 'sound-effects',
      family: 'application',
      label: 'Sound Effects',
      src: '/app-icons/apps/sound-effects.svg',
      appIds: ['dev.madselkie.sound-effects'],
    }),
    // Phase 5 Batch 4 — Precision Timing, Pitch & Tuning Instruments (3)
    metronome: Object.freeze({
      id: 'metronome',
      family: 'application',
      label: 'Metronome',
      src: '/app-icons/apps/metronome.svg',
      appIds: ['dev.madselkie.metronome'],
    }),
    tuner: Object.freeze({
      id: 'tuner',
      family: 'application',
      label: 'Instrument Tuner',
      src: '/app-icons/apps/tuner.svg',
      appIds: ['dev.madselkie.tuner'],
    }),
    'tempo-delay': Object.freeze({
      id: 'tempo-delay',
      family: 'application',
      label: 'Tempo & Delay Times',
      src: '/app-icons/apps/tempo-delay.svg',
      appIds: ['dev.madselkie.tempo-delay'],
    }),
    // Phase 5 Batch 4 — Music Theory, Chords & Ear Training (3)
    'music-theory-library': Object.freeze({
      id: 'music-theory-library',
      family: 'application',
      label: 'Music Theory Library',
      src: '/app-icons/apps/music-theory-library.svg',
      appIds: ['dev.madselkie.music-theory-library'],
    }),
    'chord-finder': Object.freeze({
      id: 'chord-finder',
      family: 'application',
      label: 'Chord & Scale Finder',
      src: '/app-icons/apps/chord-finder.svg',
      appIds: ['dev.madselkie.chord-finder'],
    }),
    'ear-training': Object.freeze({
      id: 'ear-training',
      family: 'application',
      label: 'Ear Training',
      src: '/app-icons/apps/ear-training.svg',
      appIds: ['dev.madselkie.ear-training'],
    }),
    // Phase 5 Batch 4 — Audio Engineering, Editing & Acoustic Utilities (6)
    'audio-analysis': Object.freeze({
      id: 'audio-analysis',
      family: 'application',
      label: 'Audio Analysis',
      src: '/app-icons/apps/audio-analysis.svg',
      appIds: ['dev.madselkie.audio-analysis'],
    }),
    'audio-editor': Object.freeze({
      id: 'audio-editor',
      family: 'application',
      label: 'Audio Trimmer & Editor',
      src: '/app-icons/apps/audio-editor.svg',
      appIds: ['dev.madselkie.audio-editor'],
    }),
    'audio-converter': Object.freeze({
      id: 'audio-converter',
      family: 'application',
      label: 'Audio Converter',
      src: '/app-icons/apps/audio-converter.svg',
      appIds: ['dev.madselkie.audio-converter'],
    }),
    'audio-merger': Object.freeze({
      id: 'audio-merger',
      family: 'application',
      label: 'Audio Merger',
      src: '/app-icons/apps/audio-merger.svg',
      appIds: ['dev.madselkie.audio-merger'],
    }),
    'audio-tag-editor': Object.freeze({
      id: 'audio-tag-editor',
      family: 'application',
      label: 'Audio Tag & MP3 Editor',
      src: '/app-icons/apps/audio-tag-editor.svg',
      appIds: ['dev.madselkie.audio-tag-editor'],
    }),
    'speaker-cleaner': Object.freeze({
      id: 'speaker-cleaner',
      family: 'application',
      label: 'Speaker Cleaner',
      src: '/app-icons/apps/speaker-cleaner.svg',
      appIds: ['dev.madselkie.speaker-cleaner'],
    }),
    // Phase 5 Batch 5 — Colour, Optics & Visual Design (6)
    'color-workbench': Object.freeze({
      id: 'color-workbench',
      family: 'application',
      label: 'Color Workbench',
      src: '/app-icons/apps/color-workbench.svg',
      appIds: ['dev.madselkie.color-workbench'],
    }),
    'color-palette-generator': Object.freeze({
      id: 'color-palette-generator',
      family: 'application',
      label: 'Color Palette',
      src: '/app-icons/apps/color-palette-generator.svg',
      appIds: ['dev.madselkie.color-palette-generator'],
    }),
    'contrast-checker': Object.freeze({
      id: 'contrast-checker',
      family: 'application',
      label: 'Contrast Checker',
      src: '/app-icons/apps/contrast-checker.svg',
      appIds: ['dev.madselkie.contrast-checker'],
    }),
    'color-blindness-simulator': Object.freeze({
      id: 'color-blindness-simulator',
      family: 'application',
      label: 'Colour Blindness Simulator',
      src: '/app-icons/apps/color-blindness-simulator.svg',
      appIds: ['dev.madselkie.color-blindness-simulator'],
    }),
    'aspect-ratio': Object.freeze({
      id: 'aspect-ratio',
      family: 'application',
      label: 'Aspect Ratio',
      src: '/app-icons/apps/aspect-ratio.svg',
      appIds: ['dev.madselkie.aspect-ratio'],
    }),
    'qr-generator': Object.freeze({
      id: 'qr-generator',
      family: 'application',
      label: 'QR Generator',
      src: '/app-icons/apps/qr-generator.svg',
      appIds: ['dev.madselkie.qr-generator'],
    }),
    // Phase 5 Batch 5 — Photography & Image Processing (6)
    'image-compressor': Object.freeze({
      id: 'image-compressor',
      family: 'application',
      label: 'Image Compressor',
      src: '/app-icons/apps/image-compressor.svg',
      appIds: ['dev.madselkie.image-compressor'],
    }),
    'image-converter': Object.freeze({
      id: 'image-converter',
      family: 'application',
      label: 'Image Converter',
      src: '/app-icons/apps/image-converter.svg',
      appIds: ['dev.madselkie.image-converter'],
    }),
    'image-resizer': Object.freeze({
      id: 'image-resizer',
      family: 'application',
      label: 'Image Resizer',
      src: '/app-icons/apps/image-resizer.svg',
      appIds: ['dev.madselkie.image-resizer'],
    }),
    'image-cropper': Object.freeze({
      id: 'image-cropper',
      family: 'application',
      label: 'Image Cropper',
      src: '/app-icons/apps/image-cropper.svg',
      appIds: ['dev.madselkie.image-cropper'],
    }),
    'image-metadata': Object.freeze({
      id: 'image-metadata',
      family: 'application',
      label: 'Image Metadata',
      src: '/app-icons/apps/image-metadata.svg',
      appIds: ['dev.madselkie.image-metadata'],
    }),
    'watermark-remover': Object.freeze({
      id: 'watermark-remover',
      family: 'application',
      label: 'AI Watermark Remover',
      src: '/app-icons/apps/watermark-remover.svg',
      appIds: ['dev.madselkie.watermark-remover'],
    }),
    // Phase 5 Batch 5 — Cinema, Video Editing & Conversion (8)
    'video-editor': Object.freeze({
      id: 'video-editor',
      family: 'application',
      label: 'Video Editor',
      src: '/app-icons/apps/video-editor.svg',
      appIds: ['dev.madselkie.video-editor'],
    }),
    'video-player': Object.freeze({
      id: 'video-player',
      family: 'application',
      label: 'Video Player',
      src: '/app-icons/apps/video-player.svg',
      appIds: ['dev.madselkie.video-player'],
    }),
    'video-compressor': Object.freeze({
      id: 'video-compressor',
      family: 'application',
      label: 'Video Compressor',
      src: '/app-icons/apps/video-compressor.svg',
      appIds: ['dev.madselkie.video-compressor'],
    }),
    'video-trimmer': Object.freeze({
      id: 'video-trimmer',
      family: 'application',
      label: 'Video Trimmer',
      src: '/app-icons/apps/video-trimmer.svg',
      appIds: ['dev.madselkie.video-trimmer'],
    }),
    'video-merger': Object.freeze({
      id: 'video-merger',
      family: 'application',
      label: 'Video Merger',
      src: '/app-icons/apps/video-merger.svg',
      appIds: ['dev.madselkie.video-merger'],
    }),
    'video-speed': Object.freeze({
      id: 'video-speed',
      family: 'application',
      label: 'Video Speed & Reverse',
      src: '/app-icons/apps/video-speed.svg',
      appIds: ['dev.madselkie.video-speed'],
    }),
    'video-to-gif': Object.freeze({
      id: 'video-to-gif',
      family: 'application',
      label: 'Video to GIF',
      src: '/app-icons/apps/video-to-gif.svg',
      appIds: ['dev.madselkie.video-to-gif'],
    }),
    'add-audio-to-video': Object.freeze({
      id: 'add-audio-to-video',
      family: 'application',
      label: 'Add Audio to Video',
      src: '/app-icons/apps/add-audio-to-video.svg',
      appIds: ['dev.madselkie.add-audio-to-video'],
    }),
    // Phase 5 Batch 5 — 3D & Spatial Design (3)
    '3d-lab': Object.freeze({
      id: '3d-lab',
      family: 'application',
      label: '3D Lab',
      src: '/app-icons/apps/3d-lab.svg',
      appIds: ['dev.madselkie.3d-lab'],
    }),
    'architecture-editor': Object.freeze({
      id: 'architecture-editor',
      family: 'application',
      label: 'Architecture Editor',
      src: '/app-icons/apps/architecture-editor.svg',
      appIds: ['dev.madselkie.architecture-editor'],
    }),
    'container-builder': Object.freeze({
      id: 'container-builder',
      family: 'application',
      label: 'Container Builder',
      src: '/app-icons/apps/container-builder.svg',
      appIds: ['dev.madselkie.container-builder'],
    }),
    // Phase 5 Batch 6 — Communication, Personal Productivity & Platform (7)
    mail: Object.freeze({
      id: 'mail',
      family: 'application',
      label: 'Mail',
      src: '/app-icons/apps/mail.svg',
      appIds: ['dev.madselkie.mail'],
    }),
    messaging: Object.freeze({
      id: 'messaging',
      family: 'application',
      label: 'Messaging',
      src: '/app-icons/apps/messaging.svg',
      appIds: ['dev.madselkie.messaging'],
    }),
    calendar: Object.freeze({
      id: 'calendar',
      family: 'application',
      label: 'Calendar',
      src: '/app-icons/apps/calendar.svg',
      appIds: ['dev.madselkie.calendar'],
    }),
    'focus-timer': Object.freeze({
      id: 'focus-timer',
      family: 'application',
      label: 'Timer & Stopwatch',
      src: '/app-icons/apps/focus-timer.svg',
      appIds: ['dev.madselkie.focus-timer'],
    }),
    automations: Object.freeze({
      id: 'automations',
      family: 'application',
      label: 'Automations',
      src: '/app-icons/apps/automations.svg',
      appIds: ['dev.madselkie.automations'],
    }),
    mind: Object.freeze({
      id: 'mind',
      family: 'application',
      label: 'Mind',
      src: '/app-icons/apps/mind.svg',
      appIds: ['dev.madselkie.mind'],
    }),
    about: Object.freeze({
      id: 'about',
      family: 'application',
      label: 'About Toolbox',
      src: '/app-icons/apps/about.svg',
      appIds: ['com.toolbox.about'],
    }),
    // Phase 5 Batch 6 — Everyday World, Maps & Interactive Guides (4)
    'weather-forecast': Object.freeze({
      id: 'weather-forecast',
      family: 'application',
      label: 'Weather Forecast',
      src: '/app-icons/apps/weather-forecast.svg',
      appIds: ['dev.madselkie.weather-forecast'],
    }),
    'interactive-map': Object.freeze({
      id: 'interactive-map',
      family: 'application',
      label: 'Maps',
      src: '/app-icons/apps/interactive-map.svg',
      appIds: ['dev.madselkie.interactive-map'],
    }),
    'device-comparisons': Object.freeze({
      id: 'device-comparisons',
      family: 'application',
      label: 'Device Comparisons',
      src: '/app-icons/apps/device-comparisons.svg',
      appIds: ['dev.madselkie.device-comparisons'],
    }),
    'automobile-guide': Object.freeze({
      id: 'automobile-guide',
      family: 'application',
      label: 'Vehicle Guide',
      src: '/app-icons/apps/automobile-guide.svg',
      appIds: ['dev.madselkie.automobile-guide'],
    }),
    // Phase 5 Batch 6 — Dedicated Law & Legal Practice Family (5)
    'case-digest': Object.freeze({
      id: 'case-digest',
      family: 'application',
      label: 'Case Digest',
      src: '/app-icons/apps/case-digest.svg',
      appIds: ['dev.madselkie.case-digest'],
    }),
    'case-comparator': Object.freeze({
      id: 'case-comparator',
      family: 'application',
      label: 'Case Comparator',
      src: '/app-icons/apps/case-comparator.svg',
      appIds: ['dev.madselkie.case-comparator'],
    }),
    'legal-document-analyzer': Object.freeze({
      id: 'legal-document-analyzer',
      family: 'application',
      label: 'Legal Document Analyzer',
      src: '/app-icons/apps/legal-document-analyzer.svg',
      appIds: ['dev.madselkie.legal-document-analyzer'],
    }),
    'legal-research': Object.freeze({
      id: 'legal-research',
      family: 'application',
      label: 'Legal Research Planner',
      src: '/app-icons/apps/legal-research.svg',
      appIds: ['dev.madselkie.legal-research'],
    }),
    'legal-pdf': Object.freeze({
      id: 'legal-pdf',
      family: 'application',
      label: 'Legal PDF Bundle & Stamping',
      src: '/app-icons/apps/legal-pdf.svg',
      appIds: ['dev.madselkie.legal-pdf'],
    }),
    // Phase 5 Batch 6 — Reference, Knowledge & Sacred Texts (4)
    wiki: Object.freeze({
      id: 'wiki',
      family: 'application',
      label: 'Wiki',
      src: '/app-icons/apps/wiki.svg',
      appIds: ['dev.madselkie.wiki'],
    }),
    dictionary: Object.freeze({
      id: 'dictionary',
      family: 'application',
      label: 'Dictionary',
      src: '/app-icons/apps/dictionary.svg',
      appIds: ['dev.madselkie.dictionary'],
    }),
    bible: Object.freeze({
      id: 'bible',
      family: 'application',
      label: 'Bible',
      src: '/app-icons/apps/bible.svg',
      appIds: ['dev.madselkie.bible'],
    }),
    quran: Object.freeze({
      id: 'quran',
      family: 'application',
      label: 'Quran',
      src: '/app-icons/apps/quran.svg',
      appIds: ['dev.madselkie.quran'],
    }),
    // Phase 5 Batch 6 — Science, Chemistry & Medicine (7)
    'periodic-table': Object.freeze({
      id: 'periodic-table',
      family: 'application',
      label: 'Periodic Table of Elements',
      src: '/app-icons/apps/periodic-table.svg',
      appIds: ['dev.madselkie.periodic-table'],
    }),
    'chemical-equation-balancer': Object.freeze({
      id: 'chemical-equation-balancer',
      family: 'application',
      label: 'Chemical Equation Balancer',
      src: '/app-icons/apps/chemical-equation-balancer.svg',
      appIds: ['dev.madselkie.chemical-equation-balancer'],
    }),
    'stoichiometry-calculator': Object.freeze({
      id: 'stoichiometry-calculator',
      family: 'application',
      label: 'Stoichiometry & Reaction Yields',
      src: '/app-icons/apps/stoichiometry-calculator.svg',
      appIds: ['dev.madselkie.stoichiometry-calculator'],
    }),
    'compound-database': Object.freeze({
      id: 'compound-database',
      family: 'application',
      label: 'Chemical Compound Database',
      src: '/app-icons/apps/compound-database.svg',
      appIds: ['dev.madselkie.compound-database'],
    }),
    'cosmetics-database': Object.freeze({
      id: 'cosmetics-database',
      family: 'application',
      label: 'Cosmetics Database',
      src: '/app-icons/apps/cosmetics-database.svg',
      appIds: ['dev.madselkie.cosmetics-database'],
    }),
    'diseases-database': Object.freeze({
      id: 'diseases-database',
      family: 'application',
      label: 'Diseases & Pathology Database',
      src: '/app-icons/apps/diseases-database.svg',
      appIds: ['dev.madselkie.diseases-database'],
    }),
    'anatomy-explorer': Object.freeze({
      id: 'anatomy-explorer',
      family: 'application',
      label: 'Anatomy Explorer',
      src: '/app-icons/apps/anatomy-explorer.svg',
      appIds: ['dev.madselkie.anatomy-explorer'],
    }),
    // Phase 5 Batch 6 — Mathematics, Calculators & Engineering (12)
    calculator: Object.freeze({
      id: 'calculator',
      family: 'application',
      label: 'Calculator',
      src: '/app-icons/apps/calculator.svg',
      appIds: ['com.toolbox.calculator'],
    }),
    'calculator-pro': Object.freeze({
      id: 'calculator-pro',
      family: 'application',
      label: 'Calculator Pro Suite',
      src: '/app-icons/apps/calculator-pro.svg',
      appIds: ['dev.madselkie.calculator'],
    }),
    'math-utility': Object.freeze({
      id: 'math-utility',
      family: 'application',
      label: 'Math Utility',
      src: '/app-icons/apps/math-utility.svg',
      appIds: ['dev.madselkie.math-utility'],
    }),
    'percentage-calculator': Object.freeze({
      id: 'percentage-calculator',
      family: 'application',
      label: 'Percentage Calculator',
      src: '/app-icons/apps/percentage-calculator.svg',
      appIds: ['dev.madselkie.percentage-calculator'],
    }),
    'unit-converter': Object.freeze({
      id: 'unit-converter',
      family: 'application',
      label: 'Unit Converter',
      src: '/app-icons/apps/unit-converter.svg',
      appIds: ['dev.madselkie.unit-converter'],
    }),
    'random-number': Object.freeze({
      id: 'random-number',
      family: 'application',
      label: 'Random Number',
      src: '/app-icons/apps/random-number.svg',
      appIds: ['dev.madselkie.random-number'],
    }),
    'ohms-law': Object.freeze({
      id: 'ohms-law',
      family: 'application',
      label: 'Ohm’s Law & Power',
      src: '/app-icons/apps/ohms-law.svg',
      appIds: ['dev.madselkie.ohms-law'],
    }),
    'resistor-code': Object.freeze({
      id: 'resistor-code',
      family: 'application',
      label: 'Resistor Colour Code',
      src: '/app-icons/apps/resistor-code.svg',
      appIds: ['dev.madselkie.resistor-code'],
    }),
    'voltage-drop': Object.freeze({
      id: 'voltage-drop',
      family: 'application',
      label: 'Voltage Drop & Cable Size',
      src: '/app-icons/apps/voltage-drop.svg',
      appIds: ['dev.madselkie.voltage-drop'],
    }),
    'beam-calculator': Object.freeze({
      id: 'beam-calculator',
      family: 'application',
      label: 'Beam Calculator',
      src: '/app-icons/apps/beam-calculator.svg',
      appIds: ['dev.madselkie.beam-calculator'],
    }),
    'number-to-words': Object.freeze({
      id: 'number-to-words',
      family: 'application',
      label: 'Number to Words',
      src: '/app-icons/apps/number-to-words.svg',
      appIds: ['dev.madselkie.number-to-words'],
    }),
    'date-calculator': Object.freeze({
      id: 'date-calculator',
      family: 'application',
      label: 'Date Calculator',
      src: '/app-icons/apps/date-calculator.svg',
      appIds: ['dev.madselkie.date-calculator'],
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
