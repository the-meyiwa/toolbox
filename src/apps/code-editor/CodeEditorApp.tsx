import { useCallback, useEffect, useMemo, useRef, useState, type MouseEvent } from 'react';
import { Badge, Button, ContextMenu, Dialog, FileTypeIcon, Icon, Input, type ContextMenuItem } from '@design/index';
import { EnvironmentsError, type LinuxCapabilities, type RemoteLinuxEntry } from '@kernel/execution/execution-service';
import type { VfsStat } from '@kernel/vfs/types';
import type { ToolboxSDK } from '@sdk/types';
import { detectLanguage } from '../shared/format';
import { CodeMirrorPane, type CodeMirrorHandle } from './CodeMirrorPane';

type WorkspaceSource = 'local' | 'linux';

interface OpenTab {
  source: WorkspaceSource;
  path: string;
  name: string;
  content: string;
  savedContent: string;
  etag?: string | null;
  conflict?: boolean;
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
  const [bottomTab, setBottomTab] = useState<'output' | 'problems'>('output');
  const [wordWrap, setWordWrap] = useState(false);
  const [tabSize, setTabSize] = useState<2 | 4>(2);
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
      let etag: string | null = null;
      if (fileSource === 'linux' && linux) {
        try {
          const meta = await linux.readRemoteFileWithMeta(filePath);
          if (meta.encoding === 'base64') {
            setRunOutput(`Cannot edit binary remote file "${filePath}" in Code Editor.`);
            setRunExitCode(1);
            return;
          }
          content = meta.content;
          etag = meta.etag;
        } catch (err) {
          setRunOutput(err instanceof Error ? err.message : `Failed to load remote file "${filePath}".`);
          setRunExitCode(1);
          return;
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
        return [...prev, { source: fileSource, path: filePath, name, content, savedContent: content, etag, conflict: false }];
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

  const saveActive = useCallback(async (opts: { forceOverwrite?: boolean } = {}) => {
    if (!activeTab) return;
    const contentToSave = cmHandleRef.current?.getValue() ?? activeTab.content;
    const key = tabKey(activeTab.source, activeTab.path);
    let nextEtag: string | null | undefined = activeTab.etag;

    try {
      if (activeTab.source === 'linux' && linux) {
        const saved = await linux.writeRemoteFile(activeTab.path, contentToSave, 'file', {
          ifMatch: opts.forceOverwrite ? undefined : activeTab.etag ?? undefined,
        });
        nextEtag = saved.etag;
        await refreshLinuxTree(expandedLinuxDirs);
      } else {
        await sdk.fs.writeFile(activeTab.path, contentToSave, 'text/plain; charset=utf-8');
        await refreshTree(expandedDirs);
      }
    } catch (err) {
      if (err instanceof EnvironmentsError && err.code === 'conflict') {
        setTabs((prev) =>
          prev.map((t) => (tabKey(t.source, t.path) === key ? { ...t, conflict: true } : t)),
        );
        setStatusMsg('Conflict: file changed remotely. Unsaved edits preserved.');
        return;
      }
      setStatusMsg(err instanceof Error ? err.message : 'Could not save file.');
      return;
    }

    setTabs((prev) =>
      prev.map((t) =>
        tabKey(t.source, t.path) === key
          ? { ...t, content: contentToSave, savedContent: contentToSave, etag: nextEtag, conflict: false }
          : t,
      ),
    );
    setStatusMsg(`Saved ${activeTab.name}`);
    window.setTimeout(() => setStatusMsg(null), 1400);
  }, [activeTab, expandedDirs, expandedLinuxDirs, linux, refreshLinuxTree, refreshTree, sdk.fs]);

  const reloadActiveRemote = useCallback(async () => {
    if (!activeTab || activeTab.source !== 'linux' || !linux) return;
    const key = tabKey(activeTab.source, activeTab.path);
    try {
      const meta = await linux.readRemoteFileWithMeta(activeTab.path);
      setTabs((prev) =>
        prev.map((t) =>
          tabKey(t.source, t.path) === key
            ? { ...t, content: meta.content, savedContent: meta.content, etag: meta.etag, conflict: false }
            : t,
        ),
      );
      setStatusMsg(`Reloaded ${activeTab.name}`);
      window.setTimeout(() => setStatusMsg(null), 1400);
    } catch (err) {
      setStatusMsg(err instanceof Error ? err.message : 'Could not reload file.');
    }
  }, [activeTab, linux]);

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
        let cmd = '';
        if (lower.endsWith('.py')) cmd = `python3 ${quoted}`;
        else if (lower.endsWith('.js') || lower.endsWith('.mjs') || lower.endsWith('.cjs')) cmd = `node ${quoted}`;
        else if (lower.endsWith('.ts') || lower.endsWith('.mts')) cmd = `npx --yes tsx ${quoted}`;
        else if (lower.endsWith('.sh') || lower.endsWith('.bash')) cmd = `bash ${quoted}`;
        if (!cmd) {
          setRunOutput(`No runner configured for "${activeTab.name}". Open Terminal to run custom commands.`);
          setRunExitCode(1);
          return;
        }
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
        const delim = `__TB_EOF_${Date.now().toString(36)}_${Math.random().toString(36).slice(2, 8)}__`;
        let cmd = '';
        if (lower.endsWith('.py')) {
          cmd = `python3 - <<'${delim}'\n${activeTab.content}\n${delim}`;
        } else if (lower.endsWith('.sh')) {
          cmd = `bash -s <<'${delim}'\n${activeTab.content}\n${delim}`;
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
    const syncLinux = () => {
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
    };
    syncLinux();
    const unsubs: Array<() => void> = [
      linux.environments.subscribeActiveEnvironment(syncLinux),
    ];
    if (sdk.system?.auth) {
      unsubs.push(sdk.system.auth.store.subscribe(syncLinux));
    }
    return () => {
      alive = false;
      for (const u of unsubs) u();
    };
  }, [expandedLinuxDirs, linux, refreshLinuxTree, sdk.system?.auth]);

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
              <FileTypeIcon
                name={node.name}
                kind={node.kind === 'directory' ? 'folder' : 'file'}
                size={15}
              />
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
              <FileTypeIcon
                name={node.name}
                kind={node.kind === 'directory' ? 'folder' : 'file'}
                size={15}
              />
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
                    title={tab.path}
                    aria-selected={key === activeKey}
                    className={`tb-app-tab ${key === activeKey ? 'is-active' : ''}`.trim()}
                    onClick={() => setActiveKey(key)}
                  >
                    <FileTypeIcon name={tab.name} kind="file" size={14} />
                    <span className="tb-truncate" style={{ maxWidth: 160 }}>
                      {tab.name}
                    </span>
                    {tab.source === 'linux' ? <Badge>Linux</Badge> : null}
                    {isDirty ? (
                      <span
                        title="Unsaved changes"
                        aria-label="Unsaved changes"
                        style={{
                          width: 6,
                          height: 6,
                          borderRadius: 99,
                          background: 'var(--tb-text)',
                          flexShrink: 0,
                        }}
                      />
                    ) : null}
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
                      style={{
                        display: 'inline-flex',
                        alignItems: 'center',
                        justifyContent: 'center',
                        marginLeft: 2,
                        opacity: 0.65,
                      }}
                    >
                      <Icon name="close" size={11} />
                    </span>
                  </button>
                );
              })}
            </div>
          ) : null}

          {activeTab ? (
            <div className="tb-code-editor-wrap">
              {activeTab.conflict ? (
                <div
                  role="alert"
                  style={{
                    display: 'flex',
                    alignItems: 'center',
                    justifyContent: 'space-between',
                    gap: 8,
                    padding: '6px 10px',
                    fontSize: 12,
                    borderBottom: '1px solid var(--tb-warning)',
                    background: 'color-mix(in srgb, var(--tb-warning) 12%, var(--tb-surface-primary))',
                  }}
                >
                  <span>This file changed remotely. Your unsaved edits are still intact.</span>
                  <div style={{ display: 'flex', gap: 6 }}>
                    <Button size="sm" variant="primary" onClick={() => void saveActive({ forceOverwrite: true })}>
                      Overwrite
                    </Button>
                    <Button size="sm" onClick={() => void reloadActiveRemote()}>
                      Reload Remote
                    </Button>
                  </div>
                </div>
              ) : null}
              <CodeMirrorPane
                filePath={tabKey(activeTab.source, activeTab.path)}
                value={activeTab.content}
                theme={theme}
                wordWrap={wordWrap}
                tabSize={tabSize}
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
            <div className="tb-app-empty" style={{ gap: 12 }}>
              <Icon name="code" size={26} />
              <div style={{ fontWeight: 600, fontSize: 14, color: 'var(--tb-text)' }}>
                Toolbox Code Editor
              </div>
              <div style={{ maxWidth: 320, fontSize: 12 }}>
                Open a file from the project explorer or create a new file to start coding in Local VFS or Remote Linux.
              </div>
              <div style={{ display: 'flex', gap: 8 }}>
                <Button
                  size="sm"
                  variant="primary"
                  onClick={() => {
                    setNewFilePath(source === 'linux' ? 'app.py' : '/home/Projects/untitled.ts');
                    setNewFileOpen(true);
                  }}
                >
                  New File
                </Button>
                <Button size="sm" onClick={() => void openFile('/home/Documents/Welcome.md', 'local')}>
                  Open Welcome.md
                </Button>
              </div>
            </div>
          )}

          {consoleOpen ? (
            <div className="tb-console" aria-label="Integrated bottom panel">
              {(() => {
                const diagnostics: Array<{ file: string; message: string }> = [];
                if (activeTab) {
                  const lower = activeTab.path.toLowerCase();
                  if (lower.endsWith('.json')) {
                    try {
                      JSON.parse(activeTab.content);
                    } catch (err) {
                      diagnostics.push({
                        file: activeTab.name,
                        message: err instanceof Error ? err.message : 'Invalid JSON syntax',
                      });
                    }
                  } else if (lower.endsWith('.js') || lower.endsWith('.mjs')) {
                    try {
                      // Syntax-only parse check without executing user code
                      new Function(activeTab.content);
                    } catch (err) {
                      diagnostics.push({
                        file: activeTab.name,
                        message: err instanceof Error ? err.message : 'Syntax error',
                      });
                    }
                  }
                }
                return (
                  <>
                    <div
                      style={{
                        display: 'flex',
                        justifyContent: 'space-between',
                        alignItems: 'center',
                        padding: '4px 10px',
                        borderBottom: '1px solid var(--tb-border)',
                        fontSize: 11.5,
                      }}
                    >
                      <div style={{ display: 'flex', alignItems: 'center', gap: 6 }}>
                        <Button
                          size="sm"
                          variant={bottomTab === 'output' ? 'default' : 'ghost'}
                          onClick={() => setBottomTab('output')}
                        >
                          Output
                        </Button>
                        <Button
                          size="sm"
                          variant={bottomTab === 'problems' ? 'default' : 'ghost'}
                          onClick={() => setBottomTab('problems')}
                        >
                          Problems ({diagnostics.length})
                        </Button>
                        {runExitCode !== null && bottomTab === 'output' ? (
                          <Badge tone={runExitCode === 0 ? 'ok' : 'danger'}>exit {runExitCode}</Badge>
                        ) : null}
                      </div>
                      <div style={{ display: 'flex', gap: 4 }}>
                        <Button
                          size="sm"
                          variant="ghost"
                          iconOnly
                          aria-label="Open Terminal"
                          title="Open Terminal"
                          onClick={() => void sdk.system?.launchApp?.('com.toolbox.terminal')}
                        >
                          <Icon name="terminal" size={13} />
                        </Button>
                        <Button
                          size="sm"
                          variant="ghost"
                          iconOnly
                          aria-label="Close panel"
                          title="Close panel"
                          onClick={() => setConsoleOpen(false)}
                        >
                          <Icon name="close" size={13} />
                        </Button>
                      </div>
                    </div>
                    {bottomTab === 'output' ? (
                      <pre
                        className="tb-console-body"
                        style={{ margin: 0, whiteSpace: 'pre-wrap', wordBreak: 'break-word' }}
                      >
                        {runOutput || 'Run a script file to see output here.'}
                      </pre>
                    ) : (
                      <div className="tb-console-body">
                        {diagnostics.length === 0 ? (
                          <span style={{ color: 'var(--tb-text-muted)' }}>
                            No syntax problems detected in active file.
                          </span>
                        ) : (
                          diagnostics.map((d, idx) => (
                            <div
                              key={idx}
                              style={{ display: 'flex', alignItems: 'center', gap: 8, padding: '2px 0' }}
                            >
                              <Badge tone="danger">Error</Badge>
                              <strong style={{ fontSize: 11.5 }}>{d.file}</strong>
                              <span>{d.message}</span>
                            </div>
                          ))
                        )}
                      </div>
                    )}
                  </>
                );
              })()}
            </div>
          ) : null}
        </div>
      </div>

      <div className="tb-app-statusbar">
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, minWidth: 0, overflow: 'hidden' }}>
          {activeTab ? (
            <>
              <span className="tb-truncate" title={activeTab.path}>
                {activeTab.source === 'linux' ? `linux:${activeTab.path}` : activeTab.path}
              </span>
              <Badge>{detectLanguage(activeTab.path)}</Badge>
            </>
          ) : (
            <span>Ready</span>
          )}
        </div>
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, flexShrink: 0 }} className="tb-num">
          <button
            type="button"
            className="tb-status-btn"
            title="Toggle Word Wrap"
            onClick={() => setWordWrap((v) => !v)}
          >
            Wrap: {wordWrap ? 'On' : 'Off'}
          </button>
          <button
            type="button"
            className="tb-status-btn"
            title="Toggle Indentation Size"
            onClick={() => setTabSize((s) => (s === 2 ? 4 : 2))}
          >
            Spaces: {tabSize}
          </button>
          {activeTab ? (
            <span>
              Ln {cursor.line}, Col {cursor.col} ·{' '}
              {activeTab.content === activeTab.savedContent ? 'Saved' : 'Modified'}
            </span>
          ) : (
            <span>UTF-8</span>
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
                try {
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
                } catch (err) {
                  setRunOutput(err instanceof Error ? err.message : 'Failed to create file.');
                  setRunExitCode(1);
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
