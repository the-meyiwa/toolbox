import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { Badge, Button, ContextMenu, Dialog, Icon, Input, type ContextMenuItem } from '@design/index';
import type { LinuxCapabilities, RemoteLinuxEntry } from '@kernel/execution/execution-service';
import type { VfsStat } from '@kernel/vfs/types';
import type { ToolboxSDK } from '@sdk/types';
import { detectLanguage, iconForVfsNode } from '../shared/format';
import { CodeMirrorPane, type CodeMirrorHandle } from './CodeMirrorPane';

type WorkspaceSource = 'local' | 'linux';

interface OpenTab {
  source: WorkspaceSource;
  path: string;
  name: string;
  content: string;
  savedContent: string;
}

export default function CodeEditorApp({ sdk }: { sdk: ToolboxSDK }) {
  const initialSource: WorkspaceSource =
    sdk.app.launchArgs?.source === 'linux' ? 'linux' : 'local';
  const initialPath =
    typeof sdk.app.launchArgs?.filePath === 'string' && sdk.app.launchArgs.filePath
      ? sdk.app.launchArgs.filePath
      : null;

  const execution = sdk.system?.execution;
  const linux = execution?.linux;

  const [source, setSource] = useState<WorkspaceSource>(initialSource);
  const [linuxCaps, setLinuxCaps] = useState<LinuxCapabilities | null>(null);
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [treeRoot, setTreeRoot] = useState('/home');
  const [expandedDirs, setExpandedDirs] = useState<Set<string>>(
    () => new Set(['/home', '/home/Projects', '/home/Documents']),
  );
  const [dirContents, setDirContents] = useState<Record<string, VfsStat[]>>({});

  const [linuxDirContents, setLinuxDirContents] = useState<Record<string, RemoteLinuxEntry[]>>({});
  const [expandedLinuxDirs, setExpandedLinuxDirs] = useState<Set<string>>(() => new Set(['']));

  const [tabs, setTabs] = useState<OpenTab[]>([]);
  const [activeKey, setActiveKey] = useState<string | null>(null);
  const [cursor, setCursor] = useState({ line: 1, col: 1 });
  const [theme, setTheme] = useState<'light' | 'dark'>(() => sdk.theme.get());

  const [findOpen, setFindOpen] = useState(false);
  const [findText, setFindText] = useState('');
  const [replaceText, setReplaceText] = useState('');
  const [newFileOpen, setNewFileOpen] = useState(false);
  const [newFilePath, setNewFilePath] = useState('/home/Projects/main.ts');
  const [statusMsg, setStatusMsg] = useState<string | null>(null);

  const [consoleOpen, setConsoleOpen] = useState(false);
  const [runOutput, setRunOutput] = useState<string>('');
  const [runExitCode, setRunExitCode] = useState<number | null>(null);
  const [running, setRunning] = useState(false);

  const cmHandleRef = useRef<CodeMirrorHandle | null>(null);

  const tabKey = (src: WorkspaceSource, p: string) => `${src}:${p}`;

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

  const refreshLinuxTree = useCallback(
    async (dirs: Iterable<string> = ['']) => {
      if (!linux) return;
      const next: Record<string, RemoteLinuxEntry[]> = {};
      for (const dir of dirs) {
        try {
          next[dir] = await linux.listRemoteFiles(dir);
        } catch {
          /* ignore unreadable linux dir */
        }
      }
      setLinuxDirContents((prev) => ({ ...prev, ...next }));
    },
    [linux],
  );

  const openFile = useCallback(
    async (filePath: string, fileSource: WorkspaceSource = source) => {
      const key = tabKey(fileSource, filePath);
      const existing = tabs.find((t) => tabKey(t.source, t.path) === key);
      if (existing) {
        setActiveKey(key);
        return;
      }
      let content = '';
      if (fileSource === 'linux' && linux) {
        try {
          content = await linux.readRemoteFile(filePath);
        } catch {
          content = '';
        }
      } else {
        try {
          content = await sdk.fs.readText(filePath);
        } catch {
          content = '';
        }
      }
      const name = filePath.split('/').pop() || filePath;
      setTabs((prev) => {
        if (prev.some((t) => tabKey(t.source, t.path) === key)) return prev;
        return [...prev, { source: fileSource, path: filePath, name, content, savedContent: content }];
      });
      setActiveKey(key);
      void sdk.window.setTitle(`Code Editor — ${name}`).catch(() => {});
    },
    [linux, sdk.fs, sdk.window, source, tabs],
  );

  const activeTab = useMemo(
    () => tabs.find((t) => tabKey(t.source, t.path) === activeKey) || null,
    [activeKey, tabs],
  );

  const saveActive = useCallback(async () => {
    if (!activeTab) return;
    const contentToSave = cmHandleRef.current?.getValue() ?? activeTab.content;
    if (activeTab.source === 'linux' && linux) {
      await linux.writeRemoteFile(activeTab.path, contentToSave, 'file');
      await refreshLinuxTree(expandedLinuxDirs);
    } else {
      await sdk.fs.writeFile(activeTab.path, contentToSave, 'text/plain; charset=utf-8');
      await refreshTree(expandedDirs);
    }
    const key = tabKey(activeTab.source, activeTab.path);
    setTabs((prev) =>
      prev.map((t) =>
        tabKey(t.source, t.path) === key
          ? { ...t, content: contentToSave, savedContent: contentToSave }
          : t,
      ),
    );
    setStatusMsg(`Saved ${activeTab.name}`);
    window.setTimeout(() => setStatusMsg(null), 1400);
  }, [activeTab, expandedDirs, expandedLinuxDirs, linux, refreshLinuxTree, refreshTree, sdk.fs]);

  const handleRunFile = useCallback(async () => {
    if (!activeTab || running) return;
    setConsoleOpen(true);
    setRunning(true);
    setRunOutput(`Running ${activeTab.path}...\n`);
    setRunExitCode(null);

    try {
      await saveActive();
      const lower = activeTab.path.toLowerCase();

      if (activeTab.source === 'linux' && linux) {
        const quoted = `'${activeTab.path.replace(/'/g, "'\\''")}'`;
        let cmd = `cat ${quoted}`;
        if (lower.endsWith('.py')) cmd = `python3 ${quoted}`;
        else if (lower.endsWith('.js') || lower.endsWith('.mjs')) cmd = `node ${quoted}`;
        else if (lower.endsWith('.sh')) cmd = `bash ${quoted}`;
        const res = await linux.execWorkspace(cmd);
        const text = [res.stdout, res.stderr].filter(Boolean).join(res.stdout && res.stderr ? '\n' : '');
        setRunOutput(text || `(finished with exit code ${res.exitCode})`);
        setRunExitCode(res.exitCode);
      } else if (execution && (lower.endsWith('.js') || lower.endsWith('.mjs'))) {
        const res = await execution.execute({
          runtime: 'js-worker',
          code: activeTab.content,
          cwd: '/home',
        });
        const text = res.outputs.map((o) => o.text).join('\n');
        setRunOutput(text || `(finished in ${res.durationMs}ms)`);
        setRunExitCode(res.exitCode);
      } else if (linux && linuxCaps?.available && linuxCaps?.authorized) {
        let cmd = '';
        if (lower.endsWith('.py')) {
          cmd = `python3 - <<'__TB_EOF__'\n${activeTab.content}\n__TB_EOF__`;
        } else if (lower.endsWith('.sh')) {
          cmd = `bash -s <<'__TB_EOF__'\n${activeTab.content}\n__TB_EOF__`;
        }
        if (cmd) {
          const res = await linux.execWorkspace(cmd);
          const text = [res.stdout, res.stderr].filter(Boolean).join('\n');
          setRunOutput(text || `(finished with exit code ${res.exitCode})`);
          setRunExitCode(res.exitCode);
        } else {
          setRunOutput('Open a .js, .py, or .sh file to execute.');
          setRunExitCode(1);
        }
      } else {
        setRunOutput('Execution requires a .js file locally or an active Remote Linux session.');
        setRunExitCode(1);
      }
    } catch (err) {
      setRunOutput(err instanceof Error ? err.message : 'Execution failed.');
      setRunExitCode(1);
    } finally {
      setRunning(false);
    }
  }, [activeTab, execution, linux, linuxCaps, running, saveActive]);

  const menuActionRef = useRef<(actionId: string) => void>(() => {});
  menuActionRef.current = (actionId: string) => {
    if (actionId === 'code:new-file') {
      setNewFilePath(source === 'linux' ? 'main.py' : '/home/Projects/untitled.ts');
      setNewFileOpen(true);
    } else if (actionId === 'code:save') {
      void saveActive();
    } else if (actionId === 'code:run') {
      void handleRunFile();
    } else if (actionId === 'code:trim') {
      if (!activeTab) return;
      const key = tabKey(activeTab.source, activeTab.path);
      setTabs((prev) =>
        prev.map((t) =>
          tabKey(t.source, t.path) === key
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
            { id: 'code:run', label: 'Run Active File', separator: true },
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
    const offTheme = sdk.theme.onChange(setTheme);
    return () => {
      offMenu();
      offTheme();
    };
  }, [sdk]);

  useEffect(() => {
    void refreshTree(expandedDirs);
    if (initialPath) {
      void openFile(initialPath, initialSource);
    }
    const offIntent = sdk.intents.onHandle('open-file', async (payload) => {
      const obj = payload && typeof payload === 'object' ? (payload as Record<string, unknown>) : null;
      const target =
        typeof payload === 'string'
          ? payload
          : obj && typeof obj.filePath === 'string'
            ? obj.filePath
            : '';
      const targetSource: WorkspaceSource = obj?.source === 'linux' ? 'linux' : 'local';
      if (target) {
        if (targetSource === 'linux') setSource('linux');
        await openFile(target, targetSource);
      }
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
  }, [expandedDirs, initialPath, initialSource, openFile, refreshTree, sdk]);

  useEffect(() => {
    if (!linux) return;
    let alive = true;
    void (async () => {
      try {
        const caps = await linux.getCapabilities();
        if (!alive) return;
        setLinuxCaps(caps);
        if (caps.available && caps.authorized) {
          await refreshLinuxTree(expandedLinuxDirs);
        }
      } catch {
        /* remote Linux optional */
      }
    })();
    return () => {
      alive = false;
    };
  }, [expandedLinuxDirs, linux, refreshLinuxTree]);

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

  const toggleLinuxDir = (relDir: string) => {
    setExpandedLinuxDirs((prev) => {
      const next = new Set(prev);
      if (next.has(relDir)) next.delete(relDir);
      else {
        next.add(relDir);
        void refreshLinuxTree([relDir]);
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
            className={`tb-app-list-item ${activeKey === tabKey('local', node.path) ? 'is-selected' : ''}`.trim()}
            style={{ paddingLeft: 8 + depth * 12 }}
            onClick={() => {
              if (node.kind === 'directory') toggleDir(node.path);
              else void openFile(node.path, 'local');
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

  const renderLinuxNodes = (relDir: string, depth: number) => {
    const nodes = linuxDirContents[relDir] || [];
    return nodes.map((node) => {
      const isExpanded = expandedLinuxDirs.has(node.path);
      return (
        <div key={node.path}>
          <button
            type="button"
            className={`tb-app-list-item ${activeKey === tabKey('linux', node.path) ? 'is-selected' : ''}`.trim()}
            style={{ paddingLeft: 8 + depth * 12 }}
            onClick={() => {
              if (node.kind === 'directory') toggleLinuxDir(node.path);
              else void openFile(node.path, 'linux');
            }}
          >
            <span style={{ display: 'flex', alignItems: 'center', gap: 6, overflow: 'hidden' }}>
              <Icon name={iconForVfsNode(node.name, node.kind)} size={13} />
              <span style={{ overflow: 'hidden', textOverflow: 'ellipsis', whiteSpace: 'nowrap' }}>
                {node.name}
              </span>
            </span>
          </button>
          {node.kind === 'directory' && isExpanded ? renderLinuxNodes(node.path, depth + 1) : null}
        </div>
      );
    });
  };

  const handleFindNext = () => {
    cmHandleRef.current?.findNext(findText);
  };

  const handleReplaceAll = () => {
    cmHandleRef.current?.replaceAll(findText, replaceText);
  };

  const linuxReady = Boolean(linuxCaps?.available && linuxCaps?.authorized);
  const [ctxMenu, setCtxMenu] = useState<{ open: boolean; x: number; y: number; items: ContextMenuItem[] }>({
    open: false,
    x: 0,
    y: 0,
    items: [],
  });

  const openEditorContextMenu = (e: MouseEvent) => {
    e.preventDefault();
    setCtxMenu({
      open: true,
      x: e.clientX,
      y: e.clientY,
      items: [
        {
          id: 'ce-new',
          label: 'New File',
          icon: 'plus',
          onSelect: () => {
            setNewFilePath(source === 'linux' ? 'app.py' : '/home/Projects/untitled.ts');
            setNewFileOpen(true);
          },
        },
        {
          id: 'ce-save',
          label: 'Save File',
          icon: 'save',
          disabled: !activeTab,
          onSelect: () => void saveActive(),
        },
        {
          id: 'ce-run',
          label: 'Run Active File',
          icon: 'play',
          disabled: !activeTab || running,
          onSelect: () => void handleRunFile(),
        },
        {
          id: 'ce-find',
          label: 'Find & Replace',
          icon: 'search',
          dividerBefore: true,
          onSelect: () => setFindOpen((v) => !v),
        },
        {
          id: 'ce-output',
          label: consoleOpen ? 'Hide Output Drawer' : 'Show Output Drawer',
          icon: 'terminal',
          onSelect: () => setConsoleOpen((v) => !v),
        },
        {
          id: 'ce-sidebar',
          label: sidebarOpen ? 'Hide Files Sidebar' : 'Show Files Sidebar',
          icon: 'sidebar',
          onSelect: () => setSidebarOpen((v) => !v),
        },
        {
          id: 'ce-refresh',
          label: 'Refresh File Tree',
          icon: 'refresh',
          dividerBefore: true,
          onSelect: () => {
            if (source === 'linux') void refreshLinuxTree(expandedLinuxDirs);
            else void refreshTree(expandedDirs);
          },
        },
      ],
    });
  };

  return (
    <div className="tb-app" onContextMenu={openEditorContextMenu}>
      <div className="tb-app-toolbar">
        <Button
          size="sm"
          variant={sidebarOpen ? 'default' : 'ghost'}
          iconOnly
          aria-label="Toggle Files"
          title="Toggle Files Sidebar"
          onClick={() => setSidebarOpen((v) => !v)}
        >
          <Icon name="sidebar" size={14} />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          iconOnly
          aria-label="New File"
          title="New File"
          onClick={() => {
            setNewFilePath(source === 'linux' ? 'app.py' : '/home/Projects/untitled.ts');
            setNewFileOpen(true);
          }}
        >
          <Icon name="plus" size={14} />
        </Button>
        <Button
          size="sm"
          variant="primary"
          iconOnly
          aria-label="Save"
          title="Save (Ctrl+S)"
          disabled={!activeTab}
          onClick={() => void saveActive()}
        >
          <Icon name="save" size={14} />
        </Button>
        <Button
          size="sm"
          variant="ghost"
          iconOnly
          aria-label={running ? 'Running' : 'Run'}
          title={running ? 'Running...' : 'Run Active File'}
          disabled={!activeTab || running}
          onClick={() => void handleRunFile()}
        >
          <Icon name="play" size={13} />
        </Button>
        <Button
          size="sm"
          variant={findOpen ? 'default' : 'ghost'}
          iconOnly
          aria-label="Find"
          title="Find & Replace (Ctrl+F)"
          onClick={() => setFindOpen((v) => !v)}
        >
          <Icon name="search" size={14} />
        </Button>
        <Button
          size="sm"
          variant={consoleOpen ? 'default' : 'ghost'}
          iconOnly
          aria-label="Output"
          title="Toggle Execution Output"
          onClick={() => setConsoleOpen((v) => !v)}
        >
          <Icon name="terminal" size={14} />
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
            {linuxReady ? (
              <div style={{ display: 'flex', gap: 4, marginBottom: 6 }}>
                <Button
                  size="sm"
                  variant={source === 'local' ? 'primary' : 'default'}
                  onClick={() => setSource('local')}
                  style={{ flex: 1 }}
                >
                  Local VFS
                </Button>
                <Button
                  size="sm"
                  variant={source === 'linux' ? 'primary' : 'default'}
                  onClick={() => {
                    setSource('linux');
                    void refreshLinuxTree(['']);
                  }}
                  style={{ flex: 1 }}
                >
                  Linux
                </Button>
              </div>
            ) : null}

            {source === 'local' ? (
              <>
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
              </>
            ) : (
              <>
                <div className="tb-app-section-label">Linux Workspace</div>
                <div className="tb-app-list">{renderLinuxNodes('', 0)}</div>
              </>
            )}
          </aside>
        ) : null}

        <div className="tb-app-main">
          {tabs.length > 0 ? (
            <div className="tb-app-tabs" role="tablist" aria-label="Open files">
              {tabs.map((tab) => {
                const key = tabKey(tab.source, tab.path);
                const isDirty = tab.content !== tab.savedContent;
                return (
                  <button
                    key={key}
                    type="button"
                    role="tab"
                    aria-selected={key === activeKey}
                    className={`tb-app-tab ${key === activeKey ? 'is-active' : ''}`.trim()}
                    onClick={() => setActiveKey(key)}
                  >
                    <span>
                      {tab.name}
                      {tab.source === 'linux' ? ' [Linux]' : ''}
                      {isDirty ? ' *' : ''}
                    </span>
                    <span
                      role="button"
                      aria-label={`Close ${tab.name}`}
                      onClick={(e) => {
                        e.stopPropagation();
                        setTabs((prev) => {
                          const remaining = prev.filter((t) => tabKey(t.source, t.path) !== key);
                          if (activeKey === key) {
                            const last = remaining[remaining.length - 1];
                            setActiveKey(last ? tabKey(last.source, last.path) : null);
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
              <CodeMirrorPane
                filePath={tabKey(activeTab.source, activeTab.path)}
                value={activeTab.content}
                theme={theme}
                onCursorChange={setCursor}
                onSave={() => void saveActive()}
                onOpenFind={() => setFindOpen(true)}
                onChange={(val) => {
                  const key = tabKey(activeTab.source, activeTab.path);
                  setTabs((prev) =>
                    prev.map((t) => (tabKey(t.source, t.path) === key ? { ...t, content: val } : t)),
                  );
                }}
                editorRef={(handle) => {
                  cmHandleRef.current = handle;
                }}
              />
            </div>
          ) : (
            <div className="tb-app-empty">
              <Icon name="code" size={24} />
              <div>Select a file from Explorer or create a new file to begin editing.</div>
            </div>
          )}

          {consoleOpen ? (
            <div className="tb-console" aria-label="Integrated execution output">
              <div
                style={{
                  display: 'flex',
                  justifyContent: 'space-between',
                  alignItems: 'center',
                  padding: '4px 10px',
                  borderBottom: '1px solid var(--tb-border)',
                  fontSize: 11.5,
                  fontWeight: 600,
                }}
              >
                <span style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                  <span>Execution Output</span>
                  {runExitCode !== null ? (
                    <Badge tone={runExitCode === 0 ? 'ok' : 'danger'}>exit {runExitCode}</Badge>
                  ) : null}
                </span>
                <div style={{ display: 'flex', gap: 4 }}>
                  <Button
                    size="sm"
                    variant="ghost"
                    onClick={() => void sdk.system?.launchApp?.('com.toolbox.terminal')}
                  >
                    Open Terminal
                  </Button>
                  <Button size="sm" variant="ghost" onClick={() => setConsoleOpen(false)}>
                    Close
                  </Button>
                </div>
              </div>
              <pre
                className="tb-console-body"
                style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
              >
                {runOutput || 'Run a script file to see output here.'}
              </pre>
            </div>
          ) : null}
        </div>
      </div>

      <div className="tb-app-statusbar">
        <div>
          {activeTab ? (
            <>
              <span>
                {activeTab.source === 'linux' ? `linux:${activeTab.path}` : activeTab.path}
              </span>
              <span style={{ marginLeft: 10 }}>{detectLanguage(activeTab.path)}</span>
            </>
          ) : (
            <span>No file open</span>
          )}
        </div>
        <div className="tb-num">
          {activeTab ? (
            <>
              Ln {cursor.line}, Col {cursor.col} · {activeTab.content.length} chars ·{' '}
              {activeTab.content === activeTab.savedContent ? 'Saved' : 'Modified'}
            </>
          ) : (
            'UTF-8 · CodeMirror 6'
          )}
        </div>
      </div>

      <Dialog
        open={newFileOpen}
        title={source === 'linux' ? 'Create Remote Linux File' : 'Create Source File'}
        onClose={() => setNewFileOpen(false)}
        footer={
          <>
            <Button onClick={() => setNewFileOpen(false)}>Cancel</Button>
            <Button
              variant="primary"
              onClick={async () => {
                const target = newFilePath.trim();
                if (!target) return;
                if (source === 'linux' && linux) {
                  await linux.writeRemoteFile(target, '', 'file');
                  setNewFileOpen(false);
                  await openFile(target, 'linux');
                  await refreshLinuxTree(expandedLinuxDirs);
                } else {
                  await sdk.fs.writeFile(target, '', 'text/plain; charset=utf-8');
                  setNewFileOpen(false);
                  await openFile(target, 'local');
                  await refreshTree(expandedDirs);
                }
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

      <ContextMenu
        open={ctxMenu.open}
        x={ctxMenu.x}
        y={ctxMenu.y}
        items={ctxMenu.items}
        onClose={() => setCtxMenu((prev) => ({ ...prev, open: false }))}
      />
    </div>
  );
}
