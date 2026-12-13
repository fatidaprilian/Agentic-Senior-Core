#!/usr/bin/env node
import { exit, stderr, stdout } from 'node:process';

import { runAscxInspect } from '../lib/cli/ascx/inspect.mjs';
import { runAscx } from '../lib/cli/ascx/runtime.mjs';

async function main() {
  const args = process.argv.slice(2);
  const result = args[0] === 'inspect'
    ? await runAscxInspect(args.slice(1))
    : await runAscx(args);

  if (result.stdout) {
    stdout.write(result.stdout);
  }

  if (result.stderr) {
    stderr.write(result.stderr);
  }

  exit(result.exitCode);
}

main().catch((error) => {
  stderr.write(`ascx failed: ${error.message}\n`);
  exit(1);
});
