import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentFilePath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(currentFilePath), '..');

describe('Routing Evaluation & Skill Trigger Disambiguation', () => {
  const pluginDir = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core');
  const skillsDir = path.join(pluginDir, 'skills');
  const allSkills = ['asc', 'asc-develop', 'asc-review', 'asc-test', 'asc-backend', 'asc-deploy', 'asc-ui', 'asc-pentest', 'asc-qa', 'asc-seo'];

  it('validates eval/routing-eval.json dataset integrity', async () => {
    const evalPath = path.join(repositoryRoot, 'eval', 'routing-eval.json');
    const raw = await fs.readFile(evalPath, 'utf8');
    const data = JSON.parse(raw);

    assert.ok(Array.isArray(data.cases), 'eval dataset must contain cases array');
    assert.strictEqual(data.cases.length, 66, 'must contain exactly 66 evaluation cases');

    const counts = {};
    for (const c of data.cases) {
      assert.ok(c.id, 'case must have id');
      assert.ok(c.prompt, 'case must have prompt');
      assert.ok(allSkills.includes(c.expected_skill), `case ${c.id} has valid expected_skill`);
      counts[c.expected_skill] = (counts[c.expected_skill] || 0) + 1;
    }

    // Verify all 10 skills are adequately represented
    for (const skill of allSkills) {
      assert.ok(
        (counts[skill] || 0) >= 6,
        `Skill ${skill} must have at least 6 test cases in eval dataset`
      );
    }

    // Verify system-design.md exists and is linked from asc-backend/SKILL.md
    const backendSkill = await fs.readFile(path.join(skillsDir, 'asc-backend', 'SKILL.md'), 'utf8');
    const systemDesignRef = await fs.stat(path.join(skillsDir, 'asc-backend', 'references', 'system-design.md')).catch(() => null);
    assert.ok(systemDesignRef && systemDesignRef.size > 500, 'asc-backend/references/system-design.md must exist');
    assert.ok(backendSkill.includes('references/system-design.md'), 'asc-backend/SKILL.md must route to references/system-design.md');
  });

  it('verifies skill descriptions adhere to trigger-only discipline', async () => {
    for (const skill of allSkills) {
      const skillFile = path.join(skillsDir, skill, 'SKILL.md');
      const content = await fs.readFile(skillFile, 'utf8');

      // Extract frontmatter description without capturing sibling YAML keys
      const descMatch = content.match(/description:\s*>([\s\S]*?)(?:\r?\n[a-zA-Z0-9_-]+:|---)/);
      assert.ok(descMatch, `Skill ${skill} must have frontmatter description`);

      const descText = descMatch[1].trim().replace(/\s+/g, ' ');

      // Length budget: under 650 characters (concise for prompt cache)
      assert.ok(
        descText.length <= 650,
        `Skill ${skill} description is ${descText.length} chars (must be <= 650)`
      );

      // Ban workflow summary phrases in description
      assert.strictEqual(
        /Handles\s+[A-Z]/i.test(descText),
        false,
        `Skill ${skill} description must not contain 'Handles ...' workflow summary`
      );
      assert.strictEqual(
        /Covers\s+[A-Z]/i.test(descText),
        false,
        `Skill ${skill} description must not contain 'Covers ...' workflow summary`
      );

      // Must start with trigger condition
      assert.ok(
        descText.startsWith('Trigger this skill when') || descText.startsWith('Trigger when'),
        `Skill ${skill} description must start with 'Trigger this skill when'`
      );
    }
  });

  it('ensures no conflicting trigger overlap between testing, UI, backend, and deploy skills', async () => {
    const readSkillDesc = async (skill) => {
      const content = await fs.readFile(path.join(skillsDir, skill, 'SKILL.md'), 'utf8');
      const match = content.match(/description:\s*>([\s\S]*?)---/);
      return match ? match[1].toLowerCase() : '';
    };

    const testDesc = await readSkillDesc('asc-test');
    const backendDesc = await readSkillDesc('asc-backend');
    const deployDesc = await readSkillDesc('asc-deploy');
    const uiDesc = await readSkillDesc('asc-ui');

    // asc-backend & asc-deploy must NOT contain testing triggers
    assert.strictEqual(backendDesc.includes('write a test'), false, 'asc-backend must not trigger on "write a test"');
    assert.strictEqual(backendDesc.includes('bikin tes'), false, 'asc-backend must not trigger on "bikin tes"');
    assert.strictEqual(backendDesc.includes('unit test'), false, 'asc-backend must not trigger on "unit test"');
    assert.strictEqual(deployDesc.includes('write a test'), false, 'asc-deploy must not trigger on "write a test"');

    // asc-backend & asc-deploy must NOT contain UI layout triggers
    assert.strictEqual(backendDesc.includes('frontend layouts'), false, 'asc-backend must not trigger on "frontend layouts"');
    assert.strictEqual(backendDesc.includes('broken on mobile'), false, 'asc-backend must not trigger on "broken on mobile"');
    assert.strictEqual(deployDesc.includes('broken on mobile'), false, 'asc-deploy must not trigger on "broken on mobile"');

    // asc-backend vs asc-deploy trigger separation
    assert.strictEqual(backendDesc.includes('vercel'), false, 'asc-backend must not own Vercel deploy triggers');
    assert.strictEqual(backendDesc.includes('cpanel'), false, 'asc-backend must not own cPanel deploy triggers');
    assert.strictEqual(deployDesc.includes('sql queries'), false, 'asc-deploy must not own SQL query triggers');
    assert.ok(deployDesc.includes('vercel') && deployDesc.includes('cpanel') && deployDesc.includes('coolify'), 'asc-deploy owns hosting/deploy triggers');

    // asc-ui owns mobile and UI
    assert.ok(uiDesc.includes('broken on mobile') || uiDesc.includes('tampilan di hp rusak'), 'asc-ui owns mobile UI');

    // asc-test owns testing triggers
    assert.ok(testDesc.includes('write a test'), 'asc-test owns "write a test"');
    assert.ok(testDesc.includes('bikin tes'), 'asc-test owns "bikin tes"');

    // asc-review vs asc-pentest trigger separation
    const revDesc = await readSkillDesc('asc-review');
    const penDesc = await readSkillDesc('asc-pentest');
    assert.strictEqual(revDesc.includes('pentest this'), false, 'asc-review must not own dynamic pentest trigger');
    assert.strictEqual(revDesc.includes('audit dast'), false, 'asc-review must not own DAST trigger');
    assert.strictEqual(revDesc.includes('fuzz this endpoint'), false, 'asc-review must not own fuzzing trigger');
    assert.strictEqual(penDesc.includes('"security scan"'), false, 'asc-pentest must not duplicate generic "security scan"');
    assert.strictEqual(penDesc.includes('review this code'), false, 'asc-pentest must not own static code review trigger');
    assert.ok(penDesc.includes('pentest this') && penDesc.includes('audit dast'), 'asc-pentest owns dynamic DAST triggers');

    // asc-qa separation from asc-test, asc-review, and asc-pentest
    const qaDesc = await readSkillDesc('asc-qa');
    assert.strictEqual(qaDesc.includes('write a test'), false, 'asc-qa must not own unit/spec authoring trigger');
    assert.strictEqual(qaDesc.includes('review this code'), false, 'asc-qa must not own static code review trigger');
    assert.strictEqual(qaDesc.includes('pentest this'), false, 'asc-qa must not own dynamic pentest trigger');
    assert.ok(qaDesc.includes('exploratory qa') && qaDesc.includes('release readiness'), 'asc-qa owns exploratory QA and release readiness triggers');

    // asc-seo separation from test, review, pentest, qa, and ui
    const seoDesc = await readSkillDesc('asc-seo');
    assert.strictEqual(seoDesc.includes('write a test'), false, 'asc-seo must not own unit/spec authoring trigger');
    assert.strictEqual(seoDesc.includes('review this code'), false, 'asc-seo must not own static code review trigger');
    assert.strictEqual(seoDesc.includes('pentest this'), false, 'asc-seo must not own dynamic pentest trigger');
    assert.strictEqual(seoDesc.includes('exploratory qa'), false, 'asc-seo must not own exploratory QA trigger');
    assert.strictEqual(seoDesc.includes('broken on mobile'), false, 'asc-seo must not own mobile layout trigger');
    assert.ok(seoDesc.includes('audit seo') && seoDesc.includes('technical seo'), 'asc-seo owns technical SEO audit triggers');

    // asc-develop vs asc-backend endpoint trigger separation and asc meta routing triggers
    const devDesc = await readSkillDesc('asc-develop');
    const ascDesc = await readSkillDesc('asc');
    assert.strictEqual(devDesc.includes('build this endpoint'), false, 'asc-develop must not own "build this endpoint"');
    assert.strictEqual(devDesc.includes('bikin endpoint'), false, 'asc-develop must not own "bikin endpoint"');
    assert.strictEqual(devDesc.includes('creating an endpoint'), false, 'asc-develop must not own "creating an endpoint"');
    assert.ok(backendDesc.includes('build this endpoint') && backendDesc.includes('bikin endpoint'), 'asc-backend owns endpoint creation triggers');
    assert.ok(ascDesc.includes('which skill should i use') && ascDesc.includes('daftar skill'), 'asc owns skill routing map triggers');
  });
});

