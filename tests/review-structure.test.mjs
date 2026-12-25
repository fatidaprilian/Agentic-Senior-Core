import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import fsSync from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const currentFilePath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(currentFilePath), '..');

function runPostEditHook(payload) {
  const hookPath = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'hooks', 'post-edit-enforce.js');
  const tmpCfg = fsSync.mkdtempSync(path.join(os.tmpdir(), 'asc-rev-cfg-'));
  try {
    return spawnSync(process.execPath, [hookPath], {
      input: JSON.stringify(payload),
      env: { ...process.env, ASC_CONFIG_HOME: tmpCfg },
      encoding: 'utf8',
      timeout: 8000,
    });
  } finally {
    fsSync.rmSync(tmpCfg, { recursive: true, force: true });
  }
}

describe('Clean Code, Review Standards & Cross-Stack Language Hygiene', () => {
  const pluginDir = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core');
  const reviewSkillDir = path.join(pluginDir, 'skills', 'asc-review');

  it('keeps asc-review/SKILL.md as a lean router <= 150 lines with universal Quality Floor', async () => {
    const content = await fs.readFile(path.join(reviewSkillDir, 'SKILL.md'), 'utf8');
    const lineCount = content.split('\n').length;

    assert.ok(
      lineCount <= 150,
      `asc-review/SKILL.md must stay <= 150 lines (currently ${lineCount})`
    );
    assert.ok(content.includes('## 1. The Universal Quality Floor'), 'Missing Quality Floor section');
    assert.ok(content.includes('## 2. On-Demand Reference Library'), 'Missing On-Demand Reference section');
    assert.ok(content.includes('## 3. Claim Verification Gate'), 'Missing Claim Verification Gate');
    assert.ok(content.includes('## 4. Operational Modes'), 'Missing Operational Modes');
    assert.ok(content.includes('## 5. Output Format'), 'Missing Output Format');
    assert.ok(content.includes('Cognitive Complexity <= 15'), 'Missing Cognitive Complexity ceiling');
    assert.ok(content.includes('CWE-404'), 'Missing CWE-404 resource disposal invariant');
    assert.ok(content.includes('CWE-915'), 'Missing CWE-915 DTO isolation invariant');
    assert.ok(content.includes('CWE-390'), 'Missing CWE-390 error integrity invariant');
  });

  it('provides exactly 4 substantive 1-hop references in asc-review/references/', async () => {
    const expectedRefs = [
      'clean-code-and-complexity.md',
      'concurrency-and-resources.md',
      'contracts-and-error-hygiene.md',
      'review-protocol.md',
    ];

    const actualEntries = await fs.readdir(path.join(reviewSkillDir, 'references'));
    assert.deepStrictEqual(
      actualEntries.slice().sort(),
      expectedRefs.slice().sort(),
      'asc-review/references/ must contain strictly the 4 universal engineering references'
    );

    for (const ref of expectedRefs) {
      const content = await fs.readFile(path.join(reviewSkillDir, 'references', ref), 'utf8');
      assert.ok(content.length > 800, `Reference ${ref} must have substantive guidance`);
      assert.ok(!content.includes('SAURAN'), `Contamination found in ${ref}`);
    }
  });

  it('enforces universal Clean Code invariants in always-on rules and asc-develop review gates', async () => {
    const rulesContent = await fs.readFile(path.join(pluginDir, 'rules', 'agentic-senior-core.md'), 'utf8');
    assert.ok(rulesContent.includes('Claim Evaluation Protocol'), 'Rule missing Claim Evaluation Protocol');
    assert.ok(
      rulesContent.includes('`AGREE`') && rulesContent.includes('`DISAGREE`') && rulesContent.includes('`UNKNOWN`'),
      'Rule must define AGREE, DISAGREE, and UNKNOWN verdicts'
    );
    assert.ok(rulesContent.includes('Override without capitulation'), 'Rule missing override without capitulation');
    assert.ok(rulesContent.includes('Bounded complexity & signatures'), 'Rule missing complexity limit');
    assert.ok(rulesContent.includes('Boundary typing & DTO isolation'), 'Rule missing DTO isolation');
    assert.ok(rulesContent.includes('Resource & async hygiene'), 'Rule missing resource/async hygiene');
    assert.ok(rulesContent.includes('Error integrity & human-by-design errors'), 'Rule missing error integrity');

    const orchContent = await fs.readFile(
      path.join(pluginDir, 'skills', 'asc-develop', 'references', 'subagent-orchestration.md'),
      'utf8'
    );
    assert.ok(orchContent.includes('CWE-915'), 'Subagent Pass 2 must enforce DTO isolation');
    assert.ok(orchContent.includes('CWE-404'), 'Subagent Pass 2 must enforce resource closure');
    assert.ok(orchContent.includes('cognitive complexity <= 15'), 'Subagent Pass 2 must enforce complexity ceiling');
  });

  it('catches Python/block comment noise and broad morphological hybrid words without false positives', async () => {
    const slopRaw = await fs.readFile(path.join(pluginDir, 'hooks', 'lib', 'known-ui-slop-patterns.json'), 'utf8');
    const catalog = JSON.parse(slopRaw);
    const byId = Object.fromEntries(catalog.patterns.map((p) => [p.id, new RegExp(p.regex, 'i')]));

    // Comment syntax parity (//, #, /*) without false-matching Markdown headings (### Step 1:)
    assert.ok(byId['code-decorative-banner'].test('# =================='), 'Should match Python # banner');
    assert.ok(byId['code-step-narration'].test('# Step 2: compute total'), 'Should match Python # step narration');
    assert.ok(byId['code-step-narration'].test('/* Step 3: save record */'), 'Should match block comment step narration');
    assert.strictEqual(byId['code-step-narration'].test('### Step 1: Define & Clarify'), false, 'Must NOT match Markdown ### heading');
    assert.strictEqual(byId['code-decorative-banner'].test('### ===== Heading'), false, 'Must NOT match Markdown ### heading banner');

    // Broad morphological Indonesian-English hybrids without false English hits
    for (const hybrid of ['meng-upload', 'mengupload', 'di-export', 'disubmit', 'terupdate', 'di-deploy', 'merender']) {
      const re = new RegExp(catalog.patterns.find((p) => p.id === 'copy-hybrid-neologism').regex, 'i');
      assert.ok(re.test(`Proses ${hybrid} selesai`), `Should catch hybrid word: ${hybrid}`);
    }
    for (const cleanEnglish of ['direct', 'display', 'disable', 'dispatch', 'metric', 'member', 'restart']) {
      const re = new RegExp(catalog.patterns.find((p) => p.id === 'copy-hybrid-neologism').regex, 'i');
      assert.strictEqual(re.test(`Call ${cleanEnglish} handler`), false, `False positive on valid English word: ${cleanEnglish}`);
    }
  });

  it('executes post-edit prose/comment checks on backend (.py, .cs) files while skipping test fixtures', () => {
    const pyRes = runPostEditHook({
      tool_name: 'Write',
      tool_input: {
        file_path: 'src/worker.py',
        content: '# ==================\n# Step 1: parse payload\ndef run():\n    pass\n',
      },
    });
    assert.strictEqual(pyRes.status, 0);
    assert.ok(pyRes.stdout.includes('[ASC Language/Comment Note]'), 'Python file should trigger comment hygiene note');

    const csRes = runPostEditHook({
      tool_name: 'Write',
      tool_input: {
        file_path: 'src/OrderService.cs',
        content: 'public class OrderService { public string Msg() => "Gagal mengupload berkas"; }\n',
      },
    });
    assert.strictEqual(csRes.status, 0);
    assert.ok(csRes.stdout.includes('[ASC Language/Comment Note]'), 'C# file should trigger hybrid language note');

    const testRes = runPostEditHook({
      tool_name: 'Write',
      tool_input: {
        file_path: 'tests/language.test.mjs',
        content: 'const sample = "Klik Simpan (Save) untuk mengupload";\n',
      },
    });
    assert.strictEqual(testRes.status, 0);
    assert.strictEqual(testRes.stdout.includes('[ASC Language/Comment Note]'), false, 'Test fixtures must not trigger false prose alerts');
  });

  it('self-scans all skill markdown prose outside quoted examples for banned buzzwords', async () => {
    const skillsDir = path.join(pluginDir, 'skills');
    const bannedWordsRe = /\b(seamlessly?|robust(?:ness)?|empowers?|supercharg(?:ed?|ing)|elevat(?:e|es|ed|ing)|cutting-edge|next-generation|blazing-fast|effortlessly?|delv(?:e|es|ing)|testament|pivotal|crucial|game-changing)\b/i;

    async function walk(dir, out = []) {
      const entries = await fs.readdir(dir, { withFileTypes: true });
      for (const e of entries) {
        const fp = path.join(dir, e.name);
        if (e.isDirectory()) await walk(fp, out);
        else if (e.name.endsWith('.md')) out.push(fp);
      }
      return out;
    }

    const mdFiles = await walk(skillsDir);
    for (const mdFile of mdFiles) {
      const rel = path.relative(skillsDir, mdFile).replace(/\\/g, '/');
      const lines = (await fs.readFile(mdFile, 'utf8')).split('\n');
      let inCodeBlock = false;
      for (let i = 0; i < lines.length; i++) {
        const line = lines[i];
        if (line.trim().startsWith('```')) {
          inCodeBlock = !inCodeBlock;
          continue;
        }
        if (inCodeBlock || line.includes('asc-prose: meta')) continue;
        // Strip inline backticks so documented anti-pattern examples inside code spans are excluded
        const proseOnly = line.replace(/`[^`]*`/g, '');
        assert.strictEqual(
          bannedWordsRe.test(proseOnly),
          false,
          `Banned buzzword found in ${rel}:${i + 1}: "${line.trim()}"`
        );
      }
    }
  });

  it('catches test tampering without workflow-gate.json and avoids false alerts on package version, migrations, or harness regexes', () => {
    const skipRes = runPostEditHook({
      tool_name: 'Edit',
      tool_input: {
        file_path: 'tests/sample.test.mjs',
        old_string: "it('validates invoice total', () => { assert.strictEqual(total, 100); });",
        new_string: "it.skip('validates invoice total', () => { assert.strictEqual(total, 100); });",
      },
    });
    assert.strictEqual(skipRes.status, 0);
    assert.match(skipRes.stdout, /\[ASC Test Integrity Alert\]/, 'Added test skip must trigger Test Integrity Alert without workflow-gate.json');

    const dropAssertRes = runPostEditHook({
      tool_name: 'Edit',
      tool_input: {
        file_path: 'tests/sample.test.mjs',
        old_string: "it('checks math', () => { assert.strictEqual(a, 1); assert.strictEqual(b, 2); });",
        new_string: "it('checks math', () => { assert.ok(a); });",
      },
    });
    assert.strictEqual(dropAssertRes.status, 0);
    assert.match(dropAssertRes.stdout, /\[ASC Test Integrity Alert\]/, 'Dropped/weakened assertion must trigger Test Integrity Alert');

    const pkgRes = runPostEditHook({
      tool_name: 'Write',
      tool_input: {
        file_path: 'package.json',
        content: JSON.stringify({ name: 'demo', version: '1.0.0', scripts: { test: 'node --test' } }, null, 2),
      },
    });
    assert.strictEqual(pkgRes.status, 0);
    assert.doesNotMatch(pkgRes.stdout, /New dependency added: version/, 'Metadata version field must not be treated as dependency');

    const migRes = runPostEditHook({
      tool_name: 'Write',
      tool_input: {
        file_path: 'benchmarks/tasks/gitlab-ci-db-migration/prompt.md',
        content: 'Fix the zero-downtime PostgreSQL migration plan.',
      },
    });
    assert.strictEqual(migRes.status, 0);
    assert.doesNotMatch(migRes.stdout, /\[ASC Living Doc\]/, 'Legacy 5-doc Living Doc nudge must be retired');

    const harnessRes = runPostEditHook({
      tool_name: 'Edit',
      tool_input: {
        file_path: 'benchmarks/harness/eval-15-units.mjs',
        old_string: 'const x = 1;',
        new_string: 'const BANNED = /seamless/i;',
      },
    });
    assert.strictEqual(harnessRes.status, 0);
    assert.doesNotMatch(harnessRes.stdout, /\[ASC Language\/Comment Note\]/, 'Benchmark harness regex definitions must be excluded from prose alerts');
  });

  it('keeps calibrated empirical rules free of unbacked claims and internal contradictions', async () => {
    const readSkillRef = (skill, ...segments) =>
      fs.readFile(path.join(pluginDir, 'skills', skill, ...segments), 'utf8');

    const [tddCycle, perfBudgets, flakyTests, regressionProof, uiSkill, dataToStructure, refSkill, devSkill, grounding] =
      await Promise.all([
        readSkillRef('asc-test', 'references', 'tdd-cycle.md'),
        readSkillRef('asc-test', 'references', 'performance-budgets.md'),
        readSkillRef('asc-test', 'references', 'flaky-tests.md'),
        readSkillRef('asc-test', 'references', 'regression-proof.md'),
        readSkillRef('asc-ui', 'SKILL.md'),
        readSkillRef('asc-ui', 'references', 'data-to-structure.md'),
        readSkillRef('asc-backend', 'SKILL.md'),
        readSkillRef('asc-develop', 'SKILL.md'),
        fs.readFile(path.join(repositoryRoot, 'docs', 'GROUNDING.md'), 'utf8'),
      ]);

    assert.equal(tddCycle.includes('30% of production breakages'), false, 'tdd-cycle.md must not cite unbacked 30% statistic');
    assert.ok(tddCycle.includes('Fucci'), 'tdd-cycle.md must ground incremental guidance in Fucci et al.');

    assert.ok(perfBudgets.includes('Argon2') && perfBudgets.includes('bcrypt'), 'performance-budgets.md must exempt password hashing routes');
    assert.equal(flakyTests.includes('50-Run Stress Loop Protocol'), false, 'flaky-tests.md must replace 50-run shell loop');
    assert.equal(flakyTests.includes('50 consecutive runs'), false, 'flaky-tests.md must not require 50 consecutive shell runs');
    assert.ok(flakyTests.includes('--repeat-each') && flakyTests.includes('-race'), 'flaky-tests.md must document native repeat/race flags');

    assert.ok(regressionProof.includes('post-hoc'), 'regression-proof.md must scope temporary revert check to post-hoc tests');

    assert.equal(uiSkill.includes('Choose either `border` OR `shadow-sm`, never both'), false, 'asc-ui/SKILL.md must allow border + shadow-sm');
    assert.ok(dataToStructure.includes('Compact Pricing Tiers'), 'data-to-structure.md must allow compact pricing tier cards');
    assert.ok(refSkill.includes('brownfield'), 'asc-backend/SKILL.md must preserve brownfield error envelopes');
    assert.equal(devSkill.includes('Tasks touching $\\ge 3$ files'), false, 'asc-develop/SKILL.md must not gate worktrees on >= 3 files');

    for (const citationId of [
      'arXiv:2310.13548',
      'usenixsecurity24/presentation/deng',
      '10.1109/TSE.2016.2616877',
      '10.1145/3382494.3410636',
    ]) {
      assert.ok(grounding.includes(citationId), `GROUNDING.md missing verified primary citation: ${citationId}`);
    }
  });

  it('enforces surface modes, CSS/DOM traps, caller-aware reviews, and zero-file debt scans', async () => {
    const readPluginFile = (...segments) =>
      fs.readFile(path.join(pluginDir, ...segments), 'utf8');

    const [rulesContent, ascSkill, uiSkill, statesA11y, responsiveCopy, reviewSkill, reviewProto] =
      await Promise.all([
        readPluginFile('rules', 'agentic-senior-core.md'),
        readPluginFile('skills', 'asc', 'SKILL.md'),
        readPluginFile('skills', 'asc-ui', 'SKILL.md'),
        readPluginFile('skills', 'asc-ui', 'references', 'states-and-a11y.md'),
        readPluginFile('skills', 'asc-ui', 'references', 'responsive-and-copy.md'),
        readPluginFile('skills', 'asc-review', 'SKILL.md'),
        readPluginFile('skills', 'asc-review', 'references', 'review-protocol.md'),
      ]);

    assert.ok(rulesContent.split('\n').length <= 110, 'Always-on rules file must stay <= 110 lines');
    assert.ok(rulesContent.includes('house component'), 'Ladder step 3 must prefer house components over native widgets');
    assert.ok(rulesContent.includes('grep all callers first'), 'Rules must require caller grep before shared refactors');
    assert.ok(rulesContent.includes('Closing disclosure:'), 'Rules must include closing disclosure of skipped/untested risks');

    assert.ok(uiSkill.includes('Operate') && uiSkill.includes('Read') && uiSkill.includes('Persuade'), 'asc-ui/SKILL.md must distinguish surface modes');
    assert.ok(uiSkill.includes('Refinement preserves; redesign replaces'), 'asc-ui/SKILL.md must enforce refinement scope preservation');
    assert.ok(uiSkill.includes('--audit') && uiSkill.includes('--scroll'), 'asc-ui/SKILL.md must reference --audit and --scroll preview flags');

    assert.ok(statesA11y.includes('Overlays Escape Overflow Ancestors'), 'states-and-a11y.md must guard overlays inside overflow ancestors');
    assert.ok(statesA11y.includes('0.01ms'), 'states-and-a11y.md must warn against global 0.01ms reduced-motion kills');
    assert.ok(statesA11y.includes('touch-action') && statesA11y.includes('pointercancel'), 'states-and-a11y.md must require touch gesture cleanup');

    assert.ok(responsiveCopy.includes('color: var(--foreground)'), 'responsive-and-copy.md must require color re-declaration on inverted subtrees');
    assert.ok(responsiveCopy.includes('Heading Spacing Asymmetry') && responsiveCopy.includes('text-wrap: balance'), 'responsive-and-copy.md must enforce heading spacing asymmetry and wrapping');

    assert.ok(reviewSkill.includes('Not checked:'), 'asc-review/SKILL.md must require Not checked: footer');
    assert.ok(reviewSkill.includes('grep callers'), 'asc-review/SKILL.md Mode 1 must grep callers outside the diff');
    assert.ok(reviewProto.includes('No Case, No Finding'), 'review-protocol.md must enforce concrete failing cases');
    assert.ok(reviewProto.includes('Not checked:'), 'review-protocol.md must enforce Not checked: footer');

    assert.ok(ascSkill.includes('git grep --no-index --exclude-standard') && ascSkill.includes('no-trigger'), 'asc/SKILL.md must support zero-file chat debt harvesting');
  });

  it('enforces local reasoning, pure domain core, anti-hidden-magic, and documentation boundaries across rules and skills', async () => {
    const readPluginFile = (...segments) =>
      fs.readFile(path.join(pluginDir, ...segments), 'utf8');

    const [rulesContent, reviewSkill, complexityRef, reviewProto, devSkill] = await Promise.all([
      readPluginFile('rules', 'agentic-senior-core.md'),
      readPluginFile('skills', 'asc-review', 'SKILL.md'),
      readPluginFile('skills', 'asc-review', 'references', 'clean-code-and-complexity.md'),
      readPluginFile('skills', 'asc-review', 'references', 'review-protocol.md'),
      readPluginFile('skills', 'asc-develop', 'SKILL.md'),
    ]);

    assert.ok(rulesContent.includes('load -> decide -> persist'), 'Rules must enforce local load -> decide -> persist flow');
    assert.ok(rulesContent.includes('intent-revealing domain names'), 'Rules must enforce intent-revealing domain naming');
    assert.ok(rulesContent.includes('hidden side effects'), 'Rules must flag hidden framework side effects');
    assert.ok(rulesContent.includes('Documentation boundary:'), 'Rules must define documentation boundary');

    assert.ok(reviewSkill.includes('Local Traceability & Pure Domain Core'), 'asc-review/SKILL.md must include Local Traceability invariant');
    assert.ok(complexityRef.includes('Scattered Flow / Action at a Distance'), 'clean-code-and-complexity.md must flag Scattered Flow smell');
    assert.ok(complexityRef.includes('Functional Core, Imperative Shell'), 'clean-code-and-complexity.md must document Functional Core, Imperative Shell');
    assert.ok(reviewProto.includes('Local Traceability Check'), 'review-protocol.md must include Local Traceability Check');
    assert.ok(devSkill.includes('Documentation Boundary:'), 'asc-develop/SKILL.md must include Documentation Boundary guidance');
  });

  it('enforces SSOT consistency rules across backend, review, develop, and fitness-function test guidance', async () => {
    const readPluginFile = (...segments) =>
      fs.readFile(path.join(pluginDir, ...segments), 'utf8');

    const [backendSkill, reviewSkill, testDesignRef, devSkill] = await Promise.all([
      readPluginFile('skills', 'asc-backend', 'SKILL.md'),
      readPluginFile('skills', 'asc-review', 'SKILL.md'),
      readPluginFile('skills', 'asc-test', 'references', 'test-design.md'),
      readPluginFile('skills', 'asc-develop', 'SKILL.md'),
    ]);

    assert.ok(backendSkill.includes('Schema & Enum Single Source of Truth:'), 'asc-backend/SKILL.md must define Schema & Enum Single Source of Truth');
    assert.ok(reviewSkill.includes('SSOT / Cross-File Drift'), 'asc-review/SKILL.md Mode 1 must check SSOT / Cross-File Drift');
    assert.ok(testDesignRef.includes('Architectural Fitness Functions & SSOT Consistency Tests'), 'test-design.md must document Architectural Fitness Functions');
    assert.ok(
      testDesignRef.includes('ArchUnitTS') && testDesignRef.includes('import-linter') && testDesignRef.includes('go-arch-lint') && testDesignRef.includes('oasdiff'),
      'test-design.md must include polyglot fitness function tooling examples'
    );
    assert.ok(devSkill.includes('SSOT/consistency assertions'), 'asc-develop/SKILL.md must wire SSOT/consistency assertions into quality gates');
  });

  it('enforces bounded review convergence and deterministic backend anti-hardcode / timeout gates', async () => {
    const readPluginFile = (...segments) =>
      fs.readFile(path.join(pluginDir, ...segments), 'utf8');

    const [reviewSkill, reviewProto, backendSkill] = await Promise.all([
      readPluginFile('skills', 'asc-review', 'SKILL.md'),
      readPluginFile('skills', 'asc-review', 'references', 'review-protocol.md'),
      readPluginFile('skills', 'asc-backend', 'SKILL.md'),
    ]);

    assert.ok(reviewSkill.split('\n').length <= 150, 'asc-review/SKILL.md must stay <= 150 lines');
    assert.ok(reviewSkill.includes('Approval Baseline & Pass Limits'), 'asc-review/SKILL.md must define Approval Baseline & Pass Limits');
    assert.ok(reviewSkill.includes('APPROVE') && reviewSkill.includes('Pass-2 Scope Freeze'), 'asc-review/SKILL.md must enforce Approve-by-Default and Pass-2 Scope Freeze');
    assert.ok(reviewSkill.includes('VERDICT: CLEAN / APPROVE'), 'asc-review/SKILL.md must include CLEAN / APPROVE verdict');

    assert.ok(reviewProto.includes('Re-Review Scope & Termination'), 'review-protocol.md must include Re-Review Scope & Termination');
    assert.ok(reviewProto.includes('Concrete Proof Rule'), 'review-protocol.md must include Concrete Proof Rule');
    assert.ok(reviewProto.includes('VERDICT: CLEAN / APPROVE'), 'review-protocol.md must include clean exit template');

    assert.ok(backendSkill.split('\n').length <= 150, 'asc-backend/SKILL.md must stay <= 150 lines');
    assert.ok(backendSkill.includes('Pre-Implementation Contract'), 'asc-backend/SKILL.md must include Pre-Implementation Contract');

    // Backend anti-hardcode and outbound timeout happy-path + failure-mode checks
    const mockRes = runPostEditHook({
      tool_name: 'Write',
      tool_input: {
        file_path: 'src/services/users.ts',
        content: 'export const mockUsers = [{ id: "1", name: "Alice" }];\n',
      },
    });
    assert.strictEqual(mockRes.status, 0);
    assert.match(mockRes.stdout, /Mock or dummy data literal/, 'Mock array in production service must trigger stub alert');

    const dummyIdRes = runPostEditHook({
      tool_name: 'Write',
      tool_input: {
        file_path: 'src/routes/orders.ts',
        content: "const userId = '123-abc';\nexport async function listOrders() { return userId; }\n",
      },
    });
    assert.strictEqual(dummyIdRes.status, 0);
    assert.match(dummyIdRes.stdout, /Hardcoded placeholder principal/, 'Dummy userId in route must trigger alert');

    const notImplRes = runPostEditHook({
      tool_name: 'Write',
      tool_input: {
        file_path: 'src/services/billing.ts',
        content: "export function charge() { throw new Error('not implemented'); }\n",
      },
    });
    assert.strictEqual(notImplRes.status, 0);
    assert.match(notImplRes.stdout, /Untracked NotImplemented/, 'Untracked not implemented error must trigger alert');

    const trackedStubRes = runPostEditHook({
      tool_name: 'Write',
      tool_input: {
        file_path: 'src/services/billing.ts',
        content: "export function charge() { throw new Error('not implemented'); // ASC-STUB: waiting on vendor [ASC-DEBT-042]\n}\n",
      },
    });
    assert.strictEqual(trackedStubRes.status, 0);
    assert.doesNotMatch(trackedStubRes.stdout, /Untracked NotImplemented/, 'Tracked ASC-STUB throw must pass cleanly');

    const noTimeoutJs = runPostEditHook({
      tool_name: 'Write',
      tool_input: {
        file_path: 'src/services/billing.ts',
        content: "export async function sync() { return fetch('https://api.example.com/pay'); }\n",
      },
    });
    assert.strictEqual(noTimeoutJs.status, 0);
    assert.match(noTimeoutJs.stdout, /\[ASC Backend Resilience\]/, 'fetch without timeout must trigger resilience note');

    const withTimeoutJs = runPostEditHook({
      tool_name: 'Write',
      tool_input: {
        file_path: 'src/services/billing.ts',
        content: "export async function sync() { return fetch('https://api.example.com/pay', { signal: AbortSignal.timeout(5000) }); }\n",
      },
    });
    assert.strictEqual(withTimeoutJs.status, 0);
    assert.doesNotMatch(withTimeoutJs.stdout, /\[ASC Backend Resilience\]/, 'fetch with AbortSignal.timeout must pass cleanly');

    const noTimeoutPy = runPostEditHook({
      tool_name: 'Write',
      tool_input: {
        file_path: 'src/worker.py',
        content: 'import requests\ndef pull(url):\n    return requests.get(url)\n',
      },
    });
    assert.strictEqual(noTimeoutPy.status, 0);
    assert.match(noTimeoutPy.stdout, /\[ASC Backend Resilience\]/, 'requests.get without timeout= must trigger note');

    const withTimeoutPy = runPostEditHook({
      tool_name: 'Write',
      tool_input: {
        file_path: 'src/worker.py',
        content: 'import requests\ndef pull(url):\n    return requests.get(url, timeout=5)\n',
      },
    });
    assert.strictEqual(withTimeoutPy.status, 0);
    assert.doesNotMatch(withTimeoutPy.stdout, /\[ASC Backend Resilience\]/, 'requests.get with timeout=5 must pass cleanly');

    const noTimeoutGo = runPostEditHook({
      tool_name: 'Write',
      tool_input: {
        file_path: 'src/client.go',
        content: 'package main\nimport "net/http"\nfunc call(u string) (*http.Response, error) { return http.Get(u) }\n',
      },
    });
    assert.strictEqual(noTimeoutGo.status, 0);
    assert.match(noTimeoutGo.stdout, /\[ASC Backend Resilience\]/, 'http.Get in Go must trigger resilience note');

    const testFixtureMock = runPostEditHook({
      tool_name: 'Write',
      tool_input: {
        file_path: 'tests/billing.test.ts',
        content: "export const mockUsers = [{ id: '1' }];\nconst userId = '123-abc';\nfetch('https://api.example.com/pay');\n",
      },
    });
    assert.strictEqual(testFixtureMock.status, 0);
    assert.doesNotMatch(testFixtureMock.stdout, /\[ASC Stub\/Fake-Done Alert\]|\[ASC Backend Resilience\]/, 'Test files must not trigger mock or timeout alerts');

    const benignSamples = runPostEditHook({
      tool_name: 'Write',
      tool_input: {
        file_path: 'src/services/metrics.ts',
        content: 'const samples = [];\nconst sampler = { rate: 0.1 };\n',
      },
    });
    assert.strictEqual(benignSamples.status, 0);
    assert.doesNotMatch(benignSamples.stdout, /Mock or dummy data literal/, 'Lowercase samples/sampler must not trigger mock literal alert');

    const trackedMockLiteral = runPostEditHook({
      tool_name: 'Write',
      tool_input: {
        file_path: 'src/services/users.ts',
        content: 'export const mockUsers = [{ id: "1" }]; // ASC-STUB: waiting on user API [ASC-DEBT-043]\n',
      },
    });
    assert.strictEqual(trackedMockLiteral.status, 0);
    assert.doesNotMatch(trackedMockLiteral.stdout, /Mock or dummy data literal/, 'Tracked ASC-STUB mock literal must pass cleanly');

    const methodFetchRes = runPostEditHook({
      tool_name: 'Write',
      tool_input: {
        file_path: 'src/services/orders.ts',
        content: 'export async function getOrder(id: string) { return orderCache.fetch(id); }\n',
      },
    });
    assert.strictEqual(methodFetchRes.status, 0);
    assert.doesNotMatch(methodFetchRes.stdout, /\[ASC Backend Resilience\]/, 'Method calls like orderCache.fetch() must not trigger HTTP timeout alert');
  });
});
