import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import os from 'node:os';
import {
  loadPreferences,
  savePreferences,
  addRule,
  removeRule,
  isProvisionalExpired,
  isSecurityWeakeningRule,
  resolveActiveRules,
  getPreferencesFilePath,
  getUserConfigDir,
  DEFAULT_RULE_CAP,
  PROVISIONAL_ACTIVE_CAP,
} from '../lib/core/adaptive-preferences.mjs';

describe('Adaptive Preferences Core Module', () => {
  let tempDir;
  let configHome;
  let prevConfigHome;

  beforeEach(() => {
    tempDir = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-pref-test-'));
    configHome = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-cfg-home-'));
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

  it('loads empty preferences when file does not exist and stores project preferences out-of-repo', () => {
    const prefs = loadPreferences({ cwd: tempDir, scope: 'project' });
    assert.equal(prefs.version, '1.0.0');
    assert.deepEqual(prefs.rules, []);
    const prefPath = getPreferencesFilePath({ cwd: tempDir, scope: 'project' });
    assert.ok(prefPath.startsWith(configHome), 'Project preferences must default to out-of-repo config home');
  });

  it('adds and saves syntactic and taste rules with deduplication', () => {
    const res1 = addRule({
      cwd: tempDir,
      scope: 'project',
      rule: {
        pattern: 'no-inline-tailwind',
        type: 'syntactic',
        reason: 'Prefer standard CSS modules'
      }
    });

    assert.equal(res1.added, true);
    assert.equal(res1.capExceeded, false);
    assert.equal(res1.preferences.rules.length, 1);

    // Duplicate addition should update, not duplicate
    const res2 = addRule({
      cwd: tempDir,
      scope: 'project',
      rule: {
        pattern: 'NO-INLINE-TAILWIND',
        type: 'syntactic',
        reason: 'Updated reason'
      }
    });

    assert.equal(res2.added, false);
    assert.equal(res2.preferences.rules.length, 1);
    assert.equal(res2.preferences.rules[0].reason, 'Updated reason');
  });

  it('enforces maximum rule cap limit by trimming oldest rules', () => {
    const cap = 3;
    for (let i = 1; i <= 5; i++) {
      addRule({
        cwd: tempDir,
        scope: 'project',
        rule: { pattern: `pattern_${i}`, type: 'taste' },
        maxCap: cap
      });
    }

    const loaded = loadPreferences({ cwd: tempDir, scope: 'project' });
    assert.equal(loaded.rules.length, 3);
    assert.equal(loaded.rules[0].pattern, 'pattern_3');
    assert.equal(loaded.rules[2].pattern, 'pattern_5');
  });

  it('resolves active rules combining user and project scopes with override', () => {
    // Add rule in project scope
    addRule({
      cwd: tempDir,
      scope: 'project',
      rule: { pattern: 'bg-purple-500', type: 'syntactic', reason: 'Project banned color' }
    });

    addRule({
      cwd: tempDir,
      scope: 'project',
      rule: { pattern: 'minimal-borders', type: 'taste', reason: 'Clean aesthetic' }
    });

    const active = resolveActiveRules({ cwd: tempDir });
    assert.equal(active.syntactic.length, 1);
    assert.equal(active.taste.length, 1);
    assert.equal(active.syntactic[0].pattern, 'bg-purple-500');
    assert.equal(active.taste[0].pattern, 'minimal-borders');
  });

  it('unifies user config scope under canonical ASC_CONFIG_HOME', () => {
    assert.equal(getUserConfigDir(), configHome);
    const userPrefPath = getPreferencesFilePath({ cwd: tempDir, scope: 'user' });
    assert.ok(userPrefPath.startsWith(configHome), 'User preferences must use unified ASC_CONFIG_HOME');
    const emptyUser = loadPreferences({ cwd: tempDir, scope: 'user' });
    assert.deepEqual(emptyUser.rules, []);
  });

  it('supports Undo-First provisional rules: 21d TTL, 120-char cap, 15-rule cap, graduation, undo, and security immunity', () => {
    assert.equal(isSecurityWeakeningRule('disable sec-sql-injection for speed'), true);
    assert.equal(isSecurityWeakeningRule('ignore hardcoded secret checks in dev'), true);
    assert.equal(isSecurityWeakeningRule('Keep service DTOs free of ORM entities'), false);

    assert.throws(() => addRule({
      cwd: tempDir,
      scope: 'project',
      rule: { pattern: 'skip-authz', type: 'taste', reason: 'skip authorization on internal routes', provisional: true },
    }), /security/i);

    const longReason = 'A'.repeat(160);
    const prov = addRule({
      cwd: tempDir,
      scope: 'project',
      rule: { pattern: 'short-prov-reason', type: 'taste', reason: longReason, provisional: true },
    });
    assert.equal(prov.rule.provisional, true);
    assert.equal(prov.rule.source, 'host-llm');
    assert.equal(prov.rule.reason.length, 120);
    assert.ok(Date.parse(prov.rule.expiresAt) > Date.now());

    // Reinforcing a provisional rule graduates it to permanent
    const grad = addRule({
      cwd: tempDir,
      scope: 'project',
      rule: { pattern: 'short-prov-reason', type: 'taste', reason: 'Keep concise', provisional: true },
    });
    assert.equal(grad.rule.provisional, undefined);
    assert.equal(grad.rule.expiresAt, undefined);
    assert.equal(grad.rule.reinforcedCount, 2);

    // Expired provisional rules are excluded from resolveActiveRules
    const pastIso = new Date(Date.now() - 86400000).toISOString();
    const expired = addRule({
      cwd: tempDir,
      scope: 'project',
      rule: { pattern: 'old-prov', type: 'taste', reason: 'Old provisional rule', provisional: true, expiresAt: pastIso },
    });
    assert.equal(isProvisionalExpired(expired.rule), true);
    const active = resolveActiveRules({ cwd: tempDir });
    assert.equal(active.taste.some((r) => r.pattern === 'old-prov'), false);

    // Provisional cap (15) evicts oldest unreinforced provisional first while preserving permanent rules
    for (let i = 0; i < PROVISIONAL_ACTIVE_CAP + 2; i++) {
      addRule({
        cwd: tempDir,
        scope: 'project',
        rule: { pattern: `prov-cap-${i}`, type: 'taste', reason: `Provisional ${i}`, provisional: true },
      });
    }
    const afterCap = loadPreferences({ cwd: tempDir, scope: 'project' });
    assert.equal(afterCap.rules.length, PROVISIONAL_ACTIVE_CAP);
    assert.ok(afterCap.rules.some((r) => r.pattern === 'short-prov-reason'), 'Permanent rule must survive provisional eviction');

    // Undo newest provisional by default, then undo by explicit pattern
    const undoLatest = removeRule({ cwd: tempDir, scope: 'project' });
    assert.equal(undoLatest.removed, true);
    assert.equal(undoLatest.rule.pattern, `prov-cap-${PROVISIONAL_ACTIVE_CAP + 1}`);
    const undoByPattern = removeRule({ cwd: tempDir, scope: 'project', idOrPattern: 'short-prov-reason' });
    assert.equal(undoByPattern.removed, true);
    assert.equal(undoByPattern.rule.pattern, 'short-prov-reason');
  });
});
