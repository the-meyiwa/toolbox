export interface SourceSpan {
  file: string;
  start: number;
  end: number;
  line: number;
  col: number;
  endLine?: number;
  endCol?: number;
}

export type DiagnosticSeverity = 'error' | 'warning' | 'info';

export interface Diagnostic {
  code: string;
  severity: DiagnosticSeverity;
  message: string;
  span: SourceSpan;
  why?: string;
  hint?: string;
}

export function mergeSpans(a: SourceSpan, b: SourceSpan): SourceSpan {
  return {
    file: a.file,
    start: a.start,
    end: b.end,
    line: a.line,
    col: a.col,
    endLine: b.endLine ?? b.line,
    endCol: b.endCol ?? b.col,
  };
}

export function formatDiagnostic(diag: Diagnostic, source?: string): string {
  const header = `${diag.severity}[${diag.code}]: ${diag.message}\n  --> ${diag.span.file}:${diag.span.line}:${diag.span.col}`;
  const lines: string[] = [header];
  if (source) {
    const srcLines = source.split('\n');
    const lineText = srcLines[diag.span.line - 1];
    if (lineText !== undefined) {
      const gutter = String(diag.span.line);
      const pad = ' '.repeat(gutter.length);
      const caretOffset = Math.max(0, diag.span.col - 1);
      const caretLen = Math.max(
        1,
        Math.min(Math.max(1, diag.span.end - diag.span.start), Math.max(1, lineText.length - caretOffset)),
      );
      lines.push(`${pad} |`);
      lines.push(`${gutter} | ${lineText}`);
      lines.push(`${pad} | ${' '.repeat(caretOffset)}${'^'.repeat(caretLen)}`);
    }
  }
  if (diag.why) lines.push(`   = why: ${diag.why}`);
  if (diag.hint) lines.push(`   = hint: ${diag.hint}`);
  return lines.join('\n');
}
