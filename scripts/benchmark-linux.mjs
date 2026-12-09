#!/usr/bin/env node
/**
 * Real performance benchmark for Toolbox Development Environments (Daytona).
 * Measures median, p95, and failure rate over repeated runs.
 * Never fabricates measurements — exits cleanly if DAYTONA_API_KEY is missing.
 *
 * Usage:
 *   DAYTONA_API_KEY=... node scripts/benchmark-linux.mjs [runs=5]
 */

import { createDaytonaProvider } from '../server-lib/environments/daytona-provider.js';
import { createMemoryEnvironmentStore } from '../server-lib/environments/store.js';
import { EnvironmentManager } from '../server-lib/environments/session-manager.js';
import { readLimits } from '../server-lib/environments/profiles.js';

const RUNS = Math.max(1, Number.parseInt(process.argv[2] || '5', 10));

function stats(samples, failures) {
  const sorted = [...samples].sort((a, b) => a - b);
  const pct = (p) => (sorted.length ? sorted[Math.min(sorted.length - 1, Math.floor(sorted.length * p))] : null);
  return {
    n: samples.length,
    failures,
    failureRate: `${((failures / (samples.length + failures || 1)) * 100).toFixed(1)}%`,
    medianMs: pct(0.5),
    p95Ms: pct(0.95),
  };
}

async function measure(label, count, fn) {
  const samples = [];
  let failures = 0;
  for (let i = 0; i < count; i += 1) {
    const t0 = performance.now();
    try {
      await fn(i);
      samples.push(Math.round(performance.now() - t0));
    } catch {
      failures += 1;
    }
  }
  return { label, ...stats(samples, failures) };
}

async function main() {
  if (!process.env.DAYTONA_API_KEY) {
    console.log('Benchmark skipped: DAYTONA_API_KEY is not set. No measurements were fabricated.');
    process.exit(0);
  }

  const provider = createDaytonaProvider({ env: process.env });
  const store = createMemoryEnvironmentStore();
  const manager = new EnvironmentManager({
    provider,
    store,
    limits: { ...readLimits(process.env), maxEnvironmentsPerUser: 5, maxRunningPerUser: 2 },
  });

  const user = 'benchmark-user';
  const results = [];
  let envId = null;

  try {
    results.push(
      await measure('Environment creation', 1, async () => {
        const env = await manager.createEnvironment(user, { name: 'bench', template: 'general', profile: 'basic' }, { waitForReady: true });
        if (env.status !== 'running') throw new Error(env.statusDetail || 'create failed');
        envId = env.id;
      }),
    );

    results.push(
      await measure('File write', RUNS, (i) =>
        manager.writeFile(user, envId, { path: `bench-${i}.txt`, content: `payload-${i}\n`.repeat(64) }),
      ),
    );
    results.push(
      await measure('File read', RUNS, (i) => manager.readFile(user, envId, `bench-${i}.txt`)),
    );
    results.push(
      await measure('Python execution', RUNS, () =>
        manager.executeCommand(user, envId, { command: `python3 -c "print(sum(range(1000)))"` }),
      ),
    );
    results.push(
      await measure('Node.js execution', RUNS, () =>
        manager.executeCommand(user, envId, { command: `node -e "console.log(2+2)"` }),
      ),
    );
    results.push(
      await measure('Terminal open + ticket', RUNS, async (i) => {
        const t = await manager.createTerminal(user, envId, { name: `bench-${i}` });
        await manager.issueWsTicket(user, envId, t.id);
        await manager.deleteTerminal(user, envId, t.id);
      }),
    );
    results.push(
      await measure('Stop + restart', 1, async () => {
        await manager.stopEnvironment(user, envId);
        await manager.startEnvironment(user, envId);
      }),
    );
  } finally {
    if (envId) await manager.deleteEnvironment(user, envId).catch(() => {});
  }

  console.table(results);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
