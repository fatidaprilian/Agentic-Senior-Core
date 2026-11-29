import { describe, it, beforeEach, afterEach } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';

import {
  getProjectHash as getPrefProjectHash,
  addRule,
} from '../lib/core/adaptive-preferences.mjs';
import opencodePlugin from '../lib/opencode-plugin/agentic-senior-core.js';
import { runInsightsCommand } from '../lib/cli/commands/insights.mjs';
import { runLearnCommand } from '../lib/cli/commands/learn.mjs';
import { runProfileCommand } from '../lib/cli/commands/profile.mjs';

const requireCJS = createRequire(import.meta.url);
const pathUtil = requireCJS('../.agents/plugins/agentic-senior-core/hooks/path-util.cjs');
const evidenceStore = requireCJS('../.agents/plugins/agentic-senior-core/hooks/core/evidence-store.cjs');
const { evaluatePreTool } = requireCJS('../.agents/plugins/agentic-senior-core/hooks/core/pre-tool-eval.cjs');
const { evaluateSingleEdit } = requireCJS('../.agents/plugins/agentic-senior-core/hooks/core/post-edit-eval.cjs');
const { evaluateSingleDedup } = requireCJS('../.agents/plugins/agentic-senior-core/hooks/core/dedup-eval.cjs');
const { buildSessionContext, resolvePluginRoot } = requireCJS('../.agents/plugins/agentic-senior-core/hooks/core/session-context.cjs');
const { scanCodebaseProfile } = requireCJS('../.agents/plugins/agentic-senior-core/hooks/codebase-profiler.cjs');

describe('Priority #5: Repo Identity Key, Evidence Log, 3-Outcome Tuning & Cross-Host Learning', () => {
  let tmpRoot;
  let cfgHome;
  let prevCfgHome;
  let prevLearnMode;

  beforeEach(() => {
    tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-p5-ws-'));
    cfgHome = fs.mkdtempSync(path.join(os.tmpdir(), 'asc-p5-cfg-'));
    prevCfgHome = process.env.ASC_CONFIG_HOME;
    prevLearnMode = process.env.ASC_LEARN_MODE;
    process.env.ASC_CONFIG_HOME = cfgHome;
    delete process.env.ASC_LEARN_MODE;
  });

  afterEach(() => {
    if (prevCfgHome === undefined) delete process.env.ASC_CONFIG_HOME;
    else process.env.ASC_CONFIG_HOME = prevCfgHome;
    if (prevLearnMode === undefined) delete process.env.ASC_LEARN_MODE;
    else process.env.ASC_LEARN_MODE = prevLearnMode;
    fs.rmSync(tmpRoot, { recursive: true, force: true });
    fs.rmSync(cfgHome, { recursive: true, force: true });
  });

  function makeGitRepo(dirPath, remoteUrl) {
    const gitDir = path.join(dirPath, '.git');
    fs.mkdirSync(gitDir, { recursive: true });
    const cfg = remoteUrl ? `[remote "origin"]\n\turl = ${remoteUrl}\n` : '[core]\n\tbare = false\n';
    fs.writeFileSync(path.join(gitDir, 'config'), cfg, 'utf8');
  }

  it('unifies project hashes across clones, credentials-stripped remotes, and git worktrees while isolating distinct repos', () => {
    const cloneA = path.join(tmpRoot, 'clone-a');
    const cloneB = path.join(tmpRoot, 'clone-b');
    const otherRepo = path.join(tmpRoot, 'other-repo');
    makeGitRepo(cloneA, 'https://alice:topsecret@github.com/Acme/Payments.git');
    makeGitRepo(cloneB, 'git@github.com:acme/payments.git');
    makeGitRepo(otherRepo, 'https://github.com/Acme/Billing.git');

    const idA = pathUtil.resolveRepoIdentity(cloneA);
    const idB = pathUtil.resolveRepoIdentity(cloneB);
    const idOther = pathUtil.resolveRepoIdentity(otherRepo);

    assert.equal(idA.source, 'remote');
    assert.equal(idA.hash, idB.hash);
    assert.equal(idA.key.includes('topsecret'), false);
    assert.equal(idA.key.includes('alice'), false);
    assert.notEqual(idA.hash, idOther.hash);
    assert.equal(getPrefProjectHash(cloneA), idA.hash);

    // Local git worktree without remote shares git-common-dir hash with main worktree
    const mainLocal = path.join(tmpRoot, 'local-main');
    const worktreeLocal = path.join(tmpRoot, 'local-wt');
    makeGitRepo(mainLocal, '');
    const wtGitDir = path.join(mainLocal, '.git', 'worktrees', 'feat-x');
    fs.mkdirSync(wtGitDir, { recursive: true });
    fs.writeFileSync(path.join(wtGitDir, 'commondir'), '../..\n', 'utf8');
    fs.mkdirSync(worktreeLocal, { recursive: true });
    fs.writeFileSync(path.join(worktreeLocal, '.git'), `gitdir: ${wtGitDir}\n`, 'utf8');

    const mainId = pathUtil.resolveRepoIdentity(mainLocal);
    const wtId = pathUtil.resolveRepoIdentity(worktreeLocal);
    assert.equal(mainId.source, 'git-common-dir');
    assert.equal(wtId.source, 'git-common-dir');
    assert.equal(mainId.hash, wtId.hash);
  });

  it('propagates cached profile and frozen preferences to OpenCode across cloned folders of the same repo', async () => {
    const cloneAntigravity = path.join(tmpRoot, 'repo-agy');
    const cloneOpencode = path.join(tmpRoot, 'repo-opencode');
    makeGitRepo(cloneAntigravity, 'https://github.com/acme/shared-service.git');
    makeGitRepo(cloneOpencode, 'git@github.com:acme/shared-service.git');

    const projDir = pathUtil.getProjectConfigDir(cloneAntigravity);
    fs.mkdirSync(projDir, { recursive: true });
    fs.writeFileSync(path.join(projDir, 'codebase-profile.json'), JSON.stringify({
      languages: ['ts'],
      formatted: '[ASC Codebase Profile]\nStack: ts',
    }), 'utf8');

    addRule({
      cwd: cloneAntigravity,
      scope: 'project',
      rule: { pattern: 'zod-validation', type: 'taste', reason: 'Validate controller DTOs with zod', contextFree: true },
    });

    let capturedSystem = [];
    const mockCtx = {
      location: { directory: cloneOpencode },
      session: {
        hook: async (eventName, handler) => {
          if (eventName === 'context') {
            const event = { system: [] };
            handler(event);
            capturedSystem = event.system;
          }
        },
      },
    };
    await opencodePlugin.setup(mockCtx);
    const joined = capturedSystem.map((s) => s.text || s).join('\n');
    assert.match(joined, /\[ASC Codebase Profile\]/);
    assert.match(joined, /Validate controller DTOs with zod/);
  });

  it('keeps learning ON by default, validates event schema, rotates to 2000 lines, and supports off/ephemeral/clear', () => {
    const ws = path.join(tmpRoot, 'proj-5a');
    fs.mkdirSync(ws, { recursive: true });

    assert.equal(evidenceStore.getLearningMode(ws), 'on');
    assert.equal(evidenceStore.recordEvidence(ws, { kind: 'arbitrary_noise' }).recorded, false);
    assert.equal(evidenceStore.recordEvidence(ws, { kind: 'hook_outcome', outcome: 'maybe' }).recorded, false);

    // Measure average append latency and enforce 2,000 line cap across 2,050 appends
    const start = performance.now();
    for (let i = 0; i < 2050; i++) {
      evidenceStore.recordEvidence(ws, {
        kind: 'hook_hit',
        rule: 'writing-gate-length',
        severity: 'block',
        target: `f${i}.ts`,
      });
    }
    const avgMs = (performance.now() - start) / 2050;
    assert.ok(avgMs < 5, `Average append latency should be minimal, got ${avgMs.toFixed(2)}ms`);

    const evPath = evidenceStore.getEvidencePath(ws);
    const linesAfter = fs.readFileSync(evPath, 'utf8').trim().split('\n');
    assert.equal(linesAfter.length, evidenceStore.MAX_EVIDENCE_LINES);
    assert.ok(linesAfter[linesAfter.length - 1].includes('f2049.ts'));

    // Ephemeral mode isolates writes to tmpdir and cleans cleanly
    process.env.ASC_LEARN_MODE = 'ephemeral';
    process.env.ASC_SESSION_ID = 'test-eph-1';
    const ephRes = evidenceStore.recordEvidence(ws, { kind: 'hook_hit', rule: 'ephemeral-rule', severity: 'advisory' });
    assert.equal(ephRes.recorded, true);
    assert.equal(ephRes.path.startsWith(cfgHome), false);
    evidenceStore.clearEphemeralEvidence(ws);
    assert.equal(fs.existsSync(ephRes.path), false);
    delete process.env.ASC_LEARN_MODE;

    // Off switch stops recording; clear wipes evidence without deleting config.json
    const cfgPath = path.join(pathUtil.getProjectConfigDir(ws), 'config.json');
    fs.writeFileSync(cfgPath, JSON.stringify({ profile: 'solo' }), 'utf8');
    evidenceStore.setLearningEnabled(ws, false);
    assert.equal(evidenceStore.recordEvidence(ws, { kind: 'hook_hit', rule: 'x' }).recorded, false);
    evidenceStore.clearEvidence(ws);
    assert.equal(fs.existsSync(evPath), false);
    assert.equal(fs.existsSync(cfgPath), true);
  });

  it('computes 3-outcome Tricorder thresholds, auto-demotes only inside the active repo, protects security rules, and runs shadow mode', () => {
    const repoA = path.join(tmpRoot, 'repo-a');
    const repoB = path.join(tmpRoot, 'repo-b');
    makeGitRepo(repoA, 'https://github.com/acme/repo-a.git');
    makeGitRepo(repoB, 'https://github.com/acme/repo-b.git');

    // Repo A: block rule writing-gate-length has 8 confirmed_fix, 2 explicit_override, 50 unaddressed => 2/10 = 20% >= 15%
    for (let i = 0; i < 10; i++) {
      evidenceStore.recordEvidence(repoA, { kind: 'hook_hit', rule: 'writing-gate-length', severity: 'block' });
    }
    for (let i = 0; i < 8; i++) {
      evidenceStore.recordEvidence(repoA, { kind: 'hook_outcome', rule: 'writing-gate-length', outcome: 'confirmed_fix' });
    }
    for (let i = 0; i < 2; i++) {
      evidenceStore.recordEvidence(repoA, { kind: 'hook_outcome', rule: 'writing-gate-length', outcome: 'explicit_override' });
    }
    for (let i = 0; i < 50; i++) {
      evidenceStore.recordEvidence(repoA, { kind: 'hook_outcome', rule: 'writing-gate-length', outcome: 'unaddressed' });
    }

    // Protected security rule with 10/10 overrides must NEVER auto-demote
    for (let i = 0; i < 10; i++) {
      evidenceStore.recordEvidence(repoA, { kind: 'hook_hit', rule: 'pre-write-secret', severity: 'block' });
      evidenceStore.recordEvidence(repoA, { kind: 'hook_outcome', rule: 'pre-write-secret', outcome: 'explicit_override' });
    }

    // Insufficient sample (n=4 < MIN_CONFIRMED_SAMPLE=5, consecutive=2 < 3) never demotes
    for (let i = 0; i < 2; i++) {
      evidenceStore.recordEvidence(repoA, { kind: 'hook_hit', rule: 'dep-duplicate-block', severity: 'block' });
      evidenceStore.recordEvidence(repoA, { kind: 'hook_outcome', rule: 'dep-duplicate-block', outcome: 'confirmed_fix' });
    }
    for (let i = 0; i < 2; i++) {
      evidenceStore.recordEvidence(repoA, { kind: 'hook_hit', rule: 'dep-duplicate-block', severity: 'block' });
      evidenceStore.recordEvidence(repoA, { kind: 'hook_outcome', rule: 'dep-duplicate-block', outcome: 'explicit_override' });
    }

    // Fast-path: 3 consecutive overrides demote non-security block rule even when n < MIN_CONFIRMED_SAMPLE
    const fastRepo = path.join(tmpRoot, 'fast-demote');
    makeGitRepo(fastRepo, 'https://github.com/acme/fast-demote.git');
    for (let i = 0; i < 3; i++) {
      evidenceStore.recordEvidence(fastRepo, { kind: 'hook_hit', rule: 'writing-gate-vague', severity: 'block' });
      evidenceStore.recordEvidence(fastRepo, { kind: 'hook_outcome', rule: 'writing-gate-vague', outcome: 'explicit_override' });
    }
    const fastTuned = evidenceStore.evaluateTrack1AutoTuning(fastRepo);
    assert.ok(fastTuned.autoDemotedRules.includes('writing-gate-vague'));
    const fastCommit = evaluatePreTool({ command: 'git commit -m "wip"', workspaceRoot: fastRepo, isShell: true });
    assert.equal(fastCommit.action, 'advisory');

    // Advisory rule >= 30% override -> CANDIDATE DISABLE / TIGHTEN
    for (let i = 0; i < 7; i++) {
      evidenceStore.recordEvidence(repoA, { kind: 'hook_hit', rule: 'ui-mixed-neutral', severity: 'advisory' });
      evidenceStore.recordEvidence(repoA, { kind: 'hook_outcome', rule: 'ui-mixed-neutral', outcome: 'confirmed_fix' });
    }
    for (let i = 0; i < 3; i++) {
      evidenceStore.recordEvidence(repoA, { kind: 'hook_outcome', rule: 'ui-mixed-neutral', outcome: 'explicit_override' });
    }

    const tuned = evidenceStore.evaluateTrack1AutoTuning(repoA);
    assert.ok(tuned.autoDemotedRules.includes('writing-gate-length'));
    assert.equal(tuned.autoDemotedRules.includes('pre-write-secret'), false);
    assert.equal(tuned.autoDemotedRules.includes('dep-duplicate-block'), false);
    assert.ok(tuned.candidateDisableRules.includes('ui-mixed-neutral'));

    const metricsMap = new Map(tuned.metrics.map((m) => [m.rule, m]));
    assert.equal(metricsMap.get('writing-gate-length').overrideRate, 0.2);
    assert.equal(metricsMap.get('writing-gate-length').unaddressed, 50);

    // PreTool in Repo A gets auto-demoted advisory; Repo B keeps hard deny
    const longCommit = 'git commit -m "' + 'x'.repeat(80) + '"';
    const resA = evaluatePreTool({ command: longCommit, workspaceRoot: repoA, isShell: true });
    const resB = evaluatePreTool({ command: longCommit, workspaceRoot: repoB, isShell: true });
    assert.equal(resA.action, 'advisory');
    assert.equal(resB.action, 'deny');

    // Security check in Repo A stays hard-block deny (split literal so git pre-commit hook stays clean)
    const fakeAwsKey = 'AKIA' + '1234567890ABCDEF';
    const secretRes = evaluatePreTool({
      toolName: 'Write',
      toolInput: { file_path: path.join(repoA, 'app.js'), content: `const k = "${fakeAwsKey}";` },
      workspaceRoot: repoA,
      isShell: false,
    });
    assert.equal(secretRes.action, 'deny');

    // Shadow mode silences rule output while still logging shadow hit
    evidenceStore.setShadowRule(repoB, 'ui-mixed-neutral', true);
    const uiRes = evaluateSingleEdit('Write', {
      file_path: path.join(repoB, 'Card.tsx'),
      content: '<div className="bg-slate-100 text-gray-800">Hello</div>',
    }, repoB);
    assert.equal(uiRes.findings.some((f) => f.includes('mixed neutral')), false);
    const bShadowEvents = evidenceStore.readEvidence(repoB).filter((e) => e.rule === 'ui-mixed-neutral');
    assert.ok(bShadowEvents.some((e) => e.severity === 'shadow'));
  });

  it('records git_revert, --no-verify override, dedup override, confirmed_fix on re-edit, and auto-allowlists repeated dep overrides', async () => {
    const ws = path.join(tmpRoot, 'proj-signals');
    fs.mkdirSync(ws, { recursive: true });

    evaluatePreTool({ command: 'git revert abc1234', workspaceRoot: ws, isShell: true });
    evaluatePreTool({ command: 'git commit --no-verify -m "hotfix login"', workspaceRoot: ws, isShell: true });

    const targetJs = path.join(ws, 'widget.tsx');
    fs.writeFileSync(targetJs, '<div className="bg-slate-100 text-gray-800">v1</div>', 'utf8');
    const hit1 = evaluateSingleEdit('Write', { file_path: targetJs, content: '<div className="bg-slate-100 text-gray-800">v1</div>' }, ws);
    assert.ok(hit1.findings.some((f) => f.includes('mixed neutral')));

    fs.writeFileSync(targetJs, '<div className="bg-slate-100 text-slate-800">v2</div>', 'utf8');
    const hit2 = evaluateSingleEdit('Write', { file_path: targetJs, content: '<div className="bg-slate-100 text-slate-800">v2</div>' }, ws);
    assert.equal(hit2.findings.some((f) => f.includes('mixed neutral')), false);

    // Trigger dedup inline ignore -> explicit_override (must exceed NEW_FILE_LINE_THRESHOLD=50)
    const dupFile = path.join(ws, 'ignored.js');
    fs.writeFileSync(dupFile, '// asc-dedup:ignore -- intentional\n' + 'const x = 1;\n'.repeat(55), 'utf8');
    evaluateSingleDedup('Write', { file_path: dupFile, content: fs.readFileSync(dupFile, 'utf8') }, ws);

    // asc profile --allow-dep records explicit_override for blocked/reviewed dependency
    await runProfileCommand(['--allow-dep', 'left-pad', '--json'], { cwd: ws });

    // 3 overrides on dep-duplicate-review auto-allowlists axios
    for (let i = 0; i < 3; i++) {
      evidenceStore.recordEvidence(ws, { kind: 'hook_outcome', rule: 'dep-duplicate-review', outcome: 'explicit_override', target: 'axios' });
    }
    const tuned = evidenceStore.evaluateTrack1AutoTuning(ws);
    assert.ok(tuned.autoAllowlistedTargets.includes('axios'));

    const depRes = evaluatePreTool({ command: 'npm install axios', workspaceRoot: ws, isShell: true });
    assert.equal(depRes.action, 'allow');

    const events = evidenceStore.readEvidence(ws);
    assert.ok(events.some((e) => e.kind === 'git_revert'));
    assert.ok(events.some((e) => e.kind === 'hook_outcome' && e.rule === 'git-pre-commit-gate' && e.outcome === 'explicit_override'));
    assert.ok(events.some((e) => e.kind === 'hook_outcome' && e.rule === 'ui-mixed-neutral' && e.outcome === 'confirmed_fix'));
    assert.ok(events.some((e) => e.kind === 'hook_outcome' && e.rule === 'dedup-clone' && e.outcome === 'explicit_override'));
    assert.ok(events.some((e) => e.kind === 'hook_outcome' && e.rule === 'dep-duplicate-block' && e.outcome === 'explicit_override' && e.target === 'left-pad'));
  });

  it('blocks project context leaks from global promotion, nudges on clusters, and supports asc insights / asc learn CLI', async () => {
    const repo1 = path.join(tmpRoot, 'p1');
    const repo2 = path.join(tmpRoot, 'p2');
    makeGitRepo(repo1, 'https://github.com/acme/one.git');
    makeGitRepo(repo2, 'https://github.com/acme/two.git');

    assert.equal(evidenceStore.analyzeRuleContextLeak('Never mutate src/orders/service.ts directly').contextFree, false);
    assert.equal(evidenceStore.analyzeRuleContextLeak('Check table `tbl_ledger_entries` before delete').contextFree, false);
    assert.equal(evidenceStore.analyzeRuleContextLeak('Avoid bug from JIRA-412 yesterday in this repo').contextFree, false);
    assert.equal(evidenceStore.analyzeRuleContextLeak('Use `http_only` cookies and `snake_case` Python helpers').contextFree, true);
    assert.equal(evidenceStore.analyzeRuleContextLeak('Validate controller inputs with zod schemas').contextFree, true);

    // Record project-specific rule in both repos -> MUST never appear in global candidates
    await runLearnCommand(['record', '--summary', 'Fix src/orders/service.ts lock', '--pattern', 'fix-orders-lock', '--json'], { cwd: repo1 });
    await runLearnCommand(['record', '--summary', 'Fix src/orders/service.ts lock', '--pattern', 'fix-orders-lock', '--json'], { cwd: repo2 });

    // Record generic context-free rule in both repos -> eligible after >= 2 projects
    // Also exercise space-separated stackTags (PowerShell unquoted `ts,js` shim behavior)
    const rec1 = await runLearnCommand(['record', '--summary', 'Validate inputs with zod', '--pattern', 'zod-boundary', '--stack', 'ts js', '--json'], { cwd: repo1 });
    assert.deepEqual(rec1.rule.stackTags, ['ts', 'js']);
    await runLearnCommand(['record', '--summary', 'Validate inputs with zod', '--pattern', 'zod-boundary', '--stack', 'ts,js', '--json'], { cwd: repo2 });

    const candidates = evidenceStore.scanGlobalPromotionCandidates({ minProjects: 2 });
    assert.equal(candidates.length, 1);
    assert.equal(candidates[0].pattern, 'zod-boundary');
    assert.deepEqual(candidates[0].stackTags, ['js', 'ts']);
    assert.equal(candidates[0].projectCount, 2);

    // Not auto-activated globally until approved
    const globalPath = path.join(cfgHome, 'adaptive_preferences.json');
    assert.equal(fs.existsSync(globalPath), false);

    await runLearnCommand(['promote', '--approve', '1', '--json'], { cwd: repo1 });
    assert.equal(fs.existsSync(globalPath), true);
    const repo3 = path.join(tmpRoot, 'p3');
    makeGitRepo(repo3, 'https://github.com/acme/three.git');
    fs.writeFileSync(path.join(repo3, 'a.js'), 'export const a = 1;\n', 'utf8');
    fs.writeFileSync(path.join(repo3, 'b.js'), 'export const b = 2;\n', 'utf8');
    fs.writeFileSync(path.join(repo3, 'c.js'), 'export const c = 3;\n', 'utf8');

    // Trigger 2 git reverts in repo3 to surface SessionStart Jalur 2 nudge + stack-filtered global preference injection
    evidenceStore.recordEvidence(repo3, { kind: 'git_revert', target: 'checkout.ts', ext: 'ts' });
    evidenceStore.recordEvidence(repo3, { kind: 'git_revert', target: 'cart.ts', ext: 'ts' });
    const session = buildSessionContext(repo3, resolvePluginRoot(), { includeRules: false, maxChars: 400 });
    assert.match(session.text, /\[ASC Active Preferences\]/);
    assert.match(session.text, /Validate inputs with zod/);
    assert.match(session.text, /\[ASC Learning\] 2 git reverts detected/);

    // 24h cooldown suppresses immediate duplicate nudge at SessionStart, while asc insights still surfaces it
    const sessionRepeat = buildSessionContext(repo3, resolvePluginRoot(), { includeRules: false, maxChars: 4000 });
    assert.equal(sessionRepeat.text.includes('[ASC Learning] 2 git reverts detected'), false);

    const insights = await runInsightsCommand(['--json'], { cwd: repo3 });
    assert.equal(insights.learningMode, 'on');
    assert.equal(insights.reverts.length, 2);
    assert.match(insights.pendingNudge, /2 git reverts detected/);

    // asc learn dismiss suppresses the nudge explicitly
    const dismissRes = await runLearnCommand(['dismiss', '--json'], { cwd: repo3 });
    assert.equal(dismissRes.dismissed, true);
    const insightsAfterDismiss = await runInsightsCommand(['--json'], { cwd: repo3 });
    assert.equal(insightsAfterDismiss.pendingNudge, '');
  });

  it('reconciles manual disk fixes at Stop, excludes loc-delta from false confirmed_fix, truncates prefs safely, and clusters paraphrased global rules', async () => {
    const ws = path.join(tmpRoot, 'disk-recheck');
    const rA = path.join(tmpRoot, 'cluster-a');
    const rB = path.join(tmpRoot, 'cluster-b');
    makeGitRepo(ws, 'https://github.com/acme/disk-recheck.git');
    makeGitRepo(rA, 'https://github.com/acme/cluster-a.git');
    makeGitRepo(rB, 'https://github.com/acme/cluster-b.git');

    const { inspectFileActiveRules } = requireCJS('../.agents/plugins/agentic-senior-core/hooks/core/post-edit-eval.cjs');

    // UI hit in File A (fixed manually on disk) and File B (left unfixed on disk)
    const fileA = path.join(ws, 'FixedCard.tsx');
    const fileB = path.join(ws, 'BrokenCard.tsx');
    const badContent = '<div className="bg-slate-100 text-gray-800">Card</div>';
    fs.writeFileSync(fileA, badContent, 'utf8');
    fs.writeFileSync(fileB, badContent, 'utf8');
    evaluateSingleEdit('Write', { file_path: fileA, content: badContent }, ws);
    evaluateSingleEdit('Write', { file_path: fileB, content: badContent }, ws);

    // Manually fix fileA on disk without invoking AI edit tool
    fs.writeFileSync(fileA, '<div className="bg-slate-100 text-slate-800">Card</div>', 'utf8');

    // Trigger loc-delta in BigFile.js then do a tiny edit -> must NOT log false confirmed_fix
    const bigFile = path.join(ws, 'BigFile.js');
    fs.writeFileSync(bigFile, 'const x = 1;\n'.repeat(65), 'utf8');
    evaluateSingleEdit('Write', { file_path: bigFile, content: fs.readFileSync(bigFile, 'utf8') }, ws);
    evaluateSingleEdit('Edit', { file_path: bigFile, old_string: 'const x = 1;', new_string: 'const x = 2;' }, ws);

    evidenceStore.flushUnaddressedHits(ws, {
      recheckFile: (fp) => inspectFileActiveRules(fp, ws),
    });

    const events = evidenceStore.readEvidence(ws);
    assert.ok(events.some((e) => e.kind === 'hook_outcome' && e.target === 'FixedCard.tsx' && e.rule === 'ui-mixed-neutral' && e.outcome === 'confirmed_fix'));
    assert.ok(events.some((e) => e.kind === 'hook_outcome' && e.target === 'BrokenCard.tsx' && e.rule === 'ui-mixed-neutral' && e.outcome === 'unaddressed'));
    assert.equal(events.some((e) => e.kind === 'hook_outcome' && e.rule === 'new-file-size' && e.outcome === 'confirmed_fix'), false);

    // Line-safe truncation preserves whole rule lines within MAX_FROZEN_PREFS_CHARS
    for (let i = 1; i <= 15; i++) {
      addRule({
        cwd: ws,
        scope: 'project',
        rule: {
          pattern: `rule-${i}`,
          type: 'taste',
          reason: `Enforce domain boundary rule number ${i} with explicit handler checks across services`,
          contextFree: true,
        },
      });
    }
    const frozen = evidenceStore.buildFrozenPreferencesBlock(ws);
    assert.ok(frozen.text.length <= evidenceStore.MAX_FROZEN_PREFS_CHARS);
    assert.ok(frozen.text.includes('(+'));
    assert.equal(frozen.text.endsWith('...'), false);

    // Token-overlap clustering combines paraphrased rules across 2 repos without merging opposite polarity
    await runLearnCommand(['record', '--summary', 'Do not create barrel index files', '--pattern', 'no-barrel-files', '--json'], { cwd: rA });
    await runLearnCommand(['record', '--summary', 'Avoid barrel index files in modules', '--pattern', 'avoid-barrel-files', '--json'], { cwd: rB });
    const clustered = evidenceStore.scanGlobalPromotionCandidates({ minProjects: 2 });
    assert.ok(clustered.some((c) => c.projectCount === 2 && /barrel/i.test(c.summary)));
  });

  it('prevents orphan project folders in ~/.config on temp workspaces and handles Linux XDG/case paths accurately', () => {
    assert.equal(pathUtil.isTempWorkspacePath('/tmp/my-test-ws', 'linux'), true);
    assert.equal(pathUtil.isTempWorkspacePath('/var/tmp/scratch-app', 'linux'), true);
    assert.equal(pathUtil.isTempWorkspacePath('/private/tmp/mac-ws', 'darwin'), true);
    assert.equal(pathUtil.isTempWorkspacePath('/tmp-real-repo', 'linux'), false);
    assert.equal(pathUtil.isTempWorkspacePath(tmpRoot), true);

    assert.equal(
      pathUtil.getAscConfigRoot({ XDG_CONFIG_HOME: '/home/dev/.xdg-cfg' }, 'linux'),
      '/home/dev/.xdg-cfg/agentic-senior-core'
    );
    assert.equal(
      pathUtil.getAscConfigRoot({ XDG_CONFIG_HOME: 'relative/path' }, 'linux'),
      path.join(os.homedir(), '.config', 'agentic-senior-core')
    );

    const upperLinux = pathUtil.normalizeFsPathForHash('/home/Dev/Payments/', 'linux');
    const lowerLinux = pathUtil.normalizeFsPathForHash('/home/dev/payments/', 'linux');
    assert.notEqual(upperLinux, lowerLinux);
    assert.equal(
      pathUtil.normalizeFsPathForHash('C:\\Users\\Dev\\App\\', 'win32'),
      pathUtil.normalizeFsPathForHash('c:/users/dev/app', 'win32')
    );

    delete process.env.ASC_CONFIG_HOME;
    const tempProjectHash = pathUtil.getProjectHash(tmpRoot);
    const realProjectDir = path.join(os.homedir(), '.config', 'agentic-senior-core', 'projects', tempProjectHash);
    const existedBefore = fs.existsSync(realProjectDir);

    const rec = evidenceStore.recordEvidence(tmpRoot, { kind: 'hook_hit', rule: 'temp-guard', severity: 'advisory' });
    assert.equal(rec.recorded, false);
    assert.equal(rec.reason, 'temp_workspace');
    evidenceStore.evaluateTrack1AutoTuning(tmpRoot);
    fs.writeFileSync(path.join(tmpRoot, 'a.js'), 'export const a = 1;\n', 'utf8');
    fs.writeFileSync(path.join(tmpRoot, 'b.js'), 'export const b = 2;\n', 'utf8');
    fs.writeFileSync(path.join(tmpRoot, 'c.js'), 'export const c = 3;\n', 'utf8');
    scanCodebaseProfile(tmpRoot);
    buildSessionContext(tmpRoot, resolvePluginRoot(), { includeRules: false });

    if (!existedBefore) {
      assert.equal(fs.existsSync(realProjectDir), false, 'Temp workspace must not create orphan ~/.config/agentic-senior-core/projects folder');
    }
  });
});
