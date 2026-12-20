/* Local Docker ExecutionProvider (selected via TOOLBOX_EXECUTION_PROVIDER=docker).
   Provides real isolated Linux containers for local development/CI without requiring Daytona. */

import { execFile, execFileSync, spawn } from 'node:child_process';
import path from 'node:path';
import { promisify } from 'node:util';
import { NotConfiguredError, ProviderError } from './provider.js';

const execFileAsync = promisify(execFile);
const WORKSPACE_ROOT = '/workspace';

function checkDockerAvailable() {
  try {
    execFileSync('docker', ['info', '--format', '{{.ServerVersion}}'], {
      stdio: ['ignore', 'pipe', 'pipe'],
      timeout: 3000,
    });
    return { available: true, reason: null };
  } catch {
    return {
      available: false,
      reason: 'Docker daemon is not running or docker CLI is unavailable.',
    };
  }
}

function sanitizeRelPath(rel = '') {
  const clean = String(rel || '').replace(/\\/g, '/').replace(/^\/+/, '');
  const norm = path.posix.normalize(clean || '.');
  if (norm === '..' || norm.startsWith('../')) {
    throw new ProviderError('Path escapes the workspace.', 'invalid_request');
  }
  return norm === '.' ? '' : norm;
}

function fullPath(rel = '') {
  const clean = sanitizeRelPath(rel);
  return clean ? `${WORKSPACE_ROOT}/${clean}` : WORKSPACE_ROOT;
}

function shellQuote(s) {
  return `'${String(s).replace(/'/g, `'\\''`)}'`;
}

export function createDockerProvider({ env = process.env } = {}) {
  const defaultImage = env.TOOLBOX_DOCKER_IMAGE || 'ubuntu:24.04';

  async function docker(args, opts = {}) {
    try {
      const { stdout, stderr } = await execFileAsync('docker', args, {
        maxBuffer: 16 * 1024 * 1024,
        timeout: opts.timeoutMs || 30_000,
      });
      return { stdout: String(stdout || ''), stderr: String(stderr || ''), exitCode: 0 };
    } catch (err) {
      if (typeof err?.code === 'number') {
        return {
          stdout: String(err.stdout || ''),
          stderr: String(err.stderr || err.message || ''),
          exitCode: err.code,
        };
      }
      throw new ProviderError(
        err?.stderr ? String(err.stderr).trim() : err?.message || 'Docker command failed.',
        'provider_unavailable',
        err,
      );
    }
  }

  return {
    id: 'docker',

    describe() {
      const status = checkDockerAvailable();
      return {
        id: 'docker',
        available: status.available,
        reason: status.reason,
      };
    },

    async createEnvironment({ envId, profile }) {
      const status = checkDockerAvailable();
      if (!status.available) {
        throw new NotConfiguredError(status.reason);
      }
      const containerName = `toolbox-env-${envId.replace(/[^a-zA-Z0-9_-]/g, '').slice(0, 24)}`;
      const args = [
        'run',
        '-d',
        '--name',
        containerName,
        `--cpus=${profile?.cpu || 1}`,
        `--memory=${(profile?.memoryGb || 2) * 1024}m`,
        '-w',
        WORKSPACE_ROOT,
        defaultImage,
        'sh',
        '-lc',
        `mkdir -p ${WORKSPACE_ROOT} && sleep infinity`,
      ];
      const res = await docker(args, { timeoutMs: 120_000 });
      if (res.exitCode !== 0) {
        throw new ProviderError(res.stderr.trim() || 'Could not start Docker container.', 'provider_unavailable');
      }
      return { ref: containerName };
    },

    async startEnvironment(ref) {
      const res = await docker(['start', ref]);
      if (res.exitCode !== 0) {
        throw new ProviderError(res.stderr.trim() || 'Could not start container.', 'provider_unavailable');
      }
    },

    async stopEnvironment(ref) {
      await docker(['stop', '-t', '5', ref]);
    },

    async deleteEnvironment(ref) {
      await docker(['rm', '-f', ref]);
    },

    async getState(ref) {
      const res = await docker(['inspect', '-f', '{{.State.Running}}', ref]);
      if (res.exitCode !== 0) return 'missing';
      return res.stdout.trim() === 'true' ? 'running' : 'stopped';
    },

    async getMetrics() {
      return null;
    },

    async execute(ref, { command, cwd = '', timeoutMs = 30_000 }) {
      const targetDir = fullPath(cwd);
      const res = await docker(
        ['exec', '-w', targetDir, ref, 'sh', '-lc', String(command)],
        { timeoutMs },
      );
      return {
        exitCode: res.exitCode,
        stdout: res.stdout,
        stderr: res.stderr,
        cwd: targetDir,
      };
    },

    async openTerminal(ref, { cwd = '', onData, onExit }) {
      const targetDir = fullPath(cwd);
      const child = spawn(
        'docker',
        ['exec', '-i', '-w', targetDir, ref, 'sh', '-li'],
        { stdio: ['pipe', 'pipe', 'pipe'] },
      );

      child.stdout.on('data', (chunk) => onData?.(chunk));
      child.stderr.on('data', (chunk) => onData?.(chunk));
      child.on('close', (code) => onExit?.(code ?? 0));
      child.on('error', () => onExit?.(1));

      return {
        write(data) {
          if (!child.killed && child.stdin.writable) {
            child.stdin.write(data);
          }
        },
        resize() {
          /* non-PTY pipe resize is a safe no-op */
        },
        kill() {
          try {
            child.kill('SIGTERM');
          } catch {
            /* ignore */
          }
        },
      };
    },

    async listFiles(ref, relPath = '') {
      const target = fullPath(relPath);
      const cmd = `python3 -c 'import os,json,sys
root=sys.argv[1]; base=sys.argv[2]; out=[]
for name in sorted(os.listdir(root)):
  p=os.path.join(root,name)
  try: st=os.lstat(p)
  except: continue
  rel=(base+"/"+name).lstrip("/")
  out.append({"name":name,"path":rel,"kind":"directory" if os.path.isdir(p) else "file","size":int(st.st_size),"updatedAt":int(st.st_mtime*1000)})
print(json.dumps(out))' ${shellQuote(target)} ${shellQuote(sanitizeRelPath(relPath))}`;
      const res = await this.execute(ref, { command: cmd });
      if (res.exitCode !== 0) {
        // Fallback when python3 isn't installed in minimal ubuntu:24.04
        const lsRes = await this.execute(ref, { command: `ls -1ap ${shellQuote(target)}` });
        if (lsRes.exitCode !== 0) return [];
        const base = sanitizeRelPath(relPath);
        return lsRes.stdout
          .split('\n')
          .map((line) => line.trim())
          .filter((n) => n && n !== './' && n !== '../')
          .map((raw) => {
            const isDir = raw.endsWith('/');
            const name = isDir ? raw.slice(0, -1) : raw;
            return {
              name,
              path: base ? `${base}/${name}` : name,
              kind: isDir ? 'directory' : 'file',
              size: 0,
              updatedAt: Date.now(),
            };
          });
      }
      return JSON.parse(res.stdout || '[]');
    },

    async readFile(ref, relPath) {
      const target = fullPath(relPath);
      const res = await this.execute(ref, { command: `base64 ${shellQuote(target)} | tr -d '\\n'` });
      if (res.exitCode !== 0) {
        throw new ProviderError('File not found.', 'not_found');
      }
      const buf = Buffer.from(res.stdout.trim(), 'base64');
      return { buffer: buf, size: buf.length, updatedAt: Date.now() };
    },

    async writeFile(ref, relPath, buffer) {
      const target = fullPath(relPath);
      const parent = path.posix.dirname(target);
      const b64 = Buffer.from(buffer).toString('base64');
      const res = await this.execute(ref, {
        command: `mkdir -p ${shellQuote(parent)} && printf %s ${shellQuote(b64)} | base64 -d > ${shellQuote(target)}`,
      });
      if (res.exitCode !== 0) {
        throw new ProviderError(res.stderr.trim() || 'Could not write file.', 'provider_unavailable');
      }
      return { size: buffer.length, updatedAt: Date.now() };
    },

    async makeDir(ref, relPath) {
      const target = fullPath(relPath);
      const res = await this.execute(ref, { command: `mkdir -p ${shellQuote(target)}` });
      if (res.exitCode !== 0) {
        throw new ProviderError(res.stderr.trim() || 'Could not create directory.', 'provider_unavailable');
      }
    },

    async renamePath(ref, fromRel, toRel) {
      const from = fullPath(fromRel);
      const to = fullPath(toRel);
      const res = await this.execute(ref, {
        command: `mkdir -p ${shellQuote(path.posix.dirname(to))} && mv ${shellQuote(from)} ${shellQuote(to)}`,
      });
      if (res.exitCode !== 0) {
        throw new ProviderError(res.stderr.trim() || 'Could not rename path.', 'provider_unavailable');
      }
    },

    async removePath(ref, relPath) {
      const target = fullPath(relPath);
      if (target === WORKSPACE_ROOT) {
        throw new ProviderError('Cannot delete workspace root.', 'invalid_request');
      }
      await this.execute(ref, { command: `rm -rf ${shellQuote(target)}` });
    },

    async statFile(ref, relPath) {
      const target = fullPath(relPath);
      const res = await this.execute(ref, {
        command: `test -e ${shellQuote(target)} && (test -d ${shellQuote(target)} && echo dir || stat -c %s ${shellQuote(target)})`,
      });
      if (res.exitCode !== 0) throw new ProviderError('File not found.', 'not_found');
      const out = res.stdout.trim();
      const isDir = out === 'dir';
      return {
        name: path.posix.basename(target),
        path: sanitizeRelPath(relPath),
        kind: isDir ? 'directory' : 'file',
        size: isDir ? 0 : Number(out) || 0,
        updatedAt: Date.now(),
      };
    },

    async searchFiles(ref, { query = '*', relPath = '' }) {
      const target = fullPath(relPath);
      const pat = query.includes('*') ? query : `*${query}*`;
      const res = await this.execute(ref, {
        command: `find ${shellQuote(target)} -maxdepth 5 -iname ${shellQuote(pat)} 2>/dev/null | head -n 100`,
      });
      return res.stdout
        .split('\n')
        .map((l) => l.trim())
        .filter((l) => l.startsWith(`${WORKSPACE_ROOT}/`))
        .map((l) => l.slice(WORKSPACE_ROOT.length + 1));
    },

    async detectPorts(ref) {
      const res = await this.execute(ref, {
        command: "ss -tlnH 2>/dev/null | awk '{print $4}' | sed -n 's/.*:\\([0-9][0-9]*\\)$/\\1/p' | sort -nu",
      });
      return res.stdout
        .split('\n')
        .map((s) => Number.parseInt(s.trim(), 10))
        .filter((p) => Number.isInteger(p) && p >= 1024 && p <= 65535);
    },

    async getPreviewUrl(_ref, port) {
      return {
        url: `http://localhost:${port}`,
        expiresAt: Date.now() + 60 * 60 * 1000,
      };
    },
  };
}
