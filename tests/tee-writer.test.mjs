import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import os from 'node:os';
import path from 'node:path';

import { getDefaultTeeDirectory } from '../lib/cli/ascx/tee-writer.mjs';

describe('Tee Writer Defaults', () => {
  it('defaults to global user home directory (~/.asc/state/token-saver/tee) when ASC_CONFIG_HOME is unset', () => {
    const prev = process.env.ASC_CONFIG_HOME;
    delete process.env.ASC_CONFIG_HOME;
    try {
      const defaultDir = getDefaultTeeDirectory();
      const expectedDir = path.join(os.homedir(), '.asc', 'state', 'token-saver', 'tee');
      assert.equal(defaultDir, expectedDir);
    } finally {
      if (prev !== undefined) process.env.ASC_CONFIG_HOME = prev;
    }
  });

  it('honors ASC_CONFIG_HOME when explicitly set', () => {
    const prev = process.env.ASC_CONFIG_HOME;
    const customRoot = path.join(os.tmpdir(), 'asc-custom-tee-root');
    process.env.ASC_CONFIG_HOME = customRoot;
    try {
      const dir = getDefaultTeeDirectory();
      assert.equal(dir, path.join(path.resolve(customRoot), 'state', 'token-saver', 'tee'));
    } finally {
      if (prev === undefined) delete process.env.ASC_CONFIG_HOME;
      else process.env.ASC_CONFIG_HOME = prev;
    }
  });
});
