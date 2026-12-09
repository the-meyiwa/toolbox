import { Fragment, useCallback, useEffect, useMemo, useRef, useState, type ReactNode } from 'react';
import { Badge, Button, Dialog, Icon, Input } from '@design/index';
import type { ToolboxSDK } from '@sdk/types';
import { downloadTextFile } from '../shared/format';

type ViewMode = 'write' | 'split' | 'preview';

interface HeadingItem {
  level: number;
  text: string;
}

function renderInlineMarkdown(text: string): ReactNode[] {
  const parts: ReactNode[] = [];
  const tokenRe = /(`[^`]+`|\*\*[^*]+\*\*|\*[^*]+\*)/g;
  let last = 0;
  let idx = 0;
  let match: RegExpExecArray | null;
  while ((match = tokenRe.exec(text)) !== null) {
    if (match.index > last) {
      parts.push(<Fragment key={`t-${idx++}`}>{text.slice(last, match.index)}</Fragment>);
    }
    const token = match[0];
    if (token.startsWith('`') && token.endsWith('`')) {
      parts.push(<code key={`c-${idx++}`}>{token.slice(1, -1)}</code>);
    } else if (token.startsWith('**') && token.endsWith('**')) {
      parts.push(<strong key={`b-${idx++}`}>{token.slice(2, -2)}</strong>);
    } else if (token.startsWith('*') && token.endsWith('*')) {
      parts.push(<em key={`i-${idx++}`}>{token.slice(1, -1)}</em>);
    }
    last = tokenRe.lastIndex;
  }
  if (last < text.length) {
    parts.push(<Fragment key={`t-${idx++}`}>{text.slice(last)}</Fragment>);
  }
  return parts;
}

function renderMarkdownBlocks(markdown: string): ReactNode[] {
  const lines = markdown.replace(/\r\n/g, '\n').split('\n');
  const nodes: ReactNode[] = [];
  let i = 0;
  let keyCounter = 0;

  while (i < lines.length) {
    const line = lines[i]!;
    if (line.trim().startsWith('```')) {
      const codeLines: string[] = [];
      i++;
      while (i < lines.length && !lines[i]!.trim().startsWith('```')) {
        codeLines.push(lines[i]!);
        i++;
      }
      if (i < lines.length) i++;
      nodes.push(
        <pre key={`pre-${keyCounter++}`}>
          <code>{codeLines.join('\n')}</code>
        </pre>,
      );
      continue;
    }

    if (!line.trim()) {
      i++;
      continue;
    }

    if (/^---+$/.test(line.trim())) {
      nodes.push(<hr key={`hr-${keyCounter++}`} />);
      i++;
      continue;
    }

    const headingMatch = /^(#{1,3})\s+(.+)$/.exec(line);
    if (headingMatch) {
      const level = headingMatch[1]!.length;
      const content = renderInlineMarkdown(headingMatch[2]!);
      if (level === 1) nodes.push(<h1 key={`h-${keyCounter++}`}>{content}</h1>);
      else if (level === 2) nodes.push(<h2 key={`h-${keyCounter++}`}>{content}</h2>);
      else nodes.push(<h3 key={`h-${keyCounter++}`}>{content}</h3>);
      i++;
      continue;
    }

    if (line.trimStart().startsWith('> ')) {
      const quoteLines: string[] = [];
      while (i < lines.length && lines[i]!.trimStart().startsWith('> ')) {
        quoteLines.push(lines[i]!.trimStart().slice(2));
        i++;
      }
      nodes.push(
        <blockquote key={`q-${keyCounter++}`}>
          {renderInlineMarkdown(quoteLines.join(' '))}
        </blockquote>,
      );
      continue;
    }

    if (line.includes('|') && i + 1 < lines.length && /^\s*\|?\s*[-:]+[-|\s:]*$/.test(lines[i + 1]!)) {
      const splitRow = (row: string) =>
        row
          .trim()
          .replace(/^\|/, '')
          .replace(/\|$/, '')
          .split('|')
          .map((c) => c.trim());
      const headers = splitRow(line);
      i += 2;
      const bodyRows: string[][] = [];
      while (i < lines.length && lines[i]!.includes('|') && lines[i]!.trim()) {
        bodyRows.push(splitRow(lines[i]!));
        i++;
      }
      nodes.push(
        <table key={`tbl-${keyCounter++}`} className="tb-table" style={{ marginBlock: 8 }}>
          <thead>
            <tr>
              {headers.map((cell, idx) => (
                <th key={`th-${idx}`}>{renderInlineMarkdown(cell)}</th>
              ))}
            </tr>
          </thead>
          <tbody>
            {bodyRows.map((row, rIdx) => (
              <tr key={`tr-${rIdx}`}>
                {row.map((cell, cIdx) => (
                  <td key={`td-${rIdx}-${cIdx}`}>{renderInlineMarkdown(cell)}</td>
                ))}
              </tr>
            ))}
          </tbody>
        </table>,
      );
      continue;
    }

    if (/^\s*[-*]\s+/.test(line)) {
      const items: Array<{ checked?: boolean; text: string }> = [];
      while (i < lines.length && /^\s*[-*]\s+/.test(lines[i]!)) {
        const stripped = lines[i]!.replace(/^\s*[-*]\s+/, '');
        const taskMatch = /^\[( |x|X)\]\s+(.*)$/.exec(stripped);
        if (taskMatch) {
          items.push({ checked: taskMatch[1]!.toLowerCase() === 'x', text: taskMatch[2]! });
        } else {
          items.push({ text: stripped });
        }
        i++;
      }
      nodes.push(
        <ul key={`ul-${keyCounter++}`}>
          {items.map((item, idx) => (
            <li key={idx} style={item.checked !== undefined ? { listStyle: 'none' } : undefined}>
              {item.checked !== undefined ? (
                <input
                  type="checkbox"
                  checked={item.checked}
                  readOnly
                  aria-label="Task item"
                  style={{ marginRight: 6, verticalAlign: 'middle' }}
                />
              ) : null}
              {renderInlineMarkdown(item.text)}
            </li>
          ))}
        </ul>,
      );
      continue;
    }

    if (/^\s*\d+\.\s+/.test(line)) {
      const items: string[] = [];
      while (i < lines.length && /^\s*\d+\.\s+/.test(lines[i]!)) {
        items.push(lines[i]!.replace(/^\s*\d+\.\s+/, ''));
        i++;
      }
      nodes.push(
        <ol key={`ol-${keyCounter++}`}>
          {items.map((item, idx) => (
            <li key={idx}>{renderInlineMarkdown(item)}</li>
          ))}
        </ol>,
      );
      continue;
    }

    const paraLines: string[] = [];
    while (
      i < lines.length &&
      lines[i]!.trim() &&
      !/^(#{1,3}\s+|```|---+$|>\s+|\s*[-*]\s+|\s*\d+\.\s+)/.test(lines[i]!)
    ) {
      paraLines.push(lines[i]!);
      i++;
    }
    nodes.push(<p key={`p-${keyCounter++}`}>{renderInlineMarkdown(paraLines.join(' '))}</p>);
  }

  return nodes;
}

export default function TextEditorApp({ sdk }: { sdk: ToolboxSDK }) {
  const initialPath =
    typeof sdk.app.launchArgs?.filePath === 'string' && sdk.app.launchArgs.filePath
      ? sdk.app.launchArgs.filePath
      : '/home/Documents/Welcome.md';

  const [filePath, setFilePath] = useState(initialPath);
  const [content, setContent] = useState('');
  const [savedContent, setSavedContent] = useState('');
  const [viewMode, setViewMode] = useState<ViewMode>('split');
  const [showOutline, setShowOutline] = useState(true);
  const [openPicker, setOpenPicker] = useState(false);
  const [pickerFiles, setPickerFiles] = useState<string[]>([]);
  const [saveAsOpen, setSaveAsOpen] = useState(false);
  const [saveAsPath, setSaveAsPath] = useState(initialPath);
  const [statusMsg, setStatusMsg] = useState<string | null>(null);
  const [autosave, setAutosave] = useState(true);
  const [findOpen, setFindOpen] = useState(false);
  const [findQuery, setFindQuery] = useState('');
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const loadFile = useCallback(
    async (pathToLoad: string) => {
      try {
        const text = await sdk.fs.readText(pathToLoad);
        setFilePath(pathToLoad);
        setContent(text);
        setSavedContent(text);
        setStatusMsg(null);
      } catch {
        setFilePath(pathToLoad);
        setContent('');
        setSavedContent('');
        setStatusMsg(`New file (${pathToLoad})`);
      }
      void sdk.window
        .setTitle(`Text Editor — ${pathToLoad.split('/').pop() || pathToLoad}`)
        .catch(() => {});
    },
    [sdk],
  );

  const handleSave = useCallback(
    async (targetPath = filePath) => {
      await sdk.fs.writeFile(targetPath, content, 'text/markdown; charset=utf-8');
      setFilePath(targetPath);
      setSavedContent(content);
      setStatusMsg('Saved');
      void sdk.window
        .setTitle(`Text Editor — ${targetPath.split('/').pop() || targetPath}`)
        .catch(() => {});
      window.setTimeout(() => setStatusMsg(null), 1500);
    },
    [content, filePath, sdk],
  );

  useEffect(() => {
    if (!autosave || content === savedContent || !filePath) return;
    const timer = window.setTimeout(() => {
      void handleSave(filePath);
    }, 1200);
    return () => window.clearTimeout(timer);
  }, [autosave, content, filePath, handleSave, savedContent]);

  const menuActionRef = useRef<(actionId: string) => void>(() => {});
  menuActionRef.current = (actionId: string) => {
    if (actionId === 'text:new') {
      setFilePath('/home/Documents/Untitled.md');
      setContent('');
      setSavedContent('');
      setStatusMsg('New draft');
    } else if (actionId === 'text:save') {
      void handleSave();
    } else if (actionId === 'text:export') {
      const name = filePath.split('/').pop() || 'document.md';
      downloadTextFile(name, content);
    }
  };

  useEffect(() => {
    void sdk.menus
      .setMenus([
        {
          id: 'file',
          label: 'File',
          items: [
            { id: 'text:new', label: 'New Document' },
            { id: 'text:save', label: 'Save Document', shortcut: 'Ctrl+S' },
            { id: 'text:export', label: 'Export Markdown', separator: true },
          ],
        },
      ])
      .catch(() => {});
    return sdk.menus.onAction((id) => menuActionRef.current(id));
  }, [sdk]);

  useEffect(() => {
    void loadFile(initialPath);
    const offIntent = sdk.intents.onHandle('open-file', async (payload) => {
      const target =
        typeof payload === 'string'
          ? payload
          : payload && typeof payload === 'object' && typeof (payload as { filePath?: unknown }).filePath === 'string'
            ? (payload as { filePath: string }).filePath
            : '';
      if (target) {
        await loadFile(target);
      }
      return { opened: target };
    });
    sdk.lifecycle.ready();
    return () => offIntent();
  }, [initialPath, loadFile, sdk]);

  const dirty = content !== savedContent;

  const headings = useMemo<HeadingItem[]>(() => {
    const out: HeadingItem[] = [];
    for (const line of content.split('\n')) {
      const m = /^(#{1,3})\s+(.+)$/.exec(line);
      if (m) out.push({ level: m[1]!.length, text: m[2]! });
    }
    return out;
  }, [content]);

  const stats = useMemo(() => {
    const trimmed = content.trim();
    const words = trimmed ? trimmed.split(/\s+/).length : 0;
    const lines = content ? content.split('\n').length : 0;
    const readMins = Math.max(1, Math.ceil(words / 200));
    return { words, chars: content.length, lines, readMins };
  }, [content]);

  const openDocumentPicker = async () => {
    const found: string[] = [];
    for (const dir of ['/home/Documents', '/home/Desktop', '/home']) {
      try {
        const entries = await sdk.fs.readdir(dir);
        for (const item of entries) {
          if (item.kind === 'file') found.push(item.path);
        }
      } catch {
        /* ignore missing dir */
      }
    }
    setPickerFiles(found);
    setOpenPicker(true);
  };

  return (
    <div className="tb-app">
      <div className="tb-app-toolbar">
        <Button
          size="sm"
          onClick={() => {
            setFilePath('/home/Documents/Untitled.md');
            setContent('');
            setSavedContent('');
            setStatusMsg('New draft');
          }}
        >
          New
        </Button>
        <Button size="sm" onClick={() => void openDocumentPicker()}>
          Open
        </Button>
        <Button size="sm" variant="primary" onClick={() => void handleSave()}>
          Save
        </Button>
        <Button
          size="sm"
          onClick={() => {
            setSaveAsPath(filePath);
            setSaveAsOpen(true);
          }}
        >
          Save As
        </Button>

        <Button
          size="sm"
          variant={autosave ? 'primary' : 'ghost'}
          aria-pressed={autosave}
          title="Automatically save changes after 1.2s of inactivity"
          onClick={() => setAutosave((v) => !v)}
        >
          {autosave ? 'Autosave On' : 'Autosave Off'}
        </Button>
        <Button size="sm" variant="ghost" onClick={() => setFindOpen((v) => !v)} title="Find (Ctrl+F)">
          <Icon name="search" size={13} />
        </Button>

        <div style={{ marginLeft: 'auto', display: 'flex', alignItems: 'center', gap: 4 }}>
          {(['write', 'split', 'preview'] as const).map((m) => (
            <Button
              key={m}
              size="sm"
              variant={viewMode === m ? 'primary' : 'default'}
              onClick={() => setViewMode(m)}
            >
              {m[0]!.toUpperCase() + m.slice(1)}
            </Button>
          ))}
          <Button size="sm" onClick={() => setShowOutline((v) => !v)}>
            Outline
          </Button>
        </div>
      </div>

      {findOpen ? (
        <div className="tb-app-toolbar" style={{ paddingBlock: 5 }}>
          <Input
            aria-label="Find in document"
            placeholder="Find text..."
            value={findQuery}
            autoFocus
            onChange={(e) => setFindQuery(e.target.value)}
            onKeyDown={(e) => {
              if (e.key === 'Escape') {
                setFindOpen(false);
              } else if (e.key === 'Enter' && findQuery) {
                const ta = textareaRef.current;
                if (!ta) return;
                const lower = content.toLowerCase();
                const needle = findQuery.toLowerCase();
                const start = ta.selectionEnd || 0;
                let idx = lower.indexOf(needle, start);
                if (idx === -1) idx = lower.indexOf(needle, 0);
                if (idx >= 0) {
                  ta.focus();
                  ta.setSelectionRange(idx, idx + findQuery.length);
                }
              }
            }}
            style={{ width: 220, height: 24 }}
          />
          {findQuery ? (
            <Badge>
              {(() => {
                const escaped = findQuery.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
                const count = (content.match(new RegExp(escaped, 'gi')) || []).length;
                return `${count} ${count === 1 ? 'match' : 'matches'}`;
              })()}
            </Badge>
          ) : null}
          <Button size="sm" variant="ghost" onClick={() => setFindOpen(false)}>
            Close
          </Button>
        </div>
      ) : null}

      <div className="tb-app-split">
        {showOutline ? (
          <aside className="tb-app-sidebar" style={{ width: 180 }} aria-label="Document outline">
            <div className="tb-app-section-label">Outline</div>
            {headings.length === 0 ? (
              <div style={{ padding: '6px 8px', color: 'var(--tb-text-muted)', fontSize: 11 }}>
                Add headings with # to build an outline.
              </div>
            ) : (
              <div className="tb-app-list">
                {headings.map((h, i) => (
                  <div
                    key={`${h.text}-${i}`}
                    style={{
                      paddingLeft: 8 + (h.level - 1) * 10,
                      paddingBlock: 3,
                      fontSize: 11.5,
                      color: h.level === 1 ? 'var(--tb-text)' : 'var(--tb-text-secondary)',
                      fontWeight: h.level === 1 ? 600 : 400,
                      overflow: 'hidden',
                      textOverflow: 'ellipsis',
                      whiteSpace: 'nowrap',
                    }}
                  >
                    {h.text}
                  </div>
                ))}
              </div>
            )}
          </aside>
        ) : null}

        <div className="tb-app-main" style={{ flexDirection: 'row' }}>
          {viewMode !== 'preview' ? (
            <textarea
              ref={textareaRef}
              aria-label="Document editor"
              className="tb-code-textarea"
              style={{
                borderRight: viewMode === 'split' ? '1px solid var(--tb-border)' : 'none',
              }}
              value={content}
              onChange={(e) => setContent(e.target.value)}
              onKeyDown={(e) => {
                if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                  e.preventDefault();
                  void handleSave();
                } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
                  e.preventDefault();
                  setFindOpen(true);
                }
              }}
            />
          ) : null}
          {viewMode !== 'write' ? (
            <article className="tb-md-preview" aria-label="Markdown preview">
              {content.trim() ? (
                renderMarkdownBlocks(content)
              ) : (
                <div style={{ color: 'var(--tb-text-muted)' }}>Empty document.</div>
              )}
            </article>
          ) : null}
        </div>
      </div>

      <div className="tb-app-statusbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 8 }}>
          <span>{filePath}</span>
          {dirty ? <Badge tone="warn">Modified</Badge> : <Badge>Saved</Badge>}
          {statusMsg ? <span>{statusMsg}</span> : null}
        </div>
        <div>
          {stats.words} words · {stats.chars} chars · {stats.lines} lines · ~{stats.readMins} min read
        </div>
      </div>

      <Dialog open={openPicker} title="Open Document" onClose={() => setOpenPicker(false)}>
        <div className="tb-app-list">
          {pickerFiles.length === 0 ? (
            <div style={{ color: 'var(--tb-text-muted)' }}>No files found in /home.</div>
          ) : (
            pickerFiles.map((p) => (
              <button
                key={p}
                type="button"
                className="tb-app-list-item"
                onClick={() => {
                  setOpenPicker(false);
                  void loadFile(p);
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <Icon name="text" size={14} />
                  {p}
                </span>
              </button>
            ))
          )}
        </div>
      </Dialog>

      <Dialog
        open={saveAsOpen}
        title="Save Document As"
        onClose={() => setSaveAsOpen(false)}
        footer={
          <>
            <Button onClick={() => setSaveAsOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={() => {
                setSaveAsOpen(false);
                if (saveAsPath.trim()) void handleSave(saveAsPath.trim());
              }}
            >
              Save
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="tb-text-save-as">VFS Path</label>
          <Input
            id="tb-text-save-as"
            value={saveAsPath}
            onChange={(e) => setSaveAsPath(e.target.value)}
          />
        </div>
      </Dialog>
    </div>
  );
}
