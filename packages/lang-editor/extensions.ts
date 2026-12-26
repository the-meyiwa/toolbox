import {
  autocompletion,
  type Completion,
  type CompletionContext,
  type CompletionResult,
} from '@codemirror/autocomplete';
import { linter, lintGutter, type Diagnostic as CmDiagnostic } from '@codemirror/lint';
import type { Extension } from '@codemirror/state';
import { EditorView, hoverTooltip, keymap } from '@codemirror/view';
import {
  LoomWorkerCancelledError,
  type DiagnosticItem,
  type LocationResult,
  type LoomWorkerClient,
  type SymbolKind,
} from '../lang-language-service';

export interface LoomIdeExtensionsOptions {
  workspaceId: string;
  filePath: string;
  client: LoomWorkerClient;
  onDiagnostics?: (items: DiagnosticItem[]) => void;
  onNavigate?: (loc: LocationResult) => void;
  onReferences?: (locations: LocationResult[]) => void;
  onFormat?: () => void;
}

function mapCompletionType(kind: SymbolKind): string {
  switch (kind) {
    case 'function':
    case 'worker':
      return 'function';
    case 'record':
    case 'choice':
    case 'trait':
      return 'type';
    case 'variant':
      return 'enum';
    case 'variable':
    case 'parameter':
      return 'variable';
    case 'field':
      return 'property';
    case 'module':
      return 'namespace';
    case 'keyword':
      return 'keyword';
  }
}

function escapeHtml(raw: string): string {
  return raw
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;');
}

/**
 * Wires CodeMirror 6 lint diagnostics, context-aware autocomplete, hover tooltips,
 * Go to Definition (F12 / Mod-Click), Find References (Shift-F12), and Format (Shift-Alt-F)
 * directly to the off-main-thread `LoomWorkerClient`.
 */
export function createLoomIdeExtensions(opts: LoomIdeExtensionsOptions): Extension[] {
  const { workspaceId, filePath, client, onDiagnostics, onNavigate, onReferences, onFormat } = opts;

  const loomLinter = linter(
    async (view): Promise<CmDiagnostic[]> => {
      try {
        const items = await client.getDiagnostics(workspaceId, filePath);
        onDiagnostics?.(items);
        const docLen = view.state.doc.length;
        return items.map((d) => {
          const from = Math.max(0, Math.min(d.startOffset, docLen));
          const to = Math.max(from, Math.min(Math.max(d.endOffset, from + 1), docLen));
          return {
            from,
            to,
            severity: d.severity,
            source: `loom(${d.code})`,
            message: d.hint ? `${d.code}: ${d.message}\nHint: ${d.hint}` : `${d.code}: ${d.message}`,
          };
        });
      } catch (err) {
        if (err instanceof LoomWorkerCancelledError) {
          return [];
        }
        return [];
      }
    },
    { delay: 220 },
  );

  const loomCompletionSource = async (
    context: CompletionContext,
  ): Promise<CompletionResult | null> => {
    const word = context.matchBefore(/[A-Za-z0-9_./-]+/);
    if (!word && !context.explicit) {
      const prevChar = context.state.doc.sliceString(Math.max(0, context.pos - 1), context.pos);
      if (prevChar !== '.' && prevChar !== ' ') return null;
    }
    try {
      const items = await client.getCompletions(workspaceId, filePath, context.pos);
      if (items.length === 0) return null;

      // Determine replacement range (replace after `.` for member completion, or whole path after `use `)
      const line = context.state.doc.lineAt(context.pos);
      const lineBefore = line.text.slice(0, context.pos - line.from);
      let from = context.pos;
      const useMatch = lineBefore.match(/^\s*use\s+["']?([^\s"']*)$/);
      if (useMatch) {
        from = context.pos - (useMatch[1]?.length ?? 0);
      } else {
        const idMatch = context.matchBefore(/[A-Za-z_][A-Za-z0-9_]*/);
        if (idMatch) from = idMatch.from;
      }

      const options: Completion[] = items.map((it) => ({
        label: it.label,
        type: mapCompletionType(it.kind),
        detail: it.permission ? `${it.detail ?? ''} [${it.permission}]`.trim() : it.detail,
        info: it.documentation,
        apply: it.insertText ?? it.label,
      }));
      return { from, options, validFor: /^[A-Za-z0-9_./-]*$/ };
    } catch {
      return null;
    }
  };

  const loomHover = hoverTooltip(async (_view, pos) => {
    try {
      const info = await client.getHover(workspaceId, filePath, pos);
      if (!info) return null;
      return {
        pos: info.range.startOffset,
        end: info.range.endOffset,
        above: true,
        create() {
          const dom = document.createElement('div');
          dom.className = 'tb-loom-hover';
          dom.style.padding = '8px 10px';
          dom.style.maxWidth = '380px';
          dom.style.fontSize = '12px';
          dom.style.lineHeight = '1.45';
          const parts: string[] = [];
          parts.push(
            `<div style="font-family:var(--tb-font-mono);font-weight:600;margin-bottom:4px;">${escapeHtml(info.signature || info.title)}</div>`,
          );
          if (info.permission) {
            parts.push(
              `<div style="font-size:11px;color:var(--tb-warn, #f59e0b);margin-bottom:4px;">Requires permission: <code>${escapeHtml(info.permission)}</code></div>`,
            );
          }
          if (info.documentation) {
            parts.push(`<div style="color:var(--tb-text-secondary);">${escapeHtml(info.documentation)}</div>`);
          }
          if (info.declaredAt) {
            parts.push(
              `<div style="margin-top:4px;font-size:11px;color:var(--tb-text-muted);">Declared in ${escapeHtml(info.declaredAt.file)}:${info.declaredAt.line}:${info.declaredAt.col}</div>`,
            );
          }
          dom.innerHTML = parts.join('');
          return { dom };
        },
      };
    } catch {
      return null;
    }
  });

  const triggerDefinition = (view: EditorView, pos?: number) => {
    const offset = pos ?? view.state.selection.main.head;
    void client
      .getDefinition(workspaceId, filePath, offset)
      .then((loc) => {
        if (loc) onNavigate?.(loc);
      })
      .catch(() => {});
  };

  const triggerReferences = (view: EditorView) => {
    const offset = view.state.selection.main.head;
    void client
      .getReferences(workspaceId, filePath, offset)
      .then((locs) => {
        onReferences?.(locs);
      })
      .catch(() => {});
  };

  const navKeymap = keymap.of([
    {
      key: 'F12',
      run: (view) => {
        triggerDefinition(view);
        return true;
      },
    },
    {
      key: 'Shift-F12',
      run: (view) => {
        triggerReferences(view);
        return true;
      },
    },
    {
      key: 'Shift-Alt-f',
      run: () => {
        onFormat?.();
        return true;
      },
    },
  ]);

  const modClickDef = EditorView.domEventHandlers({
    mousedown(event, view) {
      if (!(event.metaKey || event.ctrlKey)) return false;
      const pos = view.posAtCoords({ x: event.clientX, y: event.clientY });
      if (pos !== null) {
        triggerDefinition(view, pos);
      }
      return false;
    },
  });

  return [
    lintGutter(),
    loomLinter,
    autocompletion({ override: [loomCompletionSource], activateOnTyping: true }),
    loomHover,
    navKeymap,
    modClickDef,
  ];
}
