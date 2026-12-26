#!/usr/bin/env node
import { runLoomCli } from './cli';
import { LOOM_MIN_NODE_MAJOR, LOOM_MIN_NODE_VERSION } from './version';

const major = Number(process.versions.node.split('.')[0] || 0);
if (Number.isFinite(major) && major > 0 && major < LOOM_MIN_NODE_MAJOR) {
  console.error(
    `Error: Loom requires Node.js >= ${LOOM_MIN_NODE_VERSION} (detected v${process.versions.node}).`,
  );
  process.exit(1);
}

let interrupted = false;
process.on('SIGINT', () => {
  if (interrupted) process.exit(130);
  interrupted = true;
  process.stderr.write('\nInterrupted.\n');
  process.exit(130);
});

void runLoomCli(process.argv.slice(2))
  .then((res) => {
    process.exitCode = res.exitCode;
  })
  .catch((err) => {
    const msg = err instanceof Error ? err.message : String(err);
    console.error(`Error: ${msg}`);
    process.exitCode = 1;
  });
