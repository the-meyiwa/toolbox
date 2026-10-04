// Runs Code Tutor's Java/C++ steps with local compilers, the way Wandbox runs them (one file each).
import { spawnSync } from 'node:child_process';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { buildHarness, readResults } from '../../js/lib/code-tutor/compiled.js';

export const haveJava = () => spawnSync('java', ['-version']).status === 0;
export const haveGpp = () => spawnSync('g++', ['--version']).status === 0;

export function runLocal(lang, code, tests) {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ct-'));
  try {
    const program = buildHarness(lang, code, tests);
    if (lang === 'java') {
      fs.writeFileSync(path.join(dir, 'Main.java'), program);
      const r = spawnSync('java', ['Main.java'], { cwd: dir, encoding: 'utf8', timeout: 60_000 });
      const out = r.stdout || '';
      return readResults(lang, code, tests, { programOutput: out, compilerError: out.includes('@@OUT_END') ? '' : r.stderr, programError: r.stderr });
    }
    fs.writeFileSync(path.join(dir, 'main.cpp'), program);
    const c = spawnSync('g++', ['-std=c++17', '-O0', '-o', 'prog', 'main.cpp'], { cwd: dir, encoding: 'utf8', timeout: 120_000 });
    if (c.status !== 0) return readResults(lang, code, tests, { programOutput: '', compilerError: c.stderr });
    const r = spawnSync('./prog', { cwd: dir, encoding: 'utf8', timeout: 20_000 });
    return readResults(lang, code, tests, { programOutput: r.stdout, programError: r.stderr });
  } finally { fs.rmSync(dir, { recursive: true, force: true }); }
}
