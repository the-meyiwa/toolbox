import { useCallback, useEffect, useMemo, useRef, useState } from 'react';
import { Badge, Button, Dialog, Icon, Input } from '@design/index';
import type { VfsStat } from '@kernel/vfs/types';
import type { ToolboxSDK } from '@sdk/types';
import { detectLanguage, iconForVfsNode } from '../shared/format';

interface OpenTab {
  path: string;
  name: string;
  content: string;
  savedContent: string;
}

export default function CodeEditorApp({ sdk }: { sdk: ToolboxSDK }) {
  const initialPath =
    typeof sdk.app.launchArgs?.filePath === 'string' && sdk.app.launchArgs.filePath
      ? sdk.app.launchArgs.filePath
      : null;

  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [treeRoot, setTreeRoot] = useState('/home');
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(
    () => new Set(['/home', '/home/Projects', '/home/Documents']),
  );
  const [dirContents, setDirContents] = useState<Record<string, VfsStat[]>>({});
  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const [activePath, setActivePath] = useState<string | null>(null);
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [newFileOpen, setNewFileOpen] = useState(false);
  const [newFilePath, setNewFilePath] = useState('/home/Projects/main.ts');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const gutterRef = useRef<HTMLDivElement>(null);
  const textareaRef = useRef<HTMLTextAreaElement>(null);

  const refreshTree = useCallback(
    async (dirs: Iterable<string>) => {
      const next: Record<string, VfsStat[]> = {};
      for (const dir of dirs) {
        try {
          next[dir] = await sdk.fs.readdir(dir);
        } catch {
          /* ignore inaccessible dir */
        }
      }
      setDirContents((prev) => ({ ...prev, ...next }));
    },
    [sdk.fs],
  );

  const openFile = useCallback(
    async (filePath: string) => {
      const existing = tabs.find((t) => t.path === filePath);
      if (existing) {
        setActivePath(existing.path);
        return;
      }
      let content = '';
      try {
        content = await sdk.fs.readText(filePath);
      } catch {
        content = '';
      }
      const name = filePath.split('/').pop() || filePath;
      setTabs((prev) => {
        if (prev.some((t) => t.path === filePath)) return prev;
        return [...prev, { path: filePath, name, content, savedContent: content }];
      });
      setActivePath(filePath);
      void sdk.window.setTitle(`Code Editor — ${name}`).catch(() => {});
    },
    [sdk.fs, sdk.window, tabs],
  );

  const saveActive = useCallback(async () => {
    const active = tabs.find((t) => t.path === activePath);
    if (!active) return;
    await sdk.fs.writeFile(active.path, active.content, 'text/plain; charset=utf-8');
    setTabs((prev) =>
      prev.map((t) => (t.path === active.path ? { ...t, savedContent: active.content } : t)),
    );
    setStatusMsg(`Saved ${active.name}`);
    window.setTimeout(() => setStatusMsg(null), 1400);
    await refreshTree(expandedDirs);
  }, [activePath, expandedDirs, refreshTree, sdk.fs, tabs]);

  const menuActionRef = useRef<(actionId: string) => void>(() => {});
  menuActionRef.current = (actionId: string) => {
    if (actionId === 'code:new-file') {
      setNewFilePath('/home/Projects/untitled.ts');
      setNewFileOpen(true);
    } else if (actionId === 'code:save') {
      void saveActive();
    } else if (actionId === 'code:trim') {
      if (!activePath) return;
      setTabs((prev) =>
        prev.map((t) =>
          t.path === activePath
            ? {
                ...t,
                content: t.content
                  .split('\n')
                  .map((line) => line.replace(/[ \t]+$/g, ''))
                  .join('\n'),
              }
            : t,
        ),
      );
      setStatusMsg('Trimmed trailing spaces');
      window.setTimeout(() => setStatusMsg(null), 1400);
    }
  };

  useEffect(() => {
    void sdk.menus
      .setMenus([
        {
          id: 'file',
          label: 'File',
          items: [
            { id: 'code:new-file', label: 'New File' },
            { id: 'code:save', label: 'Save File', shortcut: 'Ctrl+S' },
          ],
        },
        {
          id: 'edit',
          label: 'Edit',
          items: [{ id: 'code:trim', label: 'Format / Trim Trailing Spaces' }],
        },
      ])
      .catch(() => {});
    const offMenu = sdk.menus.onAction((id) => menuActionRef.current(id));
    return () => offMenu();
  }, [sdk]);

  useEffect(() => {
    void refreshTree(expandedDirs);
    if (initialPath) {
      void openFile(initialPath);
    }
    const offIntent = sdk.intents.onHandle('open-file', async (payload) => {
      const target =
        typeof payload === 'string'
          ? payload
          : payload && typeof payload === 'object' && typeof (payload as { filePath?: unknown }).filePath === 'string'
            ? (payload as { filePath: string }).filePath
            : '';
      if (target) await openFile(target);
      return { opened: target };
    });
    const offVfs = sdk.system?.onVfsChange?.(() => {
      void refreshTree(expandedDirs);
    });
    sdk.lifecycle.ready();
    return () => {
      offIntent();
      offVfs?.();
    };
  }, [expandedDirs, initialPath, openFile, refreshTree, sdk]);

  const activeTab = useMemo(
    () => tabs.find((t) => t.path === activePath) || null,
    [activePath, tabs],
  );

  const lineCount = useMemo(() => {
    if (!activeTab) return 1;
    return Math.max(1, activeTab.content.split('\n').length);
  }, [activeTab]);

  const updateCursorFromTarget = (el: HTMLTextAreaElement) => {
    const before = el.value.slice(0, el.selectionStart || 0);
    const lines = before.split('\n');
    setCursor({
      line: lines.length,
      col: (lines[lines.length - 1] || '').length + 1,
    });
  };

  const toggleDir = (dirPath: string) => {
    setExpandedDirs((prev) => {
      const next = new Set(prev);
      if (next.has(dirPath)) next.delete(dirPath);
      else {
        next.add(dirPath);
        void refreshTree([dirPath]);
      }
      return next;
    });
  };

  const renderDirNodes = (dirPath: string, depth: number) => {
    const nodes = dirContents[dirPath] || [];
    return nodes.map((node) => {
      const isExpanded = expandedDirs.has(node.path);
      return (
        <div key={node.path}>
          <button
            type="button"
            className={`tb-app-list-item ${activePath === node.path ? 'is-selected' : ''}`.trim()}
            style={{ paddingLeft: 8 + depth * 12 }}
            onClick={() => {
              if (node.kind === 'directory') toggleDir(node.path);
              else void openFile(node.path);
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, overflow: 'hidden' }}>
              <Icon name={iconForVfsNode(node.name, node.kind)} size={13} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {node.name}
              </span>
            </span>
          </button>
          {node.kind === 'directory' && isExpanded ? renderDirNodes(node.path, depth + 1) : null}
        </div>
      );
    });
  };

  const handleFindNext = () => {
    if (!activeTab || !findText || !textareaRef.current) return;
    const el = textareaRef.current;
    const from = el.selectionEnd || 0;
    let idx = activeTab.content.indexOf(findText, from);
    if (idx < 0) idx = activeTab.content.indexOf(findText, 0);
    if (idx >= 0) {
      el.focus();
      el.setSelectionRange(idx, idx + findText.length);
      updateCursorFromTarget(el);
    }
  };

  const handleReplaceAll = () => {
    if (!activeTab || !findText) return;
    const nextContent = activeTab.content.split(findText).join(replaceText);
    setTabs((prev) =>
      prev.map((t) => (t.path === activeTab.path ? { ...t, content: nextContent } : t)),
    );
  };

  return (
    <div className="tb-app">
      <div className="tb-app-toolbar">
        <Button size="sm" onClick={() => setSidebarOpen((v) => !v)}>
          Files
        </Button>
        <Button
          size="sm"
          onClick={() => {
            setNewFilePath('/home/Projects/untitled.ts');
            setNewFileOpen(true);
          }}
        >
          New File
        </Button>
        <Button size="sm" variant="primary" disabled={!activeTab} onClick={() => void saveActive()}>
          Save
        </Button>
        <Button size="sm" onClick={() => setFindOpen((v) => !v)}>
          Find
        </Button>
        <Button size="sm" onClick={() => void refreshTree(expandedDirs)}>
          Refresh
        </Button>
        {statusMsg ? (
          <span style={{ marginLeft: 'auto' }}>
            <Badge tone="ok">{statusMsg}</Badge>
          </span>
        ) : null}
      </div>

      {findOpen ? (
        <div className="tb-app-toolbar" style={{ paddingBlock: 6 }}>
          <Input
            placeholder="Find..."
            aria-label="Find in file"
            value={findText}
            onChange={(e) => setFindText(e.target.value)}
            style={{ width: 160, height: 24 }}
          />
          <Input
            placeholder="Replace with..."
            aria-label="Replace with"
            value={replaceText}
            onChange={(e) => setReplaceText(e.target.value)}
            style={{ width: 160, height: 24 }}
          />
          <Button size="sm" onClick={handleFindNext}>
            Find Next
          </Button>
          <Button size="sm" onClick={handleReplaceAll}>
            Replace All
          </Button>
        </div>
      ) : null}

      <div className="tb-app-split">
        {sidebarOpen ? (
          <aside className="tb-app-sidebar" aria-label="Workspace file tree">
            <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <span className="tb-app-section-label">Explorer ({treeRoot})</span>
              <Button
                size="sm"
                variant="ghost"
                onClick={() => {
                  const nextRoot = treeRoot === '/home' ? '/home/Projects' : '/home';
                  setTreeRoot(nextRoot);
                  setExpandedDirs((prev) => new Set([...prev, nextRoot]));
                  void refreshTree([nextRoot]);
                }}
              >
                Root
              </Button>
            </div>
            <div className="tb-app-list">{renderDirNodes(treeRoot, 0)}</div>
          </aside>
        ) : null}

        <div className="tb-app-main">
          {tabs.length > 0 ? (
            <div className="tb-app-tabs" role="tablist" aria-label="Open files">
              {tabs.map((tab) => {
                const isDirty = tab.content !== tab.savedContent;
                return (
                  <button
                    key={tab.path}
                    type="button"
                    role="tab"
                    aria-selected={tab.path === activePath}
                    className={`tb-app-tab ${tab.path === activePath ? 'is-active' : ''}`.trim()}
                    onClick={() => setActivePath(tab.path)}
                  >
                    <span>
                      {tab.name}
                      {isDirty ? ' *' : ''}
                    </span>
                    <span
                      role="button"
                      aria-label={`Close ${tab.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setTabs((prev) => {
                          const remaining = prev.filter((t) => t.path !== tab.path);
                          if (activePath === tab.path) {
                            setActivePath(remaining[remaining.length - 1]?.path || null);
                          }
                          return remaining;
                        });
                      }}
                      style={{ marginLeft: 4, opacity: 0.7 }}
                    >
                      x
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}

          {activeTab ? (
            <div className="tb-code-editor-wrap">
              <div ref={gutterRef} className="tb-code-gutter" aria-hidden="true">
                {Array.from({ length: lineCount }, (_, i) => (
                  <div key={i + 1}>{i + 1}</div>
                ))}
              </div>
              <textarea
                ref={textareaRef}
                aria-label="Source code editor"
                className="tb-code-textarea"
                spellCheck={false}
                value={activeTab.content}
                onScroll={(e) => {
                  if (gutterRef.current) {
                    gutterRef.current.scrollTop = e.currentTarget.scrollTop;
                  }
                }}
                onClick={(e) => updateCursorFromTarget(e.currentTarget)}
                onKeyUp={(e) => updateCursorFromTarget(e.currentTarget)}
                onChange={(e) => {
                  const val = e.target.value;
                  updateCursorFromTarget(e.currentTarget);
                  setTabs((prev) =>
                    prev.map((t) => (t.path === activeTab.path ? { ...t, content: val } : t)),
                  );
                }}
                onKeyDown={(e) => {
                  if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 's') {
                    e.preventDefault();
                    void saveActive();
                  } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'f') {
                    e.preventDefault();
                    setFindOpen(true);
                  } else if (e.key === 'Tab') {
                    e.preventDefault();
                    const el = e.currentTarget;
                    const start = el.selectionStart || 0;
                    const end = el.selectionEnd || 0;
                    const updated =
                      activeTab.content.slice(0, start) + '  ' + activeTab.content.slice(end);
                    setTabs((prev) =>
                      prev.map((t) => (t.path === activeTab.path ? { ...t, content: updated } : t)),
                    );
                    window.requestAnimationFrame(() => {
                      el.setSelectionRange(start + 2, start + 2);
                    });
                  }
                }}
              />
            </div>
          ) : (
            <div className="tb-app-empty">
              <Icon name="code" size={24} />
              <div>Select a file from Explorer or create a new file to begin editing.</div>
            </div>
          )}
        </div>
      </div>

      <div className="tb-app-statusbar">
        <div>
          {activeTab ? (
            <>
              <span>{activeTab.path}</span>
              <span style={{ marginLeft: 10 }}>{detectLanguage(activeTab.path)}</span>
            </>
          ) : (
            <span>No file open</span>
          )}
        </div>
        <div>
          {activeTab ? (
            <>
              Ln {cursor.line}, Col {cursor.col} · {activeTab.content.length} chars ·{' '}
              {activeTab.content === activeTab.savedContent ? 'Saved' : 'Modified'}
            </>
          ) : (
            'UTF-8'
          )}
        </div>
      </div>

      <Dialog
        open={newFileOpen}
        title="Create Source File"
        onClose={() => setNewFileOpen(false)}
        footer={
          <>
            <Button onClick={() => setNewFileOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={async () => {
                const target = newFilePath.trim();
                if (!target) return;
                await sdk.fs.writeFile(target, '', 'text/plain; charset=utf-8');
                setNewFileOpen(false);
                await openFile(target);
                await refreshTree(expandedDirs);
              }}
            >
              Create
            </Button>
          </>
        }
      >
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <label htmlFor="tb-code-new-path">File Path</label>
          <Input
            id="tb-code-new-path"
            value={newFilePath}
            onChange={(e) => setNewFilePath(e.target.value)}
          />
        </div>
      </Dialog>
    </div>
  );
}
