import { useEffect, useRef, useState } from 'react';
import { joinPath, normalizePath } from '@kernel/vfs/path';
import { SYSTEM_APP_MANIFESTS } from '@runtime/system-manifests';
import type { ToolboxSDK } from '@sdk/types';
import { evaluateExpression } from '../calculator/evaluator';
import { formatBytes } from '../shared/format';

interface TerminalLine {
  id: number;
  text: string;
  tone?: 'normal' | 'muted' | 'error';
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
  const [cwd, setCwd] = useState('/home');
  const [input, setInput] = useState('');
  const [history, setHistory] = useState<string[]>([]);
  const [histIndex, setHistIndex] = useState(-1);
  const [lines, setLines] = useState<TerminalLine[]>([
    { id: 1, text: 'Toolbox Terminal v2.0 — Type "help" to list commands.', tone: 'muted' },
  ]);

  const nextId = useRef(2);
  const bottomRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const appendLines = (items: Array<{ text: string; tone?: TerminalLine['tone'] }>) => {
    setLines((prev) => [
      ...prev.slice(-400),
      ...items.map((item) => ({ id: nextId.current++, text: item.text, tone: item.tone })),
    ]);
  };

  useEffect(() => {
    sdk.lifecycle.ready();
  }, [sdk]);

  useEffect(() => {
    bottomRef.current?.scrollIntoView?.({ block: 'end' });
  }, [lines]);

  const execCommand = async (rawLine: string) => {
    const trimmed = rawLine.trim();
    appendLines([{ text: `user@toolbox:${cwd}$ ${rawLine}`, tone: 'muted' }]);
    if (!trimmed) return;

    setHistory((prev) => [trimmed, ...prev].slice(0, 100));
    setHistIndex(-1);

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
              '  echo <text> [> file], stat <path>, calc <expr>',
              '  apps, open <appId|alias|filePath>, ps, kill <instanceId>',
              '  whoami, date, clear',
            ].join('\n'),
          );
          break;

        case 'clear':
          setLines([]);
          return;

        case 'pwd':
          print(cwd);
          break;

        case 'whoami':
          print('user (toolbox-desktop)');
          break;

        case 'date':
          print(new Date().toString());
          break;

        case 'cd': {
          const target = resolveVfsPath(cwd, rest[0] || '/home');
          if (!vfs) throw new Error('VFS unavailable.');
          const stat = await vfs.stat(target);
          if (stat.kind !== 'directory') throw new Error(`Not a directory: ${target}`);
          setCwd(target);
          break;
        }

        case 'ls': {
          if (!vfs) throw new Error('VFS unavailable.');
          const long = rest.includes('-l') || rest.includes('-la');
          const pathArg = rest.find((a) => !a.startsWith('-')) || '.';
          const target = resolveVfsPath(cwd, pathArg);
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
          const target = resolveVfsPath(cwd, rest[0]);
          print(await vfs.readText(target));
          break;
        }

        case 'touch': {
          if (!vfs) throw new Error('VFS unavailable.');
          if (!rest[0]) throw new Error('Usage: touch <file>');
          const target = resolveVfsPath(cwd, rest[0]);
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
          await vfs.mkdir(resolveVfsPath(cwd, dirArg), { recursive });
          break;
        }

        case 'rm': {
          if (!vfs) throw new Error('VFS unavailable.');
          const recursive = rest.includes('-r') || rest.includes('-rf');
          const targetArg = rest.find((a) => !a.startsWith('-'));
          if (!targetArg) throw new Error('Usage: rm [-r] <path>');
          await vfs.delete(resolveVfsPath(cwd, targetArg), { recursive });
          break;
        }

        case 'mv': {
          if (!vfs) throw new Error('VFS unavailable.');
          if (!rest[0] || !rest[1]) throw new Error('Usage: mv <src> <dst>');
          await vfs.rename(resolveVfsPath(cwd, rest[0]), resolveVfsPath(cwd, rest[1]));
          break;
        }

        case 'cp': {
          if (!vfs) throw new Error('VFS unavailable.');
          if (!rest[0] || !rest[1]) throw new Error('Usage: cp <src> <dst>');
          await vfs.copy(resolveVfsPath(cwd, rest[0]), resolveVfsPath(cwd, rest[1]));
          break;
        }

        case 'stat': {
          if (!vfs) throw new Error('VFS unavailable.');
          if (!rest[0]) throw new Error('Usage: stat <path>');
          const s = await vfs.stat(resolveVfsPath(cwd, rest[0]));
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
          const root = resolveVfsPath(cwd, rest[0] || '.');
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
          const startPath = rest[0]?.startsWith('/') || rest[0] === '.' ? resolveVfsPath(cwd, rest[0]) : cwd;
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

        case 'apps':
          for (const app of SYSTEM_APP_MANIFESTS) {
            print(`${app.id.padEnd(24)} ${app.name}`);
          }
          break;

        case 'open': {
          const target = rest[0];
          if (!target) throw new Error('Usage: open <appId|alias|filePath>');
          const byShort = SYSTEM_APP_MANIFESTS.find(
            (a) =>
              a.id === target ||
              a.shortName.toLowerCase() === target.toLowerCase() ||
              a.id === `com.toolbox.${target.toLowerCase()}`,
          );
          if (byShort && sdk.system?.launchApp) {
            const opened = await sdk.system.launchApp(byShort.id);
            print(`Launched ${byShort.name} (${opened.instanceId})`);
          } else if (target.includes('.') && !target.startsWith('/') && !target.startsWith('.') && sdk.system?.launchApp) {
            const opened = await sdk.system.launchApp(target);
            print(`Launched ${target} (${opened.instanceId})`);
          } else if (sdk.system?.openFile) {
            const resolved = resolveVfsPath(cwd, target);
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
        const fileTarget = resolveVfsPath(cwd, redirect.file);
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

    if (outBuffer.length > 0) appendLines(outBuffer);
  };

  const handleTabComplete = async () => {
    const parts = input.split(/\s+/);
    const prefix = parts[parts.length - 1] || '';
    if (parts.length <= 1) {
      const cmds = [
        'help', 'pwd', 'ls', 'cd', 'cat', 'touch', 'mkdir', 'rm', 'mv', 'cp',
        'echo', 'stat', 'tree', 'find', 'apps', 'open', 'ps', 'kill', 'calc', 'clear',
      ];
      const match = cmds.find((c) => c.startsWith(prefix));
      if (match) setInput(match);
      return;
    }
    if (!vfs) return;
    try {
      const list = await vfs.readdir(cwd);
      const match = list.find((item) => item.name.startsWith(prefix));
      if (match) {
        parts[parts.length - 1] = match.name;
        setInput(parts.join(' '));
      }
    } catch {
      /* ignore completion errors */
    }
  };

  return (
    <div
      className="tb-terminal"
      onClick={() => inputRef.current?.focus()}
      aria-label="Terminal Console"
    >
      {lines.map((line) => (
        <div
          key={line.id}
          className={`tb-terminal-line ${line.tone === 'error' ? 'is-error' : line.tone === 'muted' ? 'is-muted' : ''}`.trim()}
        >
          {line.text}
        </div>
      ))}

      <div className="tb-terminal-prompt-row">
        <span className="tb-terminal-prompt-label">user@toolbox:{cwd}$</span>
        <input
          ref={inputRef}
          type="text"
          aria-label="Terminal command input"
          className="tb-terminal-input"
          autoFocus
          value={input}
          onChange={(e) => setInput(e.target.value)}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              const cmdLine = input;
              setInput('');
              void execCommand(cmdLine);
            } else if (e.key === 'ArrowUp') {
              e.preventDefault();
              const nextIdx = Math.min(history.length - 1, histIndex + 1);
              if (history[nextIdx] !== undefined) {
                setHistIndex(nextIdx);
                setInput(history[nextIdx]!);
              }
            } else if (e.key === 'ArrowDown') {
              e.preventDefault();
              const nextIdx = histIndex - 1;
              if (nextIdx < 0) {
                setHistIndex(-1);
                setInput('');
              } else if (history[nextIdx] !== undefined) {
                setHistIndex(nextIdx);
                setInput(history[nextIdx]!);
              }
            } else if (e.key === 'Tab') {
              e.preventDefault();
              void handleTabComplete();
            } else if ((e.ctrlKey || e.metaKey) && e.key.toLowerCase() === 'l') {
              e.preventDefault();
              setLines([]);
            }
          }}
        />
      </div>
      <div ref={bottomRef} />
    </div>
  );
}
