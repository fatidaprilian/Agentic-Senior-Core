import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentFilePath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(currentFilePath), '..');

describe('Exploratory QA & Release Readiness Structure (asc-qa)', () => {
  const pluginDir = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core');
  const qaSkillDir = path.join(pluginDir, 'skills', 'asc-qa');
  const commandsDir = path.join(pluginDir, 'commands');

  it('keeps asc-qa/SKILL.md as a lean opt-in router (<= 150 lines) with browser discovery ladder and 3 tiers', async () => {
    const content = await fs.readFile(path.join(qaSkillDir, 'SKILL.md'), 'utf8');
    const lineCount = content.split('\n').length;

    assert.ok(lineCount <= 150, `asc-qa/SKILL.md must be <= 150 lines (currently ${lineCount})`);
    assert.match(content, /name:\s*asc-qa/);
    assert.match(content, /disable-model-invocation:\s*true/);
    assert.ok(content.includes('Audit-Only by Default'), 'Must default to read-only audit mode');
    assert.ok(content.includes('Browser Discovery & Execution Ladder'), 'Must define browser discovery ladder');
    assert.ok(content.includes('Quick') && content.includes('Standard') && content.includes('Exhaustive'), 'Must define 3 execution tiers');
    assert.ok(content.includes('asc preview'), 'Must reuse installed system browsers via asc preview');
    assert.ok(content.includes('@playwright/cli'), 'Must offer Playwright only when no browser is installed');
  });

  it('ensures all 3 asc-qa reference files exist and are linked in SKILL.md', async () => {
    const skillContent = await fs.readFile(path.join(qaSkillDir, 'SKILL.md'), 'utf8');
    const references = [
      'exploratory-charters.md',
      'browser-and-evidence.md',
      'release-readiness.md',
    ];

    for (const ref of references) {
      const refPath = path.join(qaSkillDir, 'references', ref);
      const stat = await fs.stat(refPath).catch(() => null);
      assert.ok(stat !== null, `Reference file must exist: ${ref}`);
      assert.ok(stat.size > 400, `Reference file must be substantive: ${ref}`);
      assert.ok(skillContent.includes(`references/${ref}`), `asc-qa/SKILL.md must route to references/${ref}`);
    }
  });

  it('verifies asc-qa command files and Codex opt-in metadata exist', async () => {
    const cmdMd = await fs.stat(path.join(commandsDir, 'asc-qa.md')).catch(() => null);
    const cmdToml = await fs.stat(path.join(commandsDir, 'asc-qa.toml')).catch(() => null);
    assert.ok(cmdMd !== null, 'commands/asc-qa.md must exist');
    assert.ok(cmdToml !== null, 'commands/asc-qa.toml must exist');

    const yaml = await fs.readFile(path.join(qaSkillDir, 'agents', 'openai.yaml'), 'utf8');
    assert.match(yaml, /display_name:\s*"ASC QA"/);
    assert.match(yaml, /allow_implicit_invocation:\s*false/);
  });

  it('links live exploratory QA and Go/No-Go sign-off from asc-test/references/uat.md', async () => {
    const uat = await fs.readFile(path.join(pluginDir, 'skills', 'asc-test', 'references', 'uat.md'), 'utf8');
    assert.ok(uat.includes('/asc-qa'), 'uat.md should cross-reference opt-in /asc-qa');
  });
});
