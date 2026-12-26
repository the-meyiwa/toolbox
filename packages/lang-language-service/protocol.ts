import type { Diagnostic } from '../lang-core/diagnostics';
import type { PermissionUseSite } from '../lang-core/checker';
import type { AppManifest, AppPermission, AppSourceBundle } from '../../src/runtime/manifest';
import type { CompileMetrics } from '../lang-target-toolbox/compiler';

export interface TextPosition {
  line: number; // 1-based
  col: number; // 1-based
}

export interface TextRange {
  file: string;
  startLine: number;
  startCol: number;
  endLine: number;
  endCol: number;
  startOffset: number;
  endOffset: number;
}

export interface WorkspaceFileSnapshot {
  path: string; // normalized POSIX path relative to workspace root
  content: string;
  version: number;
}

export interface DiagnosticItem {
  code: string;
  severity: 'error' | 'warning' | 'info';
  message: string;
  file: string;
  startLine: number;
  startCol: number;
  endLine: number;
  endCol: number;
  startOffset: number;
  endOffset: number;
  why?: string;
  hint?: string;
}

export type SymbolKind =
  | 'function'
  | 'worker'
  | 'record'
  | 'choice'
  | 'variant'
  | 'trait'
  | 'variable'
  | 'parameter'
  | 'field'
  | 'module'
  | 'keyword';

export interface DocumentSymbolItem {
  name: string;
  kind: SymbolKind;
  detail?: string;
  isPublic?: boolean;
  file: string;
  range: TextRange;
}

export interface CompletionItem {
  label: string;
  kind: SymbolKind;
  detail?: string;
  documentation?: string;
  insertText?: string;
  permission?: string;
}

export interface HoverResult {
  title: string;
  signature?: string;
  documentation?: string;
  permission?: string;
  declaredAt?: { file: string; line: number; col: number };
  range: TextRange;
}

export interface LocationResult {
  file: string;
  line: number;
  col: number;
  endLine: number;
  endCol: number;
  preview?: string;
}

export interface PermissionInspectionItem {
  permission: string;
  source: 'inferred' | 'declared' | 'denied';
  sites: Array<{
    file: string;
    line: number;
    col: number;
    api: string;
  }>;
  conflict?: string;
}

export interface PermissionInspectionReport {
  required: AppPermission[];
  inferred: AppPermission[];
  extraDeclared: string[];
  denied: string[];
  allowOrigins: string[];
  items: PermissionInspectionItem[];
  conflicts: DiagnosticItem[];
}

export interface ProjectInfo {
  id: string;
  name: string;
  version: string;
  target: 'toolbox' | 'script' | 'library';
  entry: string;
  hasProjectManifest: boolean;
  dependencies: Record<string, string>;
}

export interface BrowserBuildResult {
  ok: boolean;
  target: 'toolbox' | 'script' | 'library';
  diagnostics: DiagnosticItem[];
  manifest?: AppManifest;
  source?: AppSourceBundle;
  tbappJson?: string;
  jsOutput?: string;
  inferredPermissions: AppPermission[];
  metrics?: CompileMetrics;
  durationMs: number;
}

export interface BrowserTestCase {
  file: string;
  suite: string;
  name: string;
  passed: boolean;
  error?: string;
  line?: number;
  col?: number;
  durationMs: number;
}

export interface BrowserTestRunResult {
  ok: boolean;
  files: string[];
  total: number;
  passed: number;
  failed: number;
  skipped: number;
  durationMs: number;
  cases: BrowserTestCase[];
  diagnostics: DiagnosticItem[];
}

export interface BrowserScriptRunResult {
  ok: boolean;
  stdout: string[];
  stderr: string[];
  durationMs: number;
  diagnostics: DiagnosticItem[];
}

export interface FormatResponse {
  ok: boolean;
  changed: boolean;
  formatted: string;
  diagnostics: DiagnosticItem[];
}

// ===== Worker RPC Protocol =====

export type WorkerRequest =
  | { id: number; type: 'init' }
  | { id: number; type: 'openWorkspace'; workspaceId: string; files: WorkspaceFileSnapshot[] }
  | { id: number; type: 'openDocument'; workspaceId: string; path: string; content: string; version: number }
  | { id: number; type: 'changeDocument'; workspaceId: string; path: string; content: string; version: number }
  | { id: number; type: 'closeDocument'; workspaceId: string; path: string }
  | { id: number; type: 'deleteDocument'; workspaceId: string; path: string }
  | { id: number; type: 'renameDocument'; workspaceId: string; oldPath: string; newPath: string }
  | { id: number; type: 'diagnostics'; workspaceId: string; path?: string; version?: number }
  | { id: number; type: 'completion'; workspaceId: string; path: string; offset: number; version?: number }
  | { id: number; type: 'hover'; workspaceId: string; path: string; offset: number; version?: number }
  | { id: number; type: 'definition'; workspaceId: string; path: string; offset: number; version?: number }
  | { id: number; type: 'references'; workspaceId: string; path: string; offset: number; version?: number }
  | { id: number; type: 'documentSymbols'; workspaceId: string; path: string }
  | { id: number; type: 'workspaceSymbols'; workspaceId: string; query?: string }
  | { id: number; type: 'format'; workspaceId: string; path: string; content?: string }
  | { id: number; type: 'permissions'; workspaceId: string }
  | { id: number; type: 'projectInfo'; workspaceId: string }
  | { id: number; type: 'build'; workspaceId: string; targetOverride?: 'toolbox' | 'script' | 'library' }
  | { id: number; type: 'runScript'; workspaceId: string; entryOverride?: string }
  | { id: number; type: 'runTests'; workspaceId: string; files?: string[] }
  | { id: number; type: 'cancel'; targetRequestId: number }
  | { id: number; type: 'shutdown' };

export type WorkerResponse =
  | { id: number; ok: true; version?: number; data: unknown }
  | { id: number; ok: false; cancelled?: boolean; error: string };

export function toDiagnosticItem(d: Diagnostic): DiagnosticItem {
  return {
    code: d.code,
    severity: d.severity,
    message: d.message,
    file: d.span.file,
    startLine: d.span.line,
    startCol: d.span.col,
    endLine: d.span.endLine ?? d.span.line,
    endCol: d.span.endCol ?? d.span.col + 1,
    startOffset: d.span.start,
    endOffset: Math.max(d.span.end, d.span.start + 1),
    ...(d.why ? { why: d.why } : {}),
    ...(d.hint ? { hint: d.hint } : {}),
  };
}

export type { PermissionUseSite };
