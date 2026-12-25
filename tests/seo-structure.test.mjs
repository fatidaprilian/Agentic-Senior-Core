import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentFilePath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(currentFilePath), '..');

describe('Technical SEO & Search Engineering Structure (asc-seo)', () => {
  const pluginDir = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core');
  const seoSkillDir = path.join(pluginDir, 'skills', 'asc-seo');
  const commandsDir = path.join(pluginDir, 'commands');

  it('keeps asc-seo/SKILL.md as a lean opt-in router (<= 150 lines) with smart mode, 3 tiers, allowlisted lookup, and anti-slop floor', async () => {
    const content = await fs.readFile(path.join(seoSkillDir, 'SKILL.md'), 'utf8');
    const lineCount = content.split('\n').length;

    assert.ok(lineCount <= 150, `asc-seo/SKILL.md must be <= 150 lines (currently ${lineCount})`);
    assert.match(content, /name:\s*asc-seo/);
    assert.match(content, /disable-model-invocation:\s*true/);
    assert.ok(content.includes('Audit-Only by Default'), 'Must default to audit-only for diagnostic prompts');
    assert.ok(content.includes('Build / Migration Mode'), 'Must support explicit build/migration mode');
    assert.ok(content.includes('Tier 1') && content.includes('Tier 2') && content.includes('Tier 3'), 'Must define 3 scale-proportional tiers');
    assert.ok(content.includes('asc preview') && content.includes('--seo'), 'Must route rendered checks through asc preview --seo');
    assert.ok(content.includes('developers.google.com/search/docs'), 'Must allowlist official Google Search Central docs');
    assert.ok(content.includes('Not checked:'), 'Must require Not checked: coverage boundary footer');
    assert.ok(content.includes('meta name="keywords"'), 'Must explicitly ban meta keywords');
    assert.ok(content.includes('FAQPage'), 'Must note retired FAQPage rich results');
    assert.ok(content.includes('llms.txt'), 'Must clarify llms.txt non-ranking status');
  });

  it('ensures all 3 asc-seo reference files exist, are substantive, and are linked in SKILL.md', async () => {
    const skillContent = await fs.readFile(path.join(seoSkillDir, 'SKILL.md'), 'utf8');
    const references = [
      'crawl-index-architecture.md',
      'metadata-schema-i18n.md',
      'cwv-verification-migrations.md',
    ];

    for (const ref of references) {
      const refPath = path.join(seoSkillDir, 'references', ref);
      const stat = await fs.stat(refPath).catch(() => null);
      assert.ok(stat !== null, `Reference file must exist: ${ref}`);
      assert.ok(stat.size > 800, `Reference file must be substantive: ${ref}`);
      assert.ok(skillContent.includes(`references/${ref}`), `asc-seo/SKILL.md must route to references/${ref}`);
    }

    const metaRef = await fs.readFile(path.join(seoSkillDir, 'references', 'metadata-schema-i18n.md'), 'utf8');
    assert.ok(metaRef.includes('Baseline verified:'), 'metadata-schema-i18n.md must carry dated verification baseline');
    assert.ok(metaRef.includes('May 2026'), 'metadata-schema-i18n.md must document FAQPage rich results retirement date');
  });

  it('verifies asc-seo command files and Codex opt-in metadata exist', async () => {
    const cmdMd = await fs.stat(path.join(commandsDir, 'asc-seo.md')).catch(() => null);
    const cmdToml = await fs.stat(path.join(commandsDir, 'asc-seo.toml')).catch(() => null);
    assert.ok(cmdMd !== null, 'commands/asc-seo.md must exist');
    assert.ok(cmdToml !== null, 'commands/asc-seo.toml must exist');

    const yaml = await fs.readFile(path.join(seoSkillDir, 'agents', 'openai.yaml'), 'utf8');
    assert.match(yaml, /display_name:\s*"ASC SEO"/);
    assert.match(yaml, /allow_implicit_invocation:\s*false/);
  });
});
