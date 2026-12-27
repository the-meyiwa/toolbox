import {
  canAccessLegacyTool,
  getRebirthAppIdForLegacyTool,
} from '@apps/store-tools/legacy-tool-catalog';
import {
  MAX_IMAGE_ATTACHMENT_BYTES,
  MAX_TEXT_ATTACHMENT_BYTES,
} from './assistant/conversation-store';
import type { InstalledAppRecord } from './manifest';

/** Matches AssistantApp.tsx MAX_ATTACHMENTS (single authoritative bound). */
export const MOBILE_MAX_ATTACHMENTS = 5;

export type FileKindGroup =
  | 'image'
  | 'pdf'
  | 'document'
  | 'spreadsheet'
  | 'data'
  | 'audio'
  | 'video'
  | 'archive'
  | 'generic';

export interface StagedAttachmentMeta {
  id: string;
  name: string;
  size: number;
  mimeType: string;
  kind: FileKindGroup;
  vfsPath?: string;
  status: 'reading' | 'ready' | 'processing' | 'error';
  progress?: number;
  error?: string;
}

export interface MobileSuggestionPill {
  id: string;
  label: string;
  /** Either executes a local tool directly or fills/submits a natural-language task prompt. */
  kind: 'tool' | 'prompt';
  appId?: string;
  prompt?: string;
}

export type TaskRouteDecision =
  | {
      mode: 'local-tool';
      appId: string;
      toolName: string;
      legacyId?: string;
      reason: string;
      requiresInstall: boolean;
    }
  | {
      mode: 'external-assistant';
      prompt: string;
      requiresExternalConsent: boolean;
      oversizedForExternal?: Array<{ name: string; limitBytes: number }>;
    }
  | {
      mode: 'unsupported';
      message: string;
    };

const IMAGE_EXTS = new Set(['.png', '.jpg', '.jpeg', '.webp', '.gif', '.svg', '.avif', '.bmp']);
const DOC_EXTS = new Set(['.docx', '.odt', '.rtf', '.md', '.markdown', '.txt', '.html', '.htm']);
const SHEET_EXTS = new Set(['.xlsx', '.xls', '.ods', '.csv', '.tsv']);
const DATA_EXTS = new Set(['.json', '.xml', '.yaml', '.yml', '.sql', '.log']);
const AUDIO_EXTS = new Set(['.mp3', '.wav', '.m4a', '.ogg', '.flac', '.aac', '.opus']);
const VIDEO_EXTS = new Set(['.mp4', '.webm', '.mov', '.mkv', '.m4v']);
const ARCHIVE_EXTS = new Set(['.zip', '.tar', '.gz', '.tgz', '.7z', '.rar']);

export function getExtension(filename: string): string {
  const dot = filename.lastIndexOf('.');
  return dot >= 0 ? filename.slice(dot).toLowerCase() : '';
}

export function classifyFileKind(filename: string, mimeType = ''): FileKindGroup {
  const ext = getExtension(filename);
  const mime = mimeType.toLowerCase();
  if (ext === '.pdf' || mime === 'application/pdf') return 'pdf';
  if (IMAGE_EXTS.has(ext) || mime.startsWith('image/')) return 'image';
  if (SHEET_EXTS.has(ext) || mime.includes('spreadsheet') || mime === 'text/csv') return 'spreadsheet';
  if (DATA_EXTS.has(ext) || mime === 'application/json' || mime.includes('xml')) return 'data';
  if (DOC_EXTS.has(ext) || mime.startsWith('text/')) return 'document';
  if (AUDIO_EXTS.has(ext) || mime.startsWith('audio/')) return 'audio';
  if (VIDEO_EXTS.has(ext) || mime.startsWith('video/')) return 'video';
  if (ARCHIVE_EXTS.has(ext) || mime.includes('zip') || mime.includes('tar')) return 'archive';
  return 'generic';
}

export function formatFileSize(bytes: number): string {
  if (!Number.isFinite(bytes) || bytes < 0) return '0 B';
  if (bytes < 1024) return `${bytes} B`;
  if (bytes < 1024 * 1024) return `${(bytes / 1024).toFixed(bytes < 10 * 1024 ? 1 : 0)} KB`;
  return `${(bytes / (1024 * 1024)).toFixed(1)} MB`;
}

/**
 * Validates whether a file can be staged locally against actual live workspace quota
 * (never an arbitrary hardcoded cap).
 */
export function validateLocalAttachment(
  file: { name: string; size: number },
  remainingQuotaBytes: number,
): { ok: true } | { ok: false; error: string } {
  if (file.size <= 0) {
    return { ok: false, error: `"${file.name}" is empty and could not be attached.` };
  }
  if (file.size > remainingQuotaBytes) {
    return {
      ok: false,
      error: `"${file.name}" (${formatFileSize(file.size)}) exceeds your available local workspace storage (${formatFileSize(Math.max(0, remainingQuotaBytes))} free).`,
    };
  }
  return { ok: true };
}

/**
 * Validates attached files against actual Assistant external-processing limits exported
 * from `conversation-store.ts` (`MAX_IMAGE_ATTACHMENT_BYTES` / `MAX_TEXT_ATTACHMENT_BYTES`).
 */
export function checkExternalAiAttachmentLimits(
  attachments: readonly Pick<StagedAttachmentMeta, 'name' | 'size' | 'kind'>[],
): Array<{ name: string; limitBytes: number }> {
  const oversized: Array<{ name: string; limitBytes: number }> = [];
  for (const att of attachments) {
    const limit = att.kind === 'image' ? MAX_IMAGE_ATTACHMENT_BYTES : MAX_TEXT_ATTACHMENT_BYTES;
    if (att.size > limit) {
      oversized.push({ name: att.name, limitBytes: limit });
    }
  }
  return oversized;
}

/**
 * Generates up to 4 genuinely relevant, contextual suggestion pills beneath the Mobile Home
 * search bar. Four is a strict MAXIMUM, never a minimum — if only 2 suggestions fit the
 * current context or attached file(s), returns only 2.
 */
export function buildMobileSuggestionPills(params: {
  attachments: readonly StagedAttachmentMeta[];
  installedApps: Record<string, InstalledAppRecord>;
  onboardingProfiles?: readonly string[];
  mobile?: boolean;
  signedIn?: boolean;
}): MobileSuggestionPill[] {
  const ready = params.attachments.filter((a) => a.status === 'ready');
  if (ready.length > 0) {
    const kinds = new Set(ready.map((a) => a.kind));
    if (kinds.size === 1) {
      const only = ready[0]!.kind;
      if (only === 'image') {
        return [
          { id: 'act-compress', label: 'Compress', kind: 'prompt', prompt: 'Compress this image' },
          { id: 'act-to-pdf', label: 'To PDF', kind: 'prompt', prompt: 'Convert to PDF' },
          { id: 'act-resize', label: 'Resize', kind: 'prompt', prompt: 'Resize this image' },
          { id: 'act-describe', label: 'Describe', kind: 'prompt', prompt: 'Describe this image' },
        ];
      }
      if (only === 'pdf') {
        if (ready.length > 1) {
          return [
            { id: 'act-merge', label: 'Merge PDFs', kind: 'prompt', prompt: 'Merge these PDFs' },
            { id: 'act-compare', label: 'Compare', kind: 'prompt', prompt: 'Compare these PDFs' },
            { id: 'act-summarise', label: 'Summarise', kind: 'prompt', prompt: 'Summarise these PDFs' },
          ];
        }
        return [
          { id: 'act-summarise', label: 'Summarise', kind: 'prompt', prompt: 'Summarise this PDF' },
          { id: 'act-split', label: 'Split', kind: 'prompt', prompt: 'Split this PDF' },
          { id: 'act-ocr', label: 'Extract text', kind: 'prompt', prompt: 'Extract text from this PDF' },
        ];
      }
      if (only === 'spreadsheet') {
        return [
          { id: 'act-analyse', label: 'Analyse', kind: 'prompt', prompt: 'Analyse this spreadsheet' },
          { id: 'act-convert', label: 'Convert', kind: 'prompt', prompt: 'Convert this spreadsheet' },
          { id: 'act-summarise', label: 'Summarise', kind: 'prompt', prompt: 'Summarise key numbers' },
        ];
      }
      if (only === 'document') {
        return [
          { id: 'act-summarise', label: 'Summarise', kind: 'prompt', prompt: 'Summarise this document' },
          { id: 'act-to-pdf', label: 'To PDF', kind: 'prompt', prompt: 'Convert document to PDF' },
          { id: 'act-extract', label: 'Key points', kind: 'prompt', prompt: 'Extract key points' },
        ];
      }
      if (only === 'data') {
        return [
          { id: 'act-format', label: 'Format', kind: 'prompt', prompt: 'Format this file' },
          { id: 'act-explain', label: 'Explain', kind: 'prompt', prompt: 'Explain this data' },
        ];
      }
      if (only === 'archive') {
        return [
          { id: 'act-extract-zip', label: 'Extract', kind: 'prompt', prompt: 'Extract this archive' },
        ];
      }
      if (only === 'audio') {
        return [
          { id: 'act-trim-audio', label: 'Trim', kind: 'prompt', prompt: 'Edit this audio' },
          { id: 'act-tags', label: 'Edit tags', kind: 'prompt', prompt: 'Edit audio tags' },
        ];
      }
      if (only === 'video') {
        return [
          { id: 'act-compress-vid', label: 'Compress', kind: 'prompt', prompt: 'Compress this video' },
          { id: 'act-gif', label: 'To GIF', kind: 'prompt', prompt: 'Convert video to GIF' },
        ];
      }
    }
    // Mixed multi-file attachments: concise relevant actions only (3 pills, not padded)
    return [
      { id: 'act-summarise-all', label: 'Summarise', kind: 'prompt', prompt: 'Summarise these files' },
      { id: 'act-compare-all', label: 'Compare', kind: 'prompt', prompt: 'Compare these files' },
      { id: 'act-extract-all', label: 'Extract info', kind: 'prompt', prompt: 'Extract key details' },
    ];
  }

  // Idle Home: up to 4 lightweight, grounded suggestions derived from installed tools / onboarding focus.
  // Deduplicate by both id and normalized label, and keep labels crisp so all pills fit on 360px screens.
  const candidates: MobileSuggestionPill[] = [];
  const pushUnique = (pill: MobileSuggestionPill) => {
    if (candidates.length >= 4) return;
    const normLabel = pill.label.trim().toLowerCase();
    if (candidates.some((c) => c.id === pill.id || c.label.trim().toLowerCase() === normLabel)) {
      return;
    }
    candidates.push(pill);
  };

  const profiles = new Set(params.onboardingProfiles ?? []);
  if (profiles.has('development') || params.installedApps['dev.madselkie.json-tools']) {
    pushUnique({ id: 'idle-json', label: 'JSON', kind: 'tool', appId: 'dev.madselkie.json-tools' });
  }
  if (profiles.has('writing') || params.installedApps['dev.madselkie.notes']) {
    pushUnique({ id: 'idle-notes', label: 'Notes', kind: 'tool', appId: 'dev.madselkie.notes' });
  }
  if (profiles.has('design-media') || params.installedApps['dev.madselkie.color-palette-generator']) {
    pushUnique({ id: 'idle-colors', label: 'Colors', kind: 'tool', appId: 'dev.madselkie.color-palette-generator' });
  }
  if (profiles.has('business') || params.installedApps['dev.madselkie.invoice-generator']) {
    pushUnique({ id: 'idle-invoice', label: 'Invoice', kind: 'tool', appId: 'dev.madselkie.invoice-generator' });
  }

  // Always offer a couple of calm, universally helpful starters if fewer than 3 matched
  if (candidates.length < 3) {
    pushUnique({ id: 'idle-text', label: 'Notes', kind: 'tool', appId: 'com.toolbox.text' });
    pushUnique({ id: 'idle-calc', label: 'Calculate', kind: 'tool', appId: 'com.toolbox.calculator' });
    if (canAccessLegacyTool('image-compressor', { mobile: params.mobile, signedIn: params.signedIn })) {
      pushUnique({ id: 'idle-img', label: 'Compress', kind: 'tool', appId: 'dev.madselkie.image-compressor' });
    }
  }

  return candidates.slice(0, 4);
}

/**
 * Local-first deterministic task router.
 * Prefers on-device Toolbox tools whenever the attached file(s) and verb map cleanly to a
 * local capability; routes open-ended reasoning/summarisation to Assistant WITH an explicit
 * `requiresExternalConsent: true` flag whenever files are attached.
 */
export function routeMobileTask(params: {
  query: string;
  attachments: readonly StagedAttachmentMeta[];
  installedApps: Record<string, InstalledAppRecord>;
  mobile?: boolean;
  signedIn?: boolean;
}): TaskRouteDecision {
  const q = params.query.trim();
  const lower = q.toLowerCase();
  const ready = params.attachments.filter((a) => a.status === 'ready');

  const localRoute = (
    legacyId: string,
    toolName: string,
    reason: string,
  ): TaskRouteDecision | null => {
    if (!canAccessLegacyTool(legacyId, { mobile: params.mobile, signedIn: params.signedIn })) {
      return null;
    }
    const appId = getRebirthAppIdForLegacyTool(legacyId);
    return {
      mode: 'local-tool',
      appId,
      toolName,
      legacyId,
      reason,
      requiresInstall: !params.installedApps[appId],
    };
  };

  if (ready.length > 0) {
    const primaryKind = ready[0]!.kind;
    const allImages = ready.every((a) => a.kind === 'image');
    const allPdfs = ready.every((a) => a.kind === 'pdf');

    // Explicit AI-reasoning verbs always go to Assistant (with external consent!)
    const wantsAiReasoning =
      /\b(summari[sz]e|explain|analyse|analyze|extract\s+(?:key|info|points|action|clauses)|describe|translate|rewrite|draft|review|answer|what\s+is)\b/i.test(
        lower,
      );

    if (!wantsAiReasoning) {
      if (allImages) {
        if (/\bpdf\b/i.test(lower)) {
          const r = localRoute('image-to-pdf', 'Image to PDF', 'Converts images to PDF locally on your device.');
          if (r) return r;
        }
        if (/\b(resize|scale|dimensions)\b/i.test(lower)) {
          const r = localRoute('image-resizer', 'Image Resizer', 'Resizes images locally on your device.');
          if (r) return r;
        }
        if (/\bcrop\b/i.test(lower)) {
          const r = localRoute('image-cropper', 'Image Cropper', 'Crops images locally on your device.');
          if (r) return r;
        }
        if (/\b(convert|webp|jpg|jpeg|png)\b/i.test(lower)) {
          const r = localRoute('image-converter', 'Image Converter', 'Converts image formats locally.');
          if (r) return r;
        }
        if (/\b(compress|shrink|smaller|optimi[sz]e)\b/i.test(lower) || !q) {
          const r = localRoute('image-compressor', 'Image Compressor', 'Compresses images locally on your device.');
          if (r) return r;
        }
      }

      if (allPdfs) {
        if (ready.length > 1 && /\b(merge|combine|join)\b/i.test(lower)) {
          const r = localRoute('pdf-merge', 'PDF Merge', 'Merges PDFs locally on your device.');
          if (r) return r;
        }
        if (ready.length > 1 && /\bcompare\b/i.test(lower)) {
          const r = localRoute('pdf-compare', 'Compare PDFs', 'Compares PDFs locally on your device.');
          if (r) return r;
        }
        if (/\bsplit\b/i.test(lower)) {
          const r = localRoute('pdf-split', 'PDF Split', 'Splits PDF pages locally on your device.');
          if (r) return r;
        }
        if (/\b(ocr|extract\s+text|text)\b/i.test(lower)) {
          const r = localRoute('pdf-ocr', 'OCR PDF', 'Extracts text from PDF locally on your device.');
          if (r) return r;
        }
        if (/\b(password|protect|lock)\b/i.test(lower)) {
          const r = localRoute('pdf-protect', 'PDF Password & Permissions', 'Protects PDFs locally.');
          if (r) return r;
        }
        if (/\b(image|png|jpg)\b/i.test(lower)) {
          const r = localRoute('pdf-to-image', 'PDF to Image', 'Converts PDF pages to images locally.');
          if (r) return r;
        }
        if (/\b(edit|annotate|sign)\b/i.test(lower) || !q) {
          const r = localRoute('pdf-editor', 'PDF Editor', 'Opens PDF locally on your device.');
          if (r) return r;
        }
      }

      if (primaryKind === 'document' && /\bpdf\b/i.test(lower)) {
        const r = localRoute('scribe', 'Scribe', 'Converts documents to PDF locally on your device.');
        if (r) return r;
      }

      if (primaryKind === 'data') {
        const ext = getExtension(ready[0]!.name);
        if (ext === '.json') {
          const r = localRoute('json-tools', 'JSON Tools', 'Formats and validates JSON locally.');
          if (r) return r;
        }
        if (ext === '.xml') {
          const r = localRoute('xml-tools', 'XML Tools', 'Formats and inspects XML locally.');
          if (r) return r;
        }
      }

      if (primaryKind === 'spreadsheet' && /\b(convert|csv|format|clean)\b/i.test(lower)) {
        const r = localRoute('csv-tools', 'CSV Tools', 'Processes spreadsheets and CSV files locally.');
        if (r) return r;
      }

      if (primaryKind === 'archive') {
        const r = localRoute('file-decompressor', 'File Decompressor', 'Extracts archives locally.');
        if (r) return r;
      }

      if (primaryKind === 'video') {
        if (/\bgif\b/i.test(lower)) {
          const r = localRoute('video-to-gif', 'Video to GIF', 'Converts video to GIF locally.');
          if (r) return r;
        }
        if (/\b(compress|shrink)\b/i.test(lower)) {
          const r = localRoute('video-compressor', 'Video Compressor', 'Compresses video locally.');
          if (r) return r;
        }
      }

      if (primaryKind === 'audio') {
        if (/\b(tag|metadata|mp3)\b/i.test(lower)) {
          const r = localRoute('audio-tag-editor', 'Audio Tag Editor', 'Edits audio tags locally.');
          if (r) return r;
        }
        if (/\b(trim|cut|edit)\b/i.test(lower)) {
          const r = localRoute('audio-editor', 'Audio Trimmer & Editor', 'Edits audio locally.');
          if (r) return r;
        }
      }
    }

    // Fallback with attachments: route to Assistant with mandatory external consent & size check
    const oversized = checkExternalAiAttachmentLimits(ready);
    if (oversized.length > 0) {
      return {
        mode: 'external-assistant',
        prompt: q || `Help with ${ready.map((a) => a.name).join(', ')}`,
        requiresExternalConsent: true,
        oversizedForExternal: oversized,
      };
    }
    return {
      mode: 'external-assistant',
      prompt: q || `Help with ${ready.map((a) => a.name).join(', ')}`,
      requiresExternalConsent: true,
    };
  }

  // No attachments: natural-language prompt goes straight to Assistant (no file upload consent needed)
  if (q) {
    return {
      mode: 'external-assistant',
      prompt: q,
      requiresExternalConsent: false,
    };
  }

  return {
    mode: 'unsupported',
    message: 'Enter a tool name, describe a task, or attach a file to begin.',
  };
}
