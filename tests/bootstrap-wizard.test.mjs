import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import { getSlopCatalog, bootstrapPreferences } from '../lib/core/bootstrap-wizard.mjs';
import { loadPreferences } from '../lib/core/adaptive-preferences.mjs';

describe('Bootstrap Wizard Module', () => {
  let tempDir;
  let configHome;
  let prevConfigHome;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-bootstrap-test-'));
    configHome = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-bootstrap-cfg-'));
    prevConfigHome = process.env.ASC_CONFIG_HOME;
    process.env.ASC_CONFIG_HOME = configHome;
  });

  afterEach(() => {
    if (prevConfigHome === undefined) delete process.env.ASC_CONFIG_HOME;
    else process.env.ASC_CONFIG_HOME = prevConfigHome;
    if (fs.existsSync(tempDir)) {
      fs.rmSync(tempDir, { recursive: true, force: true });
    }
    if (fs.existsSync(configHome)) {
      fs.rmSync(configHome, { recursive: true, force: true });
    }
  });

  it('loads non-empty curated slop catalog', () => {
    const catalog = getSlopCatalog();
    assert.ok(Array.isArray(catalog));
    assert.ok(catalog.length >= 5, 'Catalog should contain at least 5 baseline slop patterns');
  });

  it('seeds selected slop patterns into out-of-repo project preferences without writing .agents in repo', () => {
    const catalog = getSlopCatalog();
    const selectedIds = [catalog[0].id, catalog[1].id];

    const results = bootstrapPreferences({
      cwd: tempDir,
      scope: 'project',
      selectedIds
    });

    assert.equal(results.length, 2);
    assert.equal(fs.existsSync(path.join(tempDir, '.agents')), false, 'Project root must remain zero-footprint');
    const prefs = loadPreferences({ cwd: tempDir, scope: 'project' });
    assert.equal(prefs.rules.length, 2);
    assert.equal(prefs.rules[0].source, 'bootstrap');
  });
});
