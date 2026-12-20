import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Button, Icon } from '@design/index';
import {
  createSampleWasmAddModule,
  type LinuxCapabilities,
  type LinuxSessionInfo,
} from '@kernel/execution/execution-service';
import { joinPath, normalizePath } from '@kernel/vfs/path';
import { SYSTEM_APP_MANIFESTS } from '@runtime/system-manifests';
import type { ToolboxSDK } from '@sdk/types';
import { evaluateExpression } from '../calculator/evaluator';
import { formatBytes } from '../shared/format';
import { LinuxTerminalPane } from './LinuxTerminalPane';

interface TerminalLine {
  id: number;
  text: string;
  tone?: 'normal' | 'muted' | 'error';
}

interface TerminalSession {
  id: string;
  title: string;
  cwd: string;
  input: string;
  history: string[];
  histIndex: number;
  env: Record<string, string>;
  lines: TerminalLine[];
}

function tokenizeArgs(line: string): { args: string[]; redirect?: { mode: 'overwrite' | 'append'; file: string } } {
  const tokens: string[] = [];
  let cur = '';
  let quote: '"' | "'" | null = null;
  let hasToken = false;

  for (let i = 0; i < line.length; i++) {
    const ch = line[i]!;
    if (quote) {
      if (ch === quote) {
        quote = null;
      } else {
        cur += ch;
      }
      hasToken = true;
      continue;
    }
    if (ch === '"' || ch === "'") {
      quote = ch;
      hasToken = true;
      continue;
    }
    if (/\s/.test(ch)) {
      if (hasToken) {
        tokens.push(cur);
        cur = '';
        hasToken = false;
      }
      continue;
    }
    if (ch === '>' && !hasToken) {
      if (line[i + 1] === '>') {
        tokens.push('>>');
        i++;
      } else {
        tokens.push('>');
      }
      continue;
    }
    cur += ch;
    hasToken = true;
  }
  if (hasToken) tokens.push(cur);

  const redirIdx = tokens.findIndex((t) => t === '>' || t === '>>');
  if (redirIdx >= 0 && tokens[redirIdx + 1]) {
    const mode = tokens[redirIdx] === '>>' ? 'append' : 'overwrite';
    const file = tokens[redirIdx + 1]!;
    return { args: tokens.slice(0, redirIdx), redirect: { mode, file } };
  }
  return { args: tokens };
}

function resolveVfsPath(cwd: string, raw: string): string {
  if (!raw || raw === '.') return cwd;
  if (raw === '~') return '/home';
  if (raw.startsWith('~/')) return normalizePath(`/home/${raw.slice(2)}`);
  const combined = raw.startsWith('/') ? raw : joinPath(cwd, raw);
  const segments: string[] = [];
  for (const part of combined.split('/')) {
    if (!part || part === '.') continue;
    if (part === '..') segments.pop();
    else segments.push(part);
  }
  return `/${segments.join('/')}`;
}

export default function TerminalApp({ sdk }: { sdk: ToolboxSDK }) {
  const vfs = sdk.system?.vfsRoot;
  const execution = sdk.system?.execution;
  const linux = execution?.linux;
  const rawLaunchCwd =
    typeof sdk.app.launchArgs?.cwd === 'string' && sdk.app.launchArgs.cwd
      ? sdk.app.launchArgs.cwd
      : '';
  const initialLinuxCwd = rawLaunchCwd.startsWith('linux:/')
    ? rawLaunchCwd.slice('linux:/'.length).replace(/^\/+/, '')
    : null;
  const initialCwd =
    rawLaunchCwd && !rawLaunchCwd.startsWith('linux:/') ? rawLaunchCwd : '/home';

  const nextLineId = useRef(2);
  const nextTabNum = useRef(2);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const createSession = (num: number, startCwd = '/home'): TerminalSession => ({
    id: `term-${num}`,
    title: `Shell ${num}`,
    cwd: startCwd,
    input: '',
    history: [],
    histIndex: -1,
    env: { HOME: '/home', USER: 'user', SHELL: 'toolbox-sh' },
    lines: [
      {
        id: nextLineId.current++,
        text: 'Local Sandbox Shell (VFS · JS Worker · Wasm) — Type "help" for built-in commands.',
        tone: 'muted',
      },
    ],
  });

  const [sessions, setSessions] = useState<TerminalSession[]>(() => [createSession(1, initialCwd)]);
  const [activeSessionId, setActiveSessionId] = useState<string>('term-1');

  const [linuxCaps, setLinuxCaps] = useState<LinuxCapabilities | null>(null);
  const [linuxSessions, setLinuxSessions] = useState<Array<LinuxSessionInfo & { envId?: string }>>([]);
  const [activeKind, setActiveKind] = useState<'linux' | 'local'>('local');
  const [activeLinuxId, setActiveLinuxId] = useState<string | null>(null);
  const [linuxNotice, setLinuxNotice] = useState<string | null>(null);
  const [spawningLinux, setSpawningLinux] = useState(false);

  const activeSession = sessions.find((s) => s.id === activeSessionId) || sessions[0]!;

  const updateSession = (sessionId: string, updater: (prev: TerminalSession) => TerminalSession) => {
    setSessions((prev) => prev.map((s) => (s.id === sessionId ? updater(s) : s)));
  };

  const appendLines = (
    sessionId: string,
    items: Array<{ text: string; tone?: TerminalLine['tone'] }>,
  ) => {
    updateSession(sessionId, (s) => ({
      ...s,
      lines: [
        ...s.lines.slice(-400),
        ...items.map((item) => ({ id: nextLineId.current++, text: item.text, tone: item.tone })),
      ],
    }));
  };

  const openNewLinuxSession = useCallback(async (relCwd?: string) => {
    if (!linux || spawningLinux) return;
    setSpawningLinux(true);
    setLinuxNotice(null);
    try {
      const envId = linux.environments.getActiveEnvironmentId() || undefined;
      const created = await linux.createSession({
        name: `Linux ${linuxSessions.length + 1}`,
        ...(relCwd ? { cwd: relCwd } : {}),
        envId,
      });
      const resolvedEnvId = linux.environments.getActiveEnvironmentId() || envId;
      setLinuxSessions((prev) => [...prev, { ...created, envId: resolvedEnvId }]);
      setActiveLinuxId(created.id);
      setActiveKind('linux');
    } catch (err) {
      setLinuxNotice(err instanceof Error ? err.message : 'Unable to create remote Linux session.');
    } finally {
      setSpawningLinux(false);
    }
  }, [linux, linuxSessions.length, spawningLinux]);

  const terminateLinuxSession = useCallback(
    async (sessionId: string) => {
      if (!linux) return;
      const target = linuxSessions.find((s) => s.id === sessionId);
      try {
        await linux.terminateSession(sessionId, target?.envId);
      } catch {
        /* ignore if already closed */
      }
      setLinuxSessions((prev) => {
        const remaining = prev.filter((s) => s.id !== sessionId);
        if (activeLinuxId === sessionId) {
          if (remaining[0]) {
            setActiveLinuxId(remaining[0].id);
          } else {
            setActiveLinuxId(null);
            setActiveKind('local');
          }
        }
        return remaining;
      });
    },
    [activeLinuxId, linux, linuxSessions],
  );

  const menuActionRef = useRef<(actionId: string) => void>(() => {});
  menuActionRef.current = (actionId: string) => {
    if (actionId === 'term:new-linux') {
      void openNewLinuxSession();
    } else if (actionId === 'term:new-tab') {
      const num = nextTabNum.current++;
      const next = createSession(num, activeSession.cwd);
      setSessions((prev) => [...prev, next]);
      setActiveSessionId(next.id);
      setActiveKind('local');
      window.setTimeout(() => inputRef.current?.focus(), 0);
    } else if (actionId === 'term:clear') {
      if (activeKind === 'local') {
        updateSession(activeSession.id, (s) => ({ ...s, lines: [] }));
      }
    }
  };

  useEffect(() => {
    void sdk.menus
      .setMenus([
        {
          id: 'session',
          label: 'Session',
          items: [
            { id: 'term:new-linux', label: 'New Remote Linux Shell' },
            { id: 'term:new-tab', label: 'New Local Sandbox Tab' },
            { id: 'term:clear', label: 'Clear Local Output', shortcut: 'Ctrl+L', separator: true },
          ],
        },
      ])
      .catch(() => {});
    const offMenu = sdk.menus.onAction((id) => menuActionRef.current(id));
    sdk.lifecycle.ready();
    return () => offMenu();
  }, [sdk]);

  const [linuxSyncTick, setLinuxSyncTick] = useState(0);

  useEffect(() => {
    const unsubs: Array<() => void> = [];
    if (linux) {
      unsubs.push(
        linux.environments.subscribeActiveEnvironment(() => {
          setLinuxSyncTick((n) => n + 1);
        }),
      );
    }
    if (sdk.system?.auth) {
      unsubs.push(
        sdk.system.auth.store.subscribe(() => {
          setLinuxSyncTick((n) => n + 1);
        }),
      );
    }
    return () => {
      for (const u of unsubs) u();
    };
  }, [linux, sdk.system?.auth]);

  useEffect(() => {
    if (!linux) return;
    let alive = true;
    void (async () => {
      try {
        const caps = await linux.getCapabilities();
        if (!alive) return;
        setLinuxCaps(caps);
        if (caps.available && caps.authorized) {
          const envId = linux.environments.getActiveEnvironmentId() || undefined;
          const existing = await linux.listSessions(envId);
          if (!alive) return;
          const resolvedEnvId = linux.environments.getActiveEnvironmentId() || envId;
          const running = existing
            .filter((s) => s.status === 'running')
            .map((s) => ({ ...s, envId: resolvedEnvId }));
          if (initialLinuxCwd !== null && linuxSyncTick === 0) {
            const opened = await linux.createSession({
              name: initialLinuxCwd ? `Linux (${initialLinuxCwd.split('/').pop()})` : 'Linux 1',
              cwd: initialLinuxCwd,
              envId: resolvedEnvId,
            });
            if (!alive) return;
            const tagged = { ...opened, envId: resolvedEnvId };
            setLinuxSessions([...running, tagged]);
            setActiveLinuxId(tagged.id);
            setActiveKind('linux');
          } else if (running.length > 0) {
            setLinuxSessions(running);
            setActiveLinuxId(running[0]!.id);
            setActiveKind('linux');
          } else {
            const first = await linux.createSession({ name: 'Linux 1', envId: resolvedEnvId });
            if (!alive) return;
            setLinuxSessions([{ ...first, envId: resolvedEnvId }]);
            setActiveLinuxId(first.id);
            setActiveKind('linux');
          }
        }
      } catch {
        /* stay in local sandbox shell if remote Linux backend is unreachable */
      }
    })();
    return () => {
      alive = false;
    };
  }, [initialLinuxCwd, linux, linuxSyncTick]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ block: 'end' });
  }, [activeSession.lines, activeSessionId]);

  const execCommand = async (session: TerminalSession, rawLine: string) => {
    const trimmed = rawLine.trim();
    const sessionCwd = session.cwd;
    appendLines(session.id, [{ text: `user@toolbox:${sessionCwd}$ ${rawLine}`, tone: 'muted' }]);
    if (!trimmed) return;

    updateSession(session.id, (s) => ({
      ...s,
      history: [trimmed, ...s.history].slice(0, 100),
      histIndex: -1,
    }));

    const { args, redirect } = tokenizeArgs(trimmed);
    const cmd = (args[0] || '').toLowerCase();
    const rest = args.slice(1);
    const outBuffer: Array<{ text: string; tone?: TerminalLine['tone'] }> = [];
    const print = (text: string, tone: TerminalLine['tone'] = 'normal') => {
      outBuffer.push({ text, tone });
    };

    try {
      switch (cmd) {
        case 'help':
          print(
            [
              'Built-in commands:',
              '  pwd, ls [-l] [path], cd [path], tree [path], find [path] [pattern]',
              '  cat <file>, touch <file>, mkdir [-p] <dir>, rm [-r] <path>, mv <src> <dst>, cp <src> <dst>',
              '  echo <text> [> file], stat <path>, calc <expr>, env, export KEY=VAL, history',
              '  runtimes, node -e "<code>" | node <file.js>, js <code>',
              '  wasm --demo [a] [b] | wasm <file.wasm> [export] [args...], run <file.js|file.wasm>',
              '  apps, open <appId|alias|filePath>, ps, kill <instanceId>',
              '  whoami, date, clear',
            ].join('\n'),
          );
          break;

        case 'clear':
          updateSession(session.id, (s) => ({ ...s, lines: [] }));
          return;

        case 'pwd':
          print(sessionCwd);
          break;

        case 'whoami':
          print('user (toolbox-desktop)');
          break;

        case 'date':
          print(new Date().toString());
          break;

        case 'env':
          for (const [k, v] of Object.entries(session.env).sort(([a], [b]) => a.localeCompare(b))) {
            print(`${k}=${v}`);
          }
          break;

        case 'export': {
          const assignment = rest.join(' ');
          const eq = assignment.indexOf('=');
          if (eq <= 0) throw new Error('Usage: export KEY=VALUE');
          const key = assignment.slice(0, eq).trim();
          const val = assignment.slice(eq + 1);
          updateSession(session.id, (s) => ({
            ...s,
            env: { ...s.env, [key]: val },
          }));
          break;
        }

        case 'history':
          if (session.history.length === 0) {
            print('(no command history)', 'muted');
          } else {
            const ordered = [...session.history].reverse();
            ordered.forEach((h, i) => print(`${String(i + 1).padStart(3)}  ${h}`));
          }
          break;

        case 'runtimes': {
          if (!execution) {
            print('Kernel execution service unavailable.', 'error');
            break;
          }
          for (const prov of execution.listProviders()) {
            print(`${prov.id.padEnd(12)} ${prov.available ? 'ready' : 'unavailable'}  ${prov.label}`);
          }
          break;
        }

        case 'js':
        case 'node': {
          if (!execution) throw new Error('Execution runtime unavailable.');
          let code = '';
          let runArgs: string[] = [];
          if (cmd === 'js') {
            code = rest.join(' ');
          } else if (rest[0] === '-e') {
            code = rest.slice(1).join(' ');
          } else if (rest[0]) {
            if (!vfs) throw new Error('VFS unavailable.');
            const target = resolveVfsPath(sessionCwd, rest[0]);
            code = await vfs.readText(target);
            runArgs = rest.slice(1);
          }
          if (!code.trim()) throw new Error('Usage: node -e "<code>" | node <file.js> | js <code>');
          const res = await execution.execute({
            runtime: 'js-worker',
            code,
            cwd: sessionCwd,
            args: runArgs,
            env: session.env,
          });
          for (const chunk of res.outputs) {
            print(chunk.text, chunk.stream === 'stderr' ? 'error' : 'normal');
          }
          if (res.exitCode !== 0) {
            print(`[exit ${res.exitCode}]`, 'error');
          }
          break;
        }

        case 'wasm': {
          if (!execution) throw new Error('Execution runtime unavailable.');
          let binary: Uint8Array;
          let entryExport: string | undefined;
          let runArgs: string[] = [];
          if (rest[0] === '--demo') {
            binary = createSampleWasmAddModule();
            entryExport = 'add';
            runArgs = [rest[1] ?? '19', rest[2] ?? '23'];
          } else if (rest[0]) {
            if (!vfs) throw new Error('VFS unavailable.');
            const target = resolveVfsPath(sessionCwd, rest[0]);
            binary = await vfs.readFile(target);
            entryExport = rest[1] && !/^-?\d+(\.\d+)?$/.test(rest[1]) ? rest[1] : undefined;
            runArgs = entryExport ? rest.slice(2) : rest.slice(1);
          } else {
            throw new Error('Usage: wasm --demo [a] [b] | wasm <file.wasm> [exportName] [args...]');
          }
          const res = await execution.execute({
            runtime: 'wasm',
            code: '',
            binary,
            entryExport,
            cwd: sessionCwd,
            args: runArgs,
          });
          for (const chunk of res.outputs) {
            print(chunk.text, chunk.stream === 'stderr' ? 'error' : 'normal');
          }
          if (res.exitCode !== 0) {
            print(`[exit ${res.exitCode}]`, 'error');
          }
          break;
        }

        case 'run': {
          if (!execution) throw new Error('Execution runtime unavailable.');
          if (!vfs) throw new Error('VFS unavailable.');
          const fileArg = rest[0];
          if (!fileArg) throw new Error('Usage: run <file.js|file.wasm> [args...]');
          const resolved = resolveVfsPath(sessionCwd, fileArg);
          if (resolved.endsWith('.wasm')) {
            const binary = await vfs.readFile(resolved);
            const res = await execution.execute({
              runtime: 'wasm',
              code: '',
              binary,
              cwd: sessionCwd,
              args: rest.slice(1),
            });
            for (const chunk of res.outputs) {
              print(chunk.text, chunk.stream === 'stderr' ? 'error' : 'normal');
            }
          } else if (/\.(js|mjs)$/i.test(resolved)) {
            const code = await vfs.readText(resolved);
            const res = await execution.execute({
              runtime: 'js-worker',
              code,
              cwd: sessionCwd,
              args: rest.slice(1),
              env: session.env,
            });
            for (const chunk of res.outputs) {
              print(chunk.text, chunk.stream === 'stderr' ? 'error' : 'normal');
            }
          } else {
            throw new Error(`Unsupported executable file: ${resolved}. Use .js, .mjs, or .wasm.`);
          }
          break;
        }

        case 'cd': {
          const target = resolveVfsPath(sessionCwd, rest[0] || '/home');
          if (!vfs) throw new Error('VFS unavailable.');
          const stat = await vfs.stat(target);
          if (stat.kind !== 'directory') throw new Error(`Not a directory: ${target}`);
          updateSession(session.id, (s) => ({ ...s, cwd: target }));
          break;
        }

        case 'ls': {
          if (!vfs) throw new Error('VFS unavailable.');
          const long = rest.includes('-l') || rest.includes('-la');
          const pathArg = rest.find((a) => !a.startsWith('-')) || '.';
          const target = resolveVfsPath(sessionCwd, pathArg);
          const stat = await vfs.stat(target);
          if (stat.kind === 'file') {
            print(long ? `file  ${formatBytes(stat.size).padStart(8)}  ${stat.name}` : stat.name);
          } else {
            const list = await vfs.readdir(target);
            if (list.length === 0) {
              print('(empty)', 'muted');
            } else if (long) {
              for (const item of list) {
                const typeCol = item.kind === 'directory' ? 'dir ' : 'file';
                const sizeCol = item.kind === 'directory' ? '      --' : formatBytes(item.size).padStart(8);
                print(`${typeCol}  ${sizeCol}  ${item.name}${item.kind === 'directory' ? '/' : ''}`);
              }
            } else {
              print(list.map((i) => (i.kind === 'directory' ? `${i.name}/` : i.name)).join('  '));
            }
          }
          break;
        }

        case 'cat': {
          if (!vfs) throw new Error('VFS unavailable.');
          if (!rest[0]) throw new Error('Usage: cat <file>');
          const target = resolveVfsPath(sessionCwd, rest[0]);
          print(await vfs.readText(target));
          break;
        }

        case 'touch': {
          if (!vfs) throw new Error('VFS unavailable.');
          if (!rest[0]) throw new Error('Usage: touch <file>');
          const target = resolveVfsPath(sessionCwd, rest[0]);
          if (!(await vfs.exists(target))) {
            await vfs.writeFile(target, '', 'text/plain; charset=utf-8');
          }
          break;
        }

        case 'mkdir': {
          if (!vfs) throw new Error('VFS unavailable.');
          const recursive = rest.includes('-p');
          const dirArg = rest.find((a) => a !== '-p');
          if (!dirArg) throw new Error('Usage: mkdir [-p] <dir>');
          await vfs.mkdir(resolveVfsPath(sessionCwd, dirArg), { recursive });
          break;
        }

        case 'rm': {
          if (!vfs) throw new Error('VFS unavailable.');
          const recursive = rest.includes('-r') || rest.includes('-rf');
          const targetArg = rest.find((a) => !a.startsWith('-'));
          if (!targetArg) throw new Error('Usage: rm [-r] <path>');
          await vfs.delete(resolveVfsPath(sessionCwd, targetArg), { recursive });
          break;
        }

        case 'mv': {
          if (!vfs) throw new Error('VFS unavailable.');
          if (!rest[0] || !rest[1]) throw new Error('Usage: mv <src> <dst>');
          await vfs.rename(resolveVfsPath(sessionCwd, rest[0]), resolveVfsPath(sessionCwd, rest[1]));
          break;
        }

        case 'cp': {
          if (!vfs) throw new Error('VFS unavailable.');
          if (!rest[0] || !rest[1]) throw new Error('Usage: cp <src> <dst>');
          await vfs.copy(resolveVfsPath(sessionCwd, rest[0]), resolveVfsPath(sessionCwd, rest[1]));
          break;
        }

        case 'stat': {
          if (!vfs) throw new Error('VFS unavailable.');
          if (!rest[0]) throw new Error('Usage: stat <path>');
          const s = await vfs.stat(resolveVfsPath(sessionCwd, rest[0]));
          print(
            `Path: ${s.path}\nKind: ${s.kind}\nMIME: ${s.mimeType}\nSize: ${s.size} B\nRevision: ${s.revision}`,
          );
          break;
        }

        case 'echo':
          print(rest.join(' '));
          break;

        case 'tree': {
          if (!vfs) throw new Error('VFS unavailable.');
          const root = resolveVfsPath(sessionCwd, rest[0] || '.');
          const walk = async (dirPath: string, prefix: string, depth: number) => {
            if (depth > 4) return;
            const list = await vfs.readdir(dirPath);
            for (let idx = 0; idx < list.length; idx++) {
              const entry = list[idx]!;
              const last = idx === list.length - 1;
              print(`${prefix}${last ? '`-- ' : '|-- '}${entry.name}${entry.kind === 'directory' ? '/' : ''}`);
              if (entry.kind === 'directory') {
                await walk(entry.path, `${prefix}${last ? '    ' : '|   '}`, depth + 1);
              }
            }
          };
          print(root);
          await walk(root, '', 0);
          break;
        }

        case 'find': {
          if (!vfs) throw new Error('VFS unavailable.');
          const startPath =
            rest[0]?.startsWith('/') || rest[0] === '.' ? resolveVfsPath(sessionCwd, rest[0]) : sessionCwd;
          const pattern = ((rest[0]?.startsWith('/') || rest[0] === '.' ? rest[1] : rest[0]) || '').toLowerCase();
          const walk = async (dirPath: string, depth: number) => {
            if (depth > 6) return;
            const list = await vfs.readdir(dirPath);
            for (const entry of list) {
              if (!pattern || entry.name.toLowerCase().includes(pattern)) {
                print(entry.path);
              }
              if (entry.kind === 'directory') await walk(entry.path, depth + 1);
            }
          };
          await walk(startPath, 0);
          break;
        }

        case 'calc': {
          const exprText = rest.join(' ');
          if (!exprText) throw new Error('Usage: calc <expression>');
          const res = evaluateExpression(exprText);
          print(res.formatted);
          break;
        }

        case 'apps': {
          const allApps = sdk.system?.registry
            ? Object.values(sdk.system.registry.store.getState())
                .filter((r) => r.enabled)
                .map((r) => r.manifest)
            : SYSTEM_APP_MANIFESTS;
          for (const app of allApps) {
            print(`${app.id.padEnd(32)} ${app.name}`);
          }
          break;
        }

        case 'open': {
          const target = rest[0];
          if (!target) throw new Error('Usage: open <appId|alias|filePath>');
          const installedManifests = sdk.system?.registry
            ? Object.values(sdk.system.registry.store.getState())
                .filter((r) => r.enabled)
                .map((r) => r.manifest)
            : SYSTEM_APP_MANIFESTS;
          const byShort = installedManifests.find(
            (a) =>
              a.id === target ||
              a.shortName.toLowerCase() === target.toLowerCase() ||
              a.name.toLowerCase() === target.toLowerCase() ||
              a.id === `com.toolbox.${target.toLowerCase()}`,
          );
          if (byShort && sdk.system?.launchApp) {
            const opened = await sdk.system.launchApp(byShort.id);
            print(`Launched ${byShort.name} (${opened.instanceId})`);
          } else if (target.includes('.') && !target.startsWith('/') && !target.startsWith('.') && sdk.system?.launchApp) {
            const opened = await sdk.system.launchApp(target);
            print(`Launched ${target} (${opened.instanceId})`);
          } else if (sdk.system?.openFile) {
            const resolved = resolveVfsPath(sessionCwd, target);
            const opened = await sdk.system.openFile(resolved);
            print(`Opened ${resolved} in ${opened.instanceId}`);
          }
          break;
        }

        case 'ps': {
          const list = sdk.system?.processes?.list() || [];
          if (list.length === 0) {
            print('No running instances.');
          } else {
            for (const proc of list) {
              print(
                `${proc.instanceId.padEnd(22)} ${proc.status.padEnd(10)} ${proc.appId} (${proc.rpcCount} RPCs)`,
              );
            }
          }
          break;
        }

        case 'kill': {
          if (!rest[0]) throw new Error('Usage: kill <instanceId>');
          sdk.system?.processes?.terminate(rest[0]);
          print(`Requested termination for ${rest[0]}.`);
          break;
        }

        default:
          print(`Unknown command: ${cmd}. Type "help" for available commands.`, 'error');
      }

      if (redirect && vfs && outBuffer.length > 0) {
        const fileTarget = resolveVfsPath(sessionCwd, redirect.file);
        const text = outBuffer.map((o) => o.text).join('\n');
        let finalText = text;
        if (redirect.mode === 'append' && (await vfs.exists(fileTarget))) {
          const existing = await vfs.readText(fileTarget);
          finalText = existing ? `${existing}\n${text}` : text;
        }
        await vfs.writeFile(fileTarget, finalText, 'text/plain; charset=utf-8');
        return;
      }
    } catch (err) {
      print(err instanceof Error ? err.message : 'Command failed.', 'error');
    }

    if (outBuffer.length > 0) appendLines(session.id, outBuffer);
  };

  const handleTabComplete = async () => {
    const parts = activeSession.input.split(/\s+/);
    const prefix = parts[parts.length - 1] || '';
    if (parts.length <= 1) {
      const cmds = [
        'help', 'pwd', 'ls', 'cd', 'cat', 'touch', 'mkdir', 'rm', 'mv', 'cp',
        'echo', 'stat', 'tree', 'find', 'apps', 'open', 'ps', 'kill', 'calc', 'clear',
        'run', 'node', 'js', 'wasm', 'runtimes', 'env', 'export', 'history',
      ];
      const match = cmds.find((c) => c.startsWith(prefix));
      if (match) {
        updateSession(activeSession.id, (s) => ({ ...s, input: match }));
      }
      return;
    }
    if (!vfs) return;
    try {
      const list = await vfs.readdir(activeSession.cwd);
      const match = list.find((item) => item.name.startsWith(prefix));
      if (match) {
        parts[parts.length - 1] = match.name;
        const completed = parts.join(' ');
        updateSession(activeSession.id, (s) => ({ ...s, input: completed }));
      }
    } catch {
      /* ignore completion errors */
    }
  };

  const addTab = () => {
    const num = nextTabNum.current++;
    const next = createSession(num, activeSession.cwd);
    setSessions((prev) => [...prev, next]);
    setActiveSessionId(next.id);
    setActiveKind('local');
    window.setTimeout(() => inputRef.current?.focus(), 0);
  };

  const closeTab = (id: string) => {
    if (sessions.length <= 1 && linuxSessions.length === 0) return;
    setSessions((prev) => {
      const filtered = prev.filter((s) => s.id !== id);
      if (activeKind === 'local' && activeSessionId === id && filtered[0]) {
        setActiveSessionId(filtered[0].id);
      }
      return filtered;
    });
  };

  const linuxReady = Boolean(linuxCaps?.available && linuxCaps?.authorized);

  return (
    <div className="tb-term-root">
      <div className="tb-term-tabs" role="tablist" aria-label="Terminal sessions">
        <div className="tb-term-tab-list">
          {linuxSessions.map((ls) => {
            const isActive = activeKind === 'linux' && activeLinuxId === ls.id;
            return (
              <div
                key={ls.id}
                role="tab"
                aria-selected={isActive}
                tabIndex={0}
                className={`tb-term-tab ${isActive ? 'is-active' : ''}`.trim()}
                onClick={() => {
                  setActiveLinuxId(ls.id);
                  setActiveKind('linux');
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setActiveLinuxId(ls.id);
                    setActiveKind('linux');
                  }
                }}
              >
                <span>{ls.name}</span>
                <button
                  type="button"
                  className="tb-term-tab-close"
                  aria-label={`Terminate ${ls.name}`}
                  onClick={(e) => {
                    e.stopPropagation();
                    void terminateLinuxSession(ls.id);
                  }}
                >
                  <Icon name="close" size={10} />
                </button>
              </div>
            );
          })}

          {sessions.map((sess) => {
            const isActive = activeKind === 'local' && sess.id === activeSession.id;
            return (
              <div
                key={sess.id}
                role="tab"
                aria-selected={isActive}
                tabIndex={0}
                className={`tb-term-tab ${isActive ? 'is-active' : ''}`.trim()}
                onClick={() => {
                  setActiveSessionId(sess.id);
                  setActiveKind('local');
                  window.setTimeout(() => inputRef.current?.focus(), 0);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    setActiveSessionId(sess.id);
                    setActiveKind('local');
                  }
                }}
              >
                <span>{sess.title}</span>
                {sessions.length > 1 ? (
                  <button
                    type="button"
                    className="tb-term-tab-close"
                    aria-label={`Close ${sess.title}`}
                    onClick={(e) => {
                      e.stopPropagation();
                      closeTab(sess.id);
                    }}
                  >
                    <Icon name="close" size={10} />
                  </button>
                ) : null}
              </div>
            );
          })}

          {linuxReady ? (
            <Button
              size="sm"
              variant="ghost"
              aria-label="New remote Linux tab"
              title="New Remote Linux Shell"
              disabled={spawningLinux}
              onClick={() => void openNewLinuxSession()}
            >
              <Icon name="plus" size={12} />
              <span>Linux</span>
            </Button>
          ) : null}

          <Button
            size="sm"
            variant="ghost"
            aria-label="New terminal tab"
            title="New Local Sandbox Tab"
            onClick={addTab}
          >
            <Icon name="plus" size={12} />
            {linuxReady ? <span>Local</span> : null}
          </Button>
        </div>

        <Badge tone={activeKind === 'linux' ? 'ok' : 'neutral'}>
          {activeKind === 'linux'
            ? 'Linux · Remote'
            : execution
              ? 'Local · JS · Wasm'
              : 'Local Shell'}
        </Badge>
      </div>

      {linuxNotice ? (
        <div
          style={{
            padding: '5px 10px',
            fontSize: 11.5,
            color: 'var(--tb-text-secondary)',
            borderBottom: '1px solid var(--tb-border)',
            background: 'var(--tb-surface-alt)',
            display: 'flex',
            alignItems: 'center',
            justifyContent: 'space-between',
            gap: 8,
          }}
        >
          <span>{linuxNotice}</span>
          {sdk.system?.launchApp ? (
            <Button
              size="sm"
              variant="ghost"
              onClick={() => void sdk.system?.launchApp?.('com.toolbox.environments')}
            >
              Open Environments
            </Button>
          ) : null}
        </div>
      ) : null}

      {linux
        ? linuxSessions.map((ls) => (
            <LinuxTerminalPane
              key={ls.id}
              sdk={sdk}
              linux={linux}
              envId={ls.envId}
              sessionId={ls.id}
              active={activeKind === 'linux' && activeLinuxId === ls.id}
              onTerminate={(id) => void terminateLinuxSession(id)}
              onSessionRecovered={(oldId, newSession) => {
                setLinuxSessions((prev) =>
                  prev.map((item) =>
                    item.id === oldId ? { ...newSession, envId: item.envId } : item,
                  ),
                );
                if (activeLinuxId === oldId) setActiveLinuxId(newSession.id);
              }}
              onSessionUpdate={(patch) =>
                setLinuxSessions((prev) =>
                  prev.map((item) => (item.id === ls.id ? { ...item, ...patch } : item)),
                )
              }
            />
          ))
        : null}

      <div
        className="tb-terminal"
        style={{ display: activeKind === 'local' ? 'flex' : 'none' }}
        onClick={() => inputRef.current?.focus()}
        aria-label="Terminal Console"
      >
        {activeSession.lines.map((line) => (
          <div
            key={line.id}
            className={`tb-terminal-line ${line.tone === 'error' ? 'is-error' : line.tone === 'muted' ? 'is-muted' : ''}`.trim()}
          >
            {line.text}
          </div>
        ))}

        <div className="tb-terminal-prompt-row">
          <span className="tb-terminal-prompt-label">user@toolbox:{activeSession.cwd}$</span>
          <input
            ref={inputRef}
            type="text"
            aria-label="Terminal command input"
            className="tb-terminal-input"
            autoFocus
            value={activeSession.input}
            onChange={(e) => {
              const val = e.target.value;
              updateSession(activeSession.id, (s) => ({ ...s, input: val }));
            }}
            onKeyDown={(e) => {
              if (e.key === 'Enter') {
                e.preventDefault();
                const cmdLine = activeSession.input;
                const snap = activeSession;
                updateSession(activeSession.id, (s) => ({ ...s, input: '' }));
                void execCommand(snap, cmdLine);
              } else if (e.key === 'ArrowUp') {
                e.preventDefault();
                const nextIdx = Math.min(activeSession.history.length - 1, activeSession.histIndex + 1);
                if (activeSession.history[nextIdx] !== undefined) {
                  updateSession(activeSession.id, (s) => ({
                    ...s,
                    histIndex: nextIdx,
                    input: s.history[nextIdx]!,
                  }));
                }
              } else if (e.key === 'ArrowDown') {
                e.preventDefault();
                const nextIdx = activeSession.histIndex - 1;
                if (nextIdx < 0) {
                  updateSession(activeSession.id, (s) => ({ ...s, histIndex: -1, input: '' }));
                } else if (activeSession.history[nextIdx] !== undefined) {
                  updateSession(activeSession.id, (s) => ({
                    ...s,
                    histIndex: nextIdx,
                    input: s.history[nextIdx]!,
                  }));
                }
              } else if (e.key === 'Tab') {
                e.preventDefault();
                void handleTabComplete();
              } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
                e.preventDefault();
                updateSession(activeSession.id, (s) => ({ ...s, lines: [] }));
              }
            }}
          />
        </div>
        <div ref={bottomRef} />
      </div>
    </div>
  );
}
