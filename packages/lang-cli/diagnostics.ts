import type { Diagnostic } from '../lang-core/diagnostics';
import type { SourceHost } from '../lang-core/module-graph';

export const DIAGNOSTIC_JSON_SCHEMA = 'loom.diagnostics.v1' as const;

export interface DiagnosticJsonEnvelope {
  schema: typeof DIAGNOSTIC_JSON_SCHEMA;
  command: string;
  ok: boolean;
  errorCount: number;
  warningCount: number;
  diagnostics: Array<{
    code: string;
    severity: 'error' | 'warning' | 'info';
    message: string;
    file: string;
    line: number;
    col: number;
    endLine: number;
    endCol: number;
    why?: string;
    hint?: string;
  }>;
  summary?: Record<string, unknown>;
}

export function renderHumanDiagnostic(diag: Diagnostic, host?: SourceHost): string {
  const { file, line, col } = diag.span;
  const header = `${file}:${line}:${col}`;
  const lines: string[] = [
    header,
    '',
    `${diag.code} (${diag.severity}): ${diag.message}`,
  ];

  const src = host?.readFile(file);
  if (src) {
    const srcLines = src.split('\n');
    const codeLine = srcLines[line - 1];
    if (codeLine !== undefined) {
      const gutter = String(line).padStart(4, ' ');
      const caretOffset = Math.max(0, col - 1);
      const spanLen =
        diag.span.endLine === line && diag.span.endCol && diag.span.endCol > col
          ? diag.span.endCol - col
          : 1;
      lines.push('');
      lines.push(`  ${gutter} | ${codeLine}`);
      lines.push(`       | ${' '.repeat(caretOffset)}${'^'.repeat(Math.max(1, spanLen))}`);
    }
  }

  if (diag.why) {
    lines.push('');
    lines.push(diag.why);
  }
  if (diag.hint) {
    lines.push('');
    lines.push(`Hint: ${diag.hint}`);
  }
  return lines.join('\n');
}

export function renderHumanDiagnostics(diagnostics: Diagnostic[], host?: SourceHost): string {
  return diagnostics.map((d) => renderHumanDiagnostic(d, host)).join('\n\n---\n\n');
}

export function buildDiagnosticJson(
  command: string,
  diagnostics: Diagnostic[],
  summary?: Record<string, unknown>,
): DiagnosticJsonEnvelope {
  const errorCount = diagnostics.filter((d) => d.severity === 'error').length;
  const warningCount = diagnostics.filter((d) => d.severity === 'warning').length;
  return {
    schema: DIAGNOSTIC_JSON_SCHEMA,
    command,
    ok: errorCount === 0,
    errorCount,
    warningCount,
    diagnostics: diagnostics.map((d) => ({
      code: d.code,
      severity: d.severity,
      message: d.message,
      file: d.span.file,
      line: d.span.line,
      col: d.span.col,
      endLine: d.span.endLine ?? d.span.line,
      endCol: d.span.endCol ?? d.span.col + 1,
      ...(d.why ? { why: d.why } : {}),
      ...(d.hint ? { hint: d.hint } : {}),
    })),
    ...(summary ? { summary } : {}),
  };
}
