#!/usr/bin/env node
import { runLoomCli } from './cli';

void runLoomCli(process.argv.slice(2)).then((res) => {
  process.exitCode = res.exitCode;
});
