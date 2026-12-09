import { useEffect, useRef } from 'react';
import { css } from '@codemirror/lang-css';
import { html } from '@codemirror/lang-html';
import { javascript } from '@codemirror/lang-javascript';
import { json } from '@codemirror/lang-json';
import { markdown } from '@codemirror/lang-markdown';
import { python } from '@codemirror/lang-python';
import { closeSearchPanel, findNext, openSearchPanel, replaceAll, SearchQuery, setSearchQuery } from '@codemirror/search';
import { Compartment, EditorState } from '@codemirror/state';
import { keymap } from '@codemirror/view';
import { basicSetup, EditorView } from 'codemirror';

export interface CodeMirrorHandle {
  findNext: (search: string) => void;
  replaceAll: (search: string, replace: string) => void;
  focus: () => void;
  getValue: () => string;
}

export interface CodeMirrorPaneProps {
  filePath: string;
  value: string;
  theme: 'light' | 'dark';
  ariaLabel?: string;
  wordWrap?: boolean;
  tabSize?: number;
  onChange: (value: string) => void;
  onCursorChange?: (cursor: { line: number; col: number }) => void;
  onSave?: () => void;
  onOpenFind?: () => void;
  editorRef?: (handle: CodeMirrorHandle | null) => void;
}

function languageExtensionFor(filePath: string) {
  const lower = filePath.toLowerCase();
  if (lower.endsWith('.py')) return python();
  if (lower.endsWith('.json')) return json();
  if (lower.endsWith('.html') || lower.endsWith('.htm')) return html();
  if (lower.endsWith('.css')) return css();
  if (lower.endsWith('.md') || lower.endsWith('.markdown')) return markdown();
  return javascript({
    typescript: lower.endsWith('.ts') || lower.endsWith('.tsx'),
    jsx: lower.endsWith('.jsx') || lower.endsWith('.tsx'),
  });
}

function buildMonochromeTheme(mode: 'light' | 'dark') {
  return EditorView.theme(
    {
      '&': {
        height: '100%',
        width: '100%',
        backgroundColor: 'var(--tb-surface)',
        color: 'var(--tb-text)',
        fontFamily: 'var(--tb-font-mono)',
        fontSize: '12.5px',
      },
      '.cm-scroller': {
        overflow: 'auto',
        fontFamily: 'var(--tb-font-mono)',
        lineHeight: '1.6',
      },
      '.cm-gutters': {
        backgroundColor: 'var(--tb-surface-alt)',
        color: 'var(--tb-text-muted)',
        borderRight: '1px solid var(--tb-border-subtle)',
        paddingRight: '4px',
      },
      '.cm-activeLine': {
        backgroundColor:
          mode === 'dark' ? 'rgba(242, 241, 237, 0.045)' : 'rgba(20, 20, 19, 0.032)',
      },
      '.cm-activeLineGutter': {
        backgroundColor: 'var(--tb-surface-subtle)',
        color: 'var(--tb-text)',
      },
      '.cm-cursor': {
        borderLeftColor: 'var(--tb-text)',
      },
      '&.cm-focused': {
        outline: 'none',
      },
    },
    { dark: mode === 'dark' },
  );
}

export function CodeMirrorPane({
  filePath,
  value,
  theme,
  ariaLabel = 'Source code editor',
  wordWrap = false,
  tabSize = 2,
  onChange,
  onCursorChange,
  onSave,
  onOpenFind,
  editorRef,
}: CodeMirrorPaneProps) {
  const containerRef = useRef<HTMLDivElement>(null);
  const viewRef = useRef<EditorView | null>(null);
  const themeCompRef = useRef(new Compartment());
  const langCompRef = useRef(new Compartment());
  const wrapCompRef = useRef(new Compartment());
  const tabCompRef = useRef(new Compartment());

  const onChangeRef = useRef(onChange);
  onChangeRef.current = onChange;
  const onCursorRef = useRef(onCursorChange);
  onCursorRef.current = onCursorChange;
  const onSaveRef = useRef(onSave);
  onSaveRef.current = onSave;
  const onOpenFindRef = useRef(onOpenFind);
  onOpenFindRef.current = onOpenFind;

  useEffect(() => {
    const parent = containerRef.current;
    if (!parent) return;

    const state = EditorState.create({
      doc: value,
      extensions: [
        basicSetup,
        themeCompRef.current.of(buildMonochromeTheme(theme)),
        langCompRef.current.of(languageExtensionFor(filePath)),
        wrapCompRef.current.of(wordWrap ? EditorView.lineWrapping : []),
        tabCompRef.current.of(EditorState.tabSize.of(tabSize)),
        EditorView.contentAttributes.of({ 'aria-label': ariaLabel }),
        keymap.of([
          {
            key: 'Mod-s',
            run: () => {
              onSaveRef.current?.();
              return true;
            },
          },
          {
            key: 'Mod-f',
            run: (view) => {
              onOpenFindRef.current?.();
              openSearchPanel(view);
              return true;
            },
          },
        ]),
        EditorView.updateListener.of((update) => {
          if (update.docChanged) {
            onChangeRef.current(update.state.doc.toString());
          }
          if (update.selectionSet || update.docChanged) {
            const pos = update.state.selection.main.head;
            const line = update.state.doc.lineAt(pos);
            onCursorRef.current?.({ line: line.number, col: pos - line.from + 1 });
          }
        }),
      ],
    });

    const view = new EditorView({ state, parent });
    viewRef.current = view;

    const handle: CodeMirrorHandle = {
      findNext(search: string) {
        if (!search) {
          closeSearchPanel(view);
          return;
        }
        view.dispatch({
          effects: setSearchQuery.of(new SearchQuery({ search })),
        });
        findNext(view);
        view.focus();
      },
      replaceAll(search: string, replace: string) {
        if (!search) return;
        view.dispatch({
          effects: setSearchQuery.of(new SearchQuery({ search, replace })),
        });
        replaceAll(view);
      },
      focus() {
        view.focus();
      },
      getValue() {
        return view.state.doc.toString();
      },
    };
    editorRef?.(handle);

    return () => {
      editorRef?.(null);
      view.destroy();
      viewRef.current = null;
    };
    // Rebuild editor instance only when switching active filePath
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [filePath]);

  useEffect(() => {
    const view = viewRef.current;
    if (!view) return;
    const current = view.state.doc.toString();
    if (value !== current) {
      view.dispatch({
        changes: { from: 0, to: current.length, insert: value },
      });
    }
  }, [value]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: themeCompRef.current.reconfigure(buildMonochromeTheme(theme)),
    });
  }, [theme]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: langCompRef.current.reconfigure(languageExtensionFor(filePath)),
    });
  }, [filePath]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: wrapCompRef.current.reconfigure(wordWrap ? EditorView.lineWrapping : []),
    });
  }, [wordWrap]);

  useEffect(() => {
    viewRef.current?.dispatch({
      effects: tabCompRef.current.reconfigure(EditorState.tabSize.of(tabSize)),
    });
  }, [tabSize]);

  return <div ref={containerRef} className="tb-cm-host" />;
}
