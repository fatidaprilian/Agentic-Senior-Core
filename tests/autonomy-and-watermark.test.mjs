import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { execFileSync, spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import opencodePlugin from '../lib/opencode-plugin/agentic-senior-core.js';

const requireCJS = createRequire(import.meta.url);
const currentFilePath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(currentFilePath), '..');
const pluginDir = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core');

const {
  trackTurnBlastRadius,
  resetTurnBlastRadius,
  recordAuditWatermark,
  getAuditWatermarkContext,
} = requireCJS(path.join(pluginDir, 'hooks', 'core', 'evidence-store.cjs'));

describe('Adaptive Autonomy Gate, Idea Pre-Mortem & Cross-Session Audit Watermark', () => {
  it('documents Idea Pre-Mortem, 3-Tier Adaptive Autonomy, and Cross-Session Watermark across rules and skills', async () => {
    const rules = await fs.readFile(path.join(pluginDir, 'rules', 'agentic-senior-core.md'), 'utf8');
    const plans = await fs.readFile(path.join(pluginDir, 'skills', 'asc-develop', 'references', 'execution-plans.md'), 'utf8');
    const devSkill = await fs.readFile(path.join(pluginDir, 'skills', 'asc-develop', 'SKILL.md'), 'utf8');
    const reviewSkill = await fs.readFile(path.join(pluginDir, 'skills', 'asc-review', 'SKILL.md'), 'utf8');
    const reviewProto = await fs.readFile(path.join(pluginDir, 'skills', 'asc-review', 'references', 'review-protocol.md'), 'utf8');

    assert.ok(rules.includes('pre-mortem'), 'rules must enforce Idea Pre-Mortem for open-ended proposals');
    assert.ok(rules.includes('Adaptive autonomy & slice checkpoints'), 'rules must enforce slice checkpoints');
    assert.ok(rules.includes('/asc-qa'), 'rules must list opt-in /asc-qa');
    assert.ok(rules.includes('/asc-seo'), 'rules must list opt-in /asc-seo');

    assert.ok(plans.includes('Adaptive Autonomy Gate (3 Tiers)'), 'execution-plans.md must define 3-Tier Autonomy Gate');
    assert.ok(plans.includes('Slice-Gated Execution'), 'execution-plans.md must use Slice-Gated Execution');
    assert.ok(devSkill.includes('3-Tier Adaptive Autonomy Gate'), 'asc-develop/SKILL.md must route to 3-Tier gate');

    assert.ok(reviewSkill.includes('Cross-Session Audit Watermark'), 'asc-review/SKILL.md must describe watermark convergence');
    assert.ok(reviewProto.includes('Cross-Session Convergence'), 'review-protocol.md must separate bug proofs from style polish');
  });

  it('triggers blast-radius checkpoint advisory out-of-repo once threshold is met and resets cleanly', async () => {
    const prevConfigHome = process.env.ASC_CONFIG_HOME;
    const tmpCfg = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-br-cfg-'));
    const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-br-repo-'));
    process.env.ASC_CONFIG_HOME = tmpCfg;

    try {
      const beforeRootEntries = await fs.readdir(tmpRepo);

      for (let i = 1; i <= 4; i++) {
        const res = trackTurnBlastRadius(tmpRepo, path.join(tmpRepo, `src/file${i}.ts`), 20);
        assert.equal(res.triggered, false, `Should not trigger at ${i} files`);
      }
      const fifth = trackTurnBlastRadius(tmpRepo, path.join(tmpRepo, 'src/file5.ts'), 20);
      assert.equal(fifth.triggered, true, 'Must trigger on 5th unique production file');
      assert.equal(fifth.fileCount, 5);

      const sixth = trackTurnBlastRadius(tmpRepo, path.join(tmpRepo, 'src/file6.ts'), 20);
      assert.equal(sixth.triggered, false, 'Must trigger only once per turn before reset');

      resetTurnBlastRadius(tmpRepo);
      const bigLoc = trackTurnBlastRadius(tmpRepo, path.join(tmpRepo, 'src/large.ts'), 260);
      assert.equal(bigLoc.triggered, true, 'Must trigger when net LOC reaches 250');

      const afterRootEntries = await fs.readdir(tmpRepo);
      assert.deepStrictEqual(afterRootEntries, beforeRootEntries, 'Blast-radius tracking must leave zero files in project root');
    } finally {
      if (prevConfigHome === undefined) delete process.env.ASC_CONFIG_HOME;
      else process.env.ASC_CONFIG_HOME = prevConfigHome;
      await fs.rm(tmpCfg, { recursive: true, force: true });
      await fs.rm(tmpRepo, { recursive: true, force: true });
    }
  });

  it('persists Cross-Session Audit Watermark out-of-repo, matches same HEAD, and clears on new commit', async () => {
    const prevConfigHome = process.env.ASC_CONFIG_HOME;
    const tmpCfg = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-wm-cfg-'));
    const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-wm-repo-'));
    process.env.ASC_CONFIG_HOME = tmpCfg;

    try {
      execFileSync('git', ['init'], { cwd: tmpRepo, stdio: 'ignore' });
      execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: tmpRepo, stdio: 'ignore' });
      execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: tmpRepo, stdio: 'ignore' });
      await fs.writeFile(path.join(tmpRepo, 'app.js'), 'export const ok = true;\n', 'utf8');
      execFileSync('git', ['add', 'app.js'], { cwd: tmpRepo, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'init'], { cwd: tmpRepo, stdio: 'ignore' });

      const wm = recordAuditWatermark(tmpRepo, { scope: 'diff', verdict: 'CLEAN / APPROVE', host: 'claude', blockingCount: 0 });
      assert.ok(wm && wm.commitSha, 'Watermark must record current HEAD short SHA');

      const ctxSameHead = getAuditWatermarkContext(tmpRepo);
      assert.ok(ctxSameHead.includes('[ASC Audit Watermark]'), 'Must emit watermark hint on same commit');
      assert.ok(ctxSameHead.includes(wm.commitSha), 'Hint must reference reviewed commit SHA');

      const rootEntries = await fs.readdir(tmpRepo);
      assert.deepStrictEqual(rootEntries.sort(), ['.git', 'app.js'], 'Watermark must never write into project root');

      await fs.writeFile(path.join(tmpRepo, 'feature.js'), 'export const extra = 1;\n', 'utf8');
      execFileSync('git', ['add', 'feature.js'], { cwd: tmpRepo, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'add feature'], { cwd: tmpRepo, stdio: 'ignore' });

      const ctxNewHead = getAuditWatermarkContext(tmpRepo);
      assert.equal(ctxNewHead, '', 'Watermark hint must clear when HEAD moves to a new commit');
    } finally {
      if (prevConfigHome === undefined) delete process.env.ASC_CONFIG_HOME;
      else process.env.ASC_CONFIG_HOME = prevConfigHome;
      await fs.rm(tmpCfg, { recursive: true, force: true });
      await fs.rm(tmpRepo, { recursive: true, force: true });
    }
  });

  it('syncs audit watermark across Antigravity stop/session-start hooks and OpenCode V2 context hook', async () => {
    const prevConfigHome = process.env.ASC_CONFIG_HOME;
    const tmpCfg = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-parity-cfg-'));
    const tmpRepo = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-parity-repo-'));
    process.env.ASC_CONFIG_HOME = tmpCfg;

    try {
      execFileSync('git', ['init'], { cwd: tmpRepo, stdio: 'ignore' });
      execFileSync('git', ['config', 'user.email', 'test@example.com'], { cwd: tmpRepo, stdio: 'ignore' });
      execFileSync('git', ['config', 'user.name', 'Test User'], { cwd: tmpRepo, stdio: 'ignore' });
      await fs.writeFile(path.join(tmpRepo, 'index.js'), 'export const x = 1;\n', 'utf8');
      execFileSync('git', ['add', 'index.js'], { cwd: tmpRepo, stdio: 'ignore' });
      execFileSync('git', ['commit', '-m', 'init'], { cwd: tmpRepo, stdio: 'ignore' });

      const transcriptPath = path.join(tmpCfg, 'agy-transcript.jsonl');
      const steps = [
        { type: 'USER_INPUT', content: 'Review this code for bugs.' },
        { type: 'PLANNER_RESPONSE', tool_calls: [{ name: 'read_file', args: { Path: path.join(pluginDir, 'skills', 'asc-review', 'SKILL.md') } }] },
        { type: 'PLANNER_RESPONSE', content: 'VERDICT: CLEAN / APPROVE\nChecked: index.js\nVerified: node --test (exit code 0)\nNot checked: none' },
      ];
      await fs.writeFile(transcriptPath, steps.map((s) => JSON.stringify(s)).join('\n') + '\n', 'utf8');

      const stopRes = spawnSync(process.execPath, [path.join(pluginDir, 'hooks', 'hosts', 'antigravity', 'stop-verify-gate.js')], {
        env: { ...process.env, ASC_CONFIG_HOME: tmpCfg },
        input: JSON.stringify({
          fullyIdle: true,
          terminationReason: 'NO_TOOL_CALL',
          executionNum: 1,
          workspacePaths: [tmpRepo],
          transcriptPath,
        }),
        encoding: 'utf8',
        timeout: 5000,
      });
      assert.equal(stopRes.status, 0);
      assert.equal(JSON.parse(stopRes.stdout.trim()).decision, 'allow');

      const startRes = spawnSync(process.execPath, [path.join(pluginDir, 'hooks', 'hosts', 'antigravity', 'session-start.js')], {
        env: { ...process.env, ASC_CONFIG_HOME: tmpCfg },
        input: JSON.stringify({ workspacePaths: [tmpRepo], invocationNum: 0 }),
        encoding: 'utf8',
        timeout: 5000,
      });
      assert.equal(startRes.status, 0);
      const startJson = JSON.parse(startRes.stdout.trim());
      assert.ok(Array.isArray(startJson.injectSteps), 'Antigravity session-start must return injectSteps');
      const startText = startJson.injectSteps.map((s) => s.content || (s.systemMessage && s.systemMessage.content) || JSON.stringify(s)).join('\n');
      assert.ok(startText.includes('[ASC Audit Watermark]'), 'Antigravity session-start must inject recorded audit watermark');

      const hooks = {};
      await opencodePlugin.setup({
        directory: tmpRepo,
        session: {
          hook: async (name, fn) => { hooks[name] = fn; },
        },
      });
      const ocEvent = { system: [] };
      hooks.context(ocEvent);
      const ocText = ocEvent.system.map((item) => item.text || '').join('\n');
      assert.ok(ocText.includes('pre-mortem'), 'OpenCode guardrails must include pre-mortem rule');
      assert.ok(ocText.includes('Tier-2 tasks'), 'OpenCode guardrails must include Tier-2 slice rule');
      assert.ok(ocText.includes('[ASC Audit Watermark]'), 'OpenCode session.context must inject recorded audit watermark');
    } finally {
      if (prevConfigHome === undefined) delete process.env.ASC_CONFIG_HOME;
      else process.env.ASC_CONFIG_HOME = prevConfigHome;
      await fs.rm(tmpCfg, { recursive: true, force: true });
      await fs.rm(tmpRepo, { recursive: true, force: true });
    }
  });
});
