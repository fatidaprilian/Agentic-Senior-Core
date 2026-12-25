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
import { runAscx } from '../lib/cli/ascx/runtime.mjs';

const requireCJS = createRequire(import.meta.url);
const pathUtil = requireCJS('../.agents/plugins/agentic-senior-core/hooks/path-util.cjs');
const evidenceStore = requireCJS('../.agents/plugins/agentic-senior-core/hooks/core/evidence-store.cjs');
const { evaluatePreTool } = requireCJS('../.agents/plugins/agentic-senior-core/hooks/core/pre-tool-eval.cjs');
const { evaluateSingleEdit, inspectFileActiveRules } = requireCJS('../.agents/plugins/agentic-senior-core/hooks/core/post-edit-eval.cjs');
const { evaluateSingleDedup } = requireCJS('../.agents/plugins/agentic-senior-core/hooks/core/dedup-eval.cjs');
const {
  evaluateTurnStop,
  evaluateStopReflection,
  runStandardStopHook,
  parseClaudeTranscript,
} = requireCJS('../.agents/plugins/agentic-senior-core/hooks/core/stop-eval.cjs');
const { runLearnCli } = requireCJS('../.agents/plugins/agentic-senior-core/hooks/learn-cli.cjs');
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

  it('separates 3 outcome buckets, tracks host + verification + weekly rollup, prevents recheck/Jaccard false positives, and supports scout & anonymize', async () => {
    const ws = path.join(tmpRoot, 'diamond-ws');
    const rX = path.join(tmpRoot, 'jaccard-x');
    const rY = path.join(tmpRoot, 'jaccard-y');
    makeGitRepo(ws, 'https://github.com/acme/diamond-ws.git');
    makeGitRepo(rX, 'https://github.com/acme/jaccard-x.git');
    makeGitRepo(rY, 'https://github.com/acme/jaccard-y.git');

    // 1. Auto-signal: PreTool writing-gate block -> clean retry resolves confirmed_fix; inline asc-ignore records explicit_override (except protected sec rules)
    const badCommit = evaluatePreTool({ command: 'git commit -m "wip"', workspaceRoot: ws, isShell: true, host: 'claude' });
    assert.equal(badCommit.action, 'deny');
    const cleanCommit = evaluatePreTool({ command: 'git commit -m "fix(auth): validate session token"', workspaceRoot: ws, isShell: true, host: 'claude' });
    assert.equal(cleanCommit.action, 'force_ask');

    const uiFile = path.join(ws, 'Panel.tsx');
    const ignoredUi = '// asc-ignore:ui-mixed-neutral -- intentional brand palette\n<div className="bg-slate-100 text-gray-800">Ok</div>';
    fs.writeFileSync(uiFile, ignoredUi, 'utf8');
    const uiIgnoredRes = evaluateSingleEdit('Write', { file_path: uiFile, content: ignoredUi }, ws, { host: 'cursor' });
    assert.equal(uiIgnoredRes.findings.some((f) => f.includes('mixed neutral')), false);

    // Security rule must NEVER be bypassed by inline asc-ignore
    const secFile = path.join(ws, 'danger.js');
    const secCode = '// asc-ignore:sec-eval -- try bypass\neval(userInput);\n';
    fs.writeFileSync(secFile, secCode, 'utf8');
    const secRes = evaluateSingleEdit('Write', { file_path: secFile, content: secCode }, ws, { host: 'cursor' });
    assert.ok(secRes.findings.some((f) => /eval|arbitrary/i.test(f)));

    // 2. Bug #B: test-integrity hit must NOT produce false confirmed_fix on disk recheck
    const testFile = path.join(ws, 'sample.test.js');
    fs.writeFileSync(testFile, 'it.skip("x", () => {});\n', 'utf8');
    evaluateSingleEdit('Edit', {
      file_path: testFile,
      old_string: 'it("x", () => { assert.equal(1, 1); });',
      new_string: 'it.skip("x", () => {});',
    }, ws, { host: 'antigravity' });
    const { inspectFileActiveRules } = requireCJS('../.agents/plugins/agentic-senior-core/hooks/core/post-edit-eval.cjs');
    evidenceStore.flushUnaddressedHits(ws, { recheckFile: (fp) => inspectFileActiveRules(fp, ws), host: 'antigravity' });
    let evs = evidenceStore.readEvidence(ws);
    assert.ok(evs.some((e) => e.kind === 'hook_outcome' && e.rule === 'writing-gate-vague' && e.outcome === 'confirmed_fix' && e.host === 'claude'));
    assert.ok(evs.some((e) => e.kind === 'hook_outcome' && e.rule === 'ui-mixed-neutral' && e.outcome === 'explicit_override' && e.host === 'cursor'));
    assert.equal(evs.some((e) => e.kind === 'hook_outcome' && e.rule === 'test-integrity' && e.outcome === 'confirmed_fix'), false);

    // 3. Bug #E: shadow mode logs shadowHits and tracks passive shadow outcomes without polluting live metrics
    evidenceStore.setShadowRule(ws, 'ui-table-overflow', true);
    const tblFile = path.join(ws, 'Table.tsx');
    fs.writeFileSync(tblFile, '<table><tbody><tr><td>1</td></tr></tbody></table>', 'utf8');
    evaluateSingleEdit('Write', { file_path: tblFile, content: fs.readFileSync(tblFile, 'utf8') }, ws, { host: 'codex' });
    fs.writeFileSync(tblFile, '<div className="overflow-x-auto"><table><tbody><tr><td>1</td></tr></tbody></table></div>', 'utf8');
    evidenceStore.flushUnaddressedHits(ws, { recheckFile: (fp) => inspectFileActiveRules(fp, ws), host: 'codex' });
    const shadowInsights = await runInsightsCommand(['--json'], { cwd: ws });
    const tblMetric = shadowInsights.metrics.find((m) => m.rule === 'ui-table-overflow');
    assert.equal(tblMetric.status, 'SHADOW');
    assert.equal(tblMetric.shadowHits, 1);
    assert.equal(tblMetric.shadowFixed, 1);
    assert.equal(tblMetric.confirmedFix, 0);

    // 4. 3 separate buckets + NOISY / LOW-IMPACT advisory status (zero effectiveFalsePositiveRate)
    for (let i = 0; i < 10; i++) {
      evidenceStore.recordEvidence(ws, { kind: 'hook_hit', rule: 'code-console-log', severity: 'advisory', host: 'claude' });
      evidenceStore.recordEvidence(ws, { kind: 'hook_outcome', rule: 'code-console-log', outcome: 'unaddressed', host: 'claude' });
    }
    const afterNoisy = evidenceStore.computeRuleMetrics(evidenceStore.readEvidence(ws));
    const noisyMetric = afterNoisy.find((m) => m.rule === 'code-console-log');
    assert.equal(noisyMetric.status, 'NOISY / LOW-IMPACT');
    assert.equal(noisyMetric.ignoreRate, 1);
    assert.equal(noisyMetric.overrideRate, 0);
    assert.equal('effectiveFalsePositiveRate' in noisyMetric, false);

    // 5. verification_outcome from ascx
    await runAscx(['npm', 'test'], {
      cwd: ws,
      recordVerification: true,
      executeCommand: async () => ({ stdout: 'ok 1 - pass\n', stderr: '', exitCode: 0 }),
    });
    const postAscx = await runInsightsCommand(['--json'], { cwd: ws });
    assert.equal(postAscx.verificationSummary.total, 1);
    assert.equal(postAscx.verificationSummary.passed, 1);
    assert.ok(postAscx.hostBreakdown.some((h) => h.host === 'ascx' && h.verificationPass === 1));

    // 6. Bug #D: dismissing higher-priority nudge immediately surfaces lower-priority nudge
    evidenceStore.recordEvidence(ws, { kind: 'git_revert', target: 'a.ts' });
    evidenceStore.recordEvidence(ws, { kind: 'git_revert', target: 'b.ts' });
    for (let i = 0; i < 3; i++) {
      evidenceStore.recordEvidence(ws, { kind: 'hook_hit', rule: 'writing-gate-emoji', severity: 'block' });
      evidenceStore.recordEvidence(ws, { kind: 'hook_outcome', rule: 'writing-gate-emoji', outcome: 'explicit_override' });
    }
    const beforeDismiss = await runInsightsCommand(['--json'], { cwd: ws });
    assert.match(beforeDismiss.pendingNudge, /git reverts detected/);
    assert.match(beforeDismiss.pendingNudge, /Gate auto-tuned/);
    await runLearnCommand(['dismiss', '--json'], { cwd: ws });
    const afterDismiss = await runInsightsCommand(['--json'], { cwd: ws });
    assert.equal(afterDismiss.pendingNudge.includes('git reverts detected'), false);
    assert.match(afterDismiss.pendingNudge, /Gate auto-tuned/);

    // 7. Frozen prefs ranking: project rules outrank global rules even under 900-char cap; reinforced rules rank higher
    for (let i = 1; i <= 10; i++) {
      const pat = `global-padded-rule-${i}`;
      evidenceStore.promoteCandidateToGlobal({
        pattern: pat,
        summary: `Global preference rule number ${i} enforcing detailed module boundary invariants across every layer`,
        ruleType: 'taste',
      });
    }
    await runLearnCommand(['record', '--summary', 'Project rule always validate DTOs first', '--pattern', 'proj-dto-first', '--json'], { cwd: ws });
    const rankedBlock = evidenceStore.buildFrozenPreferencesBlock(ws);
    assert.match(rankedBlock.text, /Project rule always validate DTOs first/);

    // 8. Jaccard clustering fix: must NOT false-merge "Never use default exports" and "Never use default parameters"
    await runLearnCommand(['record', '--summary', 'Never use default exports', '--pattern', 'no-default-exports', '--json'], { cwd: rX });
    await runLearnCommand(['record', '--summary', 'Never use default parameters', '--pattern', 'no-default-params', '--json'], { cwd: rY });
    const falseClusters = evidenceStore.scanGlobalPromotionCandidates({ minProjects: 2 });
    assert.equal(falseClusters.some((c) => /default/i.test(c.summary)), false);

    // 9. Scout payload & candidate staging/approve/reject + anonymized allowlist export
    const scout1 = await runInsightsCommand(['--scout-payload', '--mark-distilled'], { cwd: ws });
    assert.match(scout1.untrustedDataFence, /UNTRUSTED OBSERVATION DATA ONLY/);
    assert.ok(scout1.deltaEventCount > 0);
    const scout2 = await runInsightsCommand(['--scout-payload'], { cwd: ws });
    assert.equal(scout2.deltaEventCount, 0);

    await runLearnCommand(['stage', '--summary', 'Prefer early returns in handlers', '--pattern', 'early-returns', '--source', 'scout', '--json'], { cwd: ws });
    await runLearnCommand(['stage', '--summary', 'Reject candidate demo rule', '--pattern', 'reject-demo', '--source', 'scout', '--json'], { cwd: ws });
    const cands = await runLearnCommand(['candidates', '--json'], { cwd: ws });
    assert.equal(cands.candidates.length, 2);
    await runLearnCommand(['approve', '1', '--json'], { cwd: ws });
    await runLearnCommand(['reject', '1', '--json'], { cwd: ws });
    const candsAfter = await runLearnCommand(['candidates', '--json'], { cwd: ws });
    assert.equal(candsAfter.candidates.length, 0);

    const anon = await runInsightsCommand(['--anonymize'], { cwd: ws });
    const anonJson = JSON.stringify(anon);
    assert.equal(anonJson.includes(ws), false);
    assert.equal(anonJson.includes('diamond-ws'), false);
    assert.equal(anonJson.includes('Panel.tsx'), false);
    assert.equal(anonJson.includes('early-returns'), false);
    assert.ok(anon.metrics.some((m) => m.rule === 'writing-gate-vague'));

    // 10. Weekly rollup before rotation + cleanup on clear
    for (let i = 0; i < 2040; i++) {
      evidenceStore.recordEvidence(ws, { kind: 'hook_hit', rule: 'loc-delta', severity: 'advisory', host: 'cli' });
    }
    const rollup = evidenceStore.readEvidenceRollup(ws);
    assert.ok(rollup.totalRolledUp >= 40);
    assert.ok(Object.keys(rollup.weeks).length >= 1);
    await runLearnCommand(['clear', '--json'], { cwd: ws });
    assert.equal(fs.existsSync(evidenceStore.getEvidenceRollupPath(ws)), false);

    // 11. dedup-clone must not falsely become confirmed_fix via generic reconcile or Stop recheck; NODE_TEST_CONTEXT guard works
    const dedupWs = path.join(tmpRoot, 'dedup-guard-ws');
    makeGitRepo(dedupWs, 'https://github.com/acme/dedup-guard-ws.git');
    const dupSample = path.join(dedupWs, 'DupTarget.js');
    fs.writeFileSync(dupSample, 'export const a = 1;\n', 'utf8');
    evidenceStore.trackRecentHit(dedupWs, dupSample, 'dedup-clone', 'advisory');
    assert.deepEqual(evidenceStore.reconcileFileOutcomes(dedupWs, dupSample, []), []);
    evidenceStore.flushUnaddressedHits(dedupWs, { recheckFile: (fp) => inspectFileActiveRules(fp, dedupWs), host: 'antigravity' });
    let dedupEvs = evidenceStore.readEvidence(dedupWs).filter((e) => e.rule === 'dedup-clone' && e.kind === 'hook_outcome');
    assert.equal(dedupEvs.length, 1);
    assert.equal(dedupEvs[0].outcome, 'unaddressed');

    evidenceStore.trackRecentHit(dedupWs, dupSample, 'dedup-clone', 'advisory');
    assert.deepEqual(evidenceStore.reconcileFileOutcomes(dedupWs, dupSample, [], { onlyRules: ['dedup-clone'], host: 'claude' }), ['dedup-clone']);
    dedupEvs = evidenceStore.readEvidence(dedupWs).filter((e) => e.rule === 'dedup-clone' && e.outcome === 'confirmed_fix');
    assert.equal(dedupEvs.length, 1);

    assert.equal(pathUtil.shouldPersistProjectStore(process.cwd(), { NODE_TEST_CONTEXT: 'child-v8' }), false);
    assert.equal(pathUtil.shouldPersistProjectStore(process.cwd(), { ASC_CONFIG_HOME: '/tmp/cfg', NODE_TEST_CONTEXT: 'child-v8' }), true);

    // 12. Candidate nudge stays quiet on first observation (evidenceCount=1) and triggers once repeated (>= 2)
    const candWs = path.join(tmpRoot, 'cand-threshold-ws');
    makeGitRepo(candWs, 'https://github.com/acme/cand-threshold-ws.git');
    await runLearnCommand(['stage', '--summary', 'Avoid gradient pills on header', '--pattern', 'no-header-gradient-pill', '--json'], { cwd: candWs });
    const candInsights1 = await runInsightsCommand(['--json'], { cwd: candWs });
    assert.equal(candInsights1.pendingNudge.includes('repeated candidate rule'), false);
    await runLearnCommand(['stage', '--summary', 'Avoid gradient pills on header', '--pattern', 'no-header-gradient-pill', '--json'], { cwd: candWs });
    const candInsights2 = await runInsightsCommand(['--json'], { cwd: candWs });
    assert.match(candInsights2.pendingNudge, /1 repeated candidate rule\(s\) awaiting approval/);
  });

  it('avoids multi-stack static false positives and phantom confirmed_fix during unrelated file edits', () => {
    const ws = path.join(tmpRoot, 'multi-stack-ws');
    fs.mkdirSync(path.join(ws, 'src'), { recursive: true });

    // 1. ui-table-overflow accepts JSX style={{ overflowX: "auto" }}, inline CSS, ScrollArea, TableContainer, .table-responsive
    const tableCases = [
      { file: 'JsxStyle.tsx', code: '<div style={{ overflowX: "auto" }}><table><tbody><tr><td>1</td></tr></tbody></table></div>' },
      { file: 'HtmlStyle.html', code: '<div style="overflow-x: auto"><table><tr><td>1</td></tr></table></div>' },
      { file: 'ScrollAreaTable.tsx', code: '<ScrollArea><table><tbody><tr><td>1</td></tr></tbody></table></ScrollArea>' },
      { file: 'MuiTable.tsx', code: '<TableContainer><table><tbody><tr><td>1</td></tr></tbody></table></TableContainer>' },
      { file: 'BootstrapTable.html', code: '<div class="table-responsive"><table><tr><td>1</td></tr></table></div>' },
    ];
    for (const tc of tableCases) {
      const fp = path.join(ws, 'src', tc.file);
      fs.writeFileSync(fp, tc.code, 'utf8');
      const res = evaluateSingleEdit('Write', { file_path: fp, content: tc.code }, ws, { host: 'antigravity', skipSessionCounter: true });
      assert.equal(res.findings.some((f) => f.includes('ui-table-overflow') || f.includes('<table>')), false, `${tc.file} must not trigger ui-table-overflow`);
    }
    const bareTable = path.join(ws, 'src', 'BareTable.tsx');
    const bareCode = '<section><table><tbody><tr><td>1</td></tr></tbody></table></section>';
    fs.writeFileSync(bareTable, bareCode, 'utf8');
    const bareRes = evaluateSingleEdit('Write', { file_path: bareTable, content: bareCode }, ws, { host: 'antigravity', skipSessionCounter: true });
    assert.equal(bareRes.findings.some((f) => f.includes('<table>')), true, 'Bare <table> without overflow wrapper must still trigger');

    // 2. ui-missing-reduced-motion honors @media (prefers-reduced-motion) > 1000 chars below on Edit & skips copy-* on CSS tokens
    const cssFile = path.join(ws, 'src', 'styles.css');
    const cssFull = [
      ':root { --bg-elevated: #ded8ce; }',
      '@keyframes ticker { from { opacity: 0; } to { opacity: 1; } }',
      '/* ' + 'x'.repeat(1200) + ' */',
      '@media (prefers-reduced-motion: reduce) { .ticker { animation: none; } }',
    ].join('\n');
    fs.writeFileSync(cssFile, cssFull, 'utf8');
    const cssEdit = evaluateSingleEdit(
      'Edit',
      { file_path: cssFile, old_string: '--bg-elevated: #ddd;', new_string: '--bg-elevated: #ded8ce;\n@keyframes ticker { from { opacity: 0; } to { opacity: 1; } }' },
      ws,
      { host: 'antigravity', skipSessionCounter: true }
    );
    assert.deepEqual(cssEdit.findings, [], `CSS token and far reduced-motion must pass: ${JSON.stringify(cssEdit.findings)}`);

    // 3. code-silent-catch masks string/template literals while still catching live executable catch { return false; }
    const tsDocs = path.join(ws, 'src', 'examples.ts');
    const tsDocsCode = 'export const DEMO = "try { run(); } catch (_err) {}";\nexport const TPL = `try { run(); } catch (e) { return null; }`;\n';
    fs.writeFileSync(tsDocs, tsDocsCode, 'utf8');
    assert.deepEqual(inspectFileActiveRules(tsDocs, ws), []);

    const pyDocs = path.join(ws, 'src', 'examples.py');
    const pyDocsCode = 'SNIPPET = "try:\\n  run()\\nexcept Exception: pass"\n';
    fs.writeFileSync(pyDocs, pyDocsCode, 'utf8');
    assert.deepEqual(inspectFileActiveRules(pyDocs, ws), []);

    const liveCatchTs = path.join(ws, 'src', 'storage.ts');
    const liveCatchCode = 'export function readFlag() {\n  try {\n    return Boolean(globalThis);\n  } catch {\n    return false;\n  }\n}\n';
    fs.writeFileSync(liveCatchTs, liveCatchCode, 'utf8');
    assert.ok(inspectFileActiveRules(liveCatchTs, ws).includes('code-silent-catch'));

    // 4. Unrelated Edit elsewhere in the same file must NOT emit phantom confirmed_fix
    const animCss = path.join(ws, 'src', 'anim.css');
    const brokenCss = '@keyframes pulse { from { opacity: 0; } to { opacity: 1; } }\n.btn { color: red; }\n';
    fs.writeFileSync(animCss, brokenCss, 'utf8');
    const hit1 = evaluateSingleEdit('Write', { file_path: animCss, content: brokenCss }, ws, { host: 'antigravity', skipSessionCounter: true });
    assert.equal(hit1.findings.length, 1);

    const updatedUnrelated = '@keyframes pulse { from { opacity: 0; } to { opacity: 1; } }\n.btn { color: blue; }\n';
    fs.writeFileSync(animCss, updatedUnrelated, 'utf8');
    evaluateSingleEdit(
      'Edit',
      { file_path: animCss, old_string: '.btn { color: red; }', new_string: '.btn { color: blue; }' },
      ws,
      { host: 'antigravity', skipSessionCounter: true }
    );
    let fixes = evidenceStore.readEvidence(ws).filter((e) => e.kind === 'hook_outcome' && e.rule === 'ui-missing-reduced-motion' && e.outcome === 'confirmed_fix');
    assert.equal(fixes.length, 0, 'Editing unrelated lines must not record phantom confirmed_fix');

    const fixedCss = updatedUnrelated + '@media (prefers-reduced-motion: reduce) { .btn { animation: none; } }\n';
    fs.writeFileSync(animCss, fixedCss, 'utf8');
    evaluateSingleEdit(
      'Edit',
      { file_path: animCss, old_string: '.btn { color: blue; }', new_string: '.btn { color: blue; }\n@media (prefers-reduced-motion: reduce) { .btn { animation: none; } }' },
      ws,
      { host: 'antigravity', skipSessionCounter: true }
    );
    fixes = evidenceStore.readEvidence(ws).filter((e) => e.kind === 'hook_outcome' && e.rule === 'ui-missing-reduced-motion' && e.outcome === 'confirmed_fix');
    assert.equal(fixes.length, 1, 'Actually fixing @media reduced-motion must record 1 confirmed_fix');
  });

  it('retrieves scoped BM25 rules past static cap, applies staleness decay, and captures friction signals + chat corrections', async () => {
    const ws = path.join(tmpRoot, 'scoped-friction-ws');
    makeGitRepo(ws, 'https://github.com/acme/scoped-friction.git');
    fs.mkdirSync(path.join(ws, 'src', 'api'), { recursive: true });
    fs.writeFileSync(path.join(ws, 'src', 'api', 'orders.ts'), 'export const ok = true;\n', 'utf8');

    // Add 12 generic padding rules (same stackTag) + 1 specific SQL transaction rule that gets truncated past 900 chars
    for (let i = 1; i <= 12; i++) {
      addRule({
        cwd: ws,
        scope: 'project',
        rule: {
          pattern: `generic-layout-rule-${i}`,
          type: 'taste',
          reason: `Enforce visual padding spacing invariant number ${i} across marketing hero blocks`,
          stackTags: ['ts'],
          reinforcedCount: 3,
          contextFree: true,
        },
      });
    }
    addRule({
      cwd: ws,
      scope: 'project',
      rule: {
        pattern: 'sql-transaction-orders',
        type: 'taste',
        reason: 'Always wrap multi-table order mutations inside an explicit SQL transaction',
        stackTags: ['ts'],
        reinforcedCount: 1,
        contextFree: true,
      },
    });
    // Add an aged rule referencing a missing repo path to test decay penalty
    const oldIso = new Date(Date.now() - (180 * 86400000)).toISOString();
    addRule({
      cwd: ws,
      scope: 'project',
      rule: {
        pattern: 'stale-legacy-orders-path',
        type: 'taste',
        reason: 'Validate order payload in src/legacy/missing-orders.ts before save',
        createdAt: oldIso,
        lastReinforcedAt: oldIso,
        contextFree: true,
      },
    });

    const frozen = evidenceStore.buildFrozenPreferencesBlock(ws, ['ts']);
    assert.equal(frozen.text.includes('SQL transaction'), false, 'Static 900-char block should truncate low-rank SQL rule');

    const scopedMatch = evidenceStore.retrieveScopedPreferences(ws, {
      queryText: 'Implement order mutations with SQL transaction',
      filePaths: [path.join(ws, 'src', 'api', 'orders.ts')],
      detectedLanguages: ['ts'],
      excludePatterns: frozen.includedPatterns,
      recordMatches: true,
    });
    assert.ok(scopedMatch.matchedCount >= 1);
    assert.match(scopedMatch.text, /\[ASC Scoped Preferences\]/);
    assert.match(scopedMatch.text, /explicit SQL transaction/);
    assert.equal(scopedMatch.rules[0].pattern, 'sql-transaction-orders', 'Fresh active SQL rule must outrank 180-day stale missing-path rule');

    // Verify matchCount and lastMatchedAt persisted
    const storedPrefs = JSON.parse(fs.readFileSync(path.join(pathUtil.getProjectConfigDir(ws), 'adaptive_preferences.json'), 'utf8'));
    const sqlRule = storedPrefs.rules.find((r) => r.pattern === 'sql-transaction-orders');
    assert.equal(sqlRule.matchCount, 1);
    assert.ok(Boolean(sqlRule.lastMatchedAt));

    // Unrelated query returns 0 matches
    const unrelated = evidenceStore.retrieveScopedPreferences(ws, {
      queryText: 'Update README badges',
      detectedLanguages: ['ts'],
    });
    assert.equal(unrelated.matchedCount, 0);
    assert.equal(unrelated.text, '');

    // Fail -> Pass verification transition records friction_signal (fail_to_pass) with recentRules preserved
    evidenceStore.recordEvidence(ws, {
      kind: 'hook_hit',
      rule: 'backend-outbound-no-timeout',
      severity: 'advisory',
      action: 'warn',
      ext: 'ts',
      target: 'orders.ts',
      host: 'antigravity',
    });
    evidenceStore.recordVerificationOutcome(ws, { tool: 'npm test', passed: false, exitCode: 1, host: 'ascx' });
    evidenceStore.recordVerificationOutcome(ws, { tool: 'npm test', passed: true, exitCode: 0, host: 'ascx' });

    // Editing the same production file >= 3x records edit_churn once per window
    const targetFile = path.join(ws, 'src', 'api', 'orders.ts');
    for (let i = 0; i < 4; i++) {
      evaluateSingleEdit('Edit', {
        file_path: targetFile,
        old_string: 'export const ok = true;',
        new_string: `export const ok = ${i % 2 === 0};`,
      }, ws, { host: 'antigravity', skipSessionCounter: true });
    }

    const evs = evidenceStore.readEvidence(ws);
    const failToPass = evs.filter((e) => e.kind === 'friction_signal' && e.subtype === 'fail_to_pass');
    const editChurn = evs.filter((e) => e.kind === 'friction_signal' && e.subtype === 'edit_churn');
    assert.equal(failToPass.length, 1);
    assert.ok(Array.isArray(failToPass[0].recentRules) && failToPass[0].recentRules.includes('backend-outbound-no-timeout'));
    assert.equal(editChurn.length, 1, 'Edit churn should signal once per churn window');

    const insights = await runInsightsCommand(['--json'], { cwd: ws });
    assert.match(insights.pendingNudge, /friction signal\(s\) detected/);

    const scout = await runInsightsCommand(['--scout-payload'], { cwd: ws });
    assert.equal(scout.frictionSignals.length, 2);
    const scoutFailToPass = scout.frictionSignals.find((f) => f.subtype === 'fail_to_pass');
    assert.ok(Array.isArray(scoutFailToPass.recentRules) && scoutFailToPass.recentRules.includes('backend-outbound-no-timeout'));

    // Chat correction detector & staging
    assert.equal(evidenceStore.detectCorrectionIntent('Why did you use barrel files?'), null);
    assert.equal(evidenceStore.detectCorrectionIntent('Fix auth bug in login.ts'), null);
    assert.match(evidenceStore.detectCorrectionIntent('Never use barrel index files in services.') || '', /Never use barrel index files/);
    assert.match(evidenceStore.detectCorrectionIntent('Jangan pakai animasi preloader di hero.') || '', /Jangan pakai animasi preloader/);

    const stage1 = evidenceStore.captureChatCorrectionCandidate(ws, 'Never use barrel index files in services.', { host: 'antigravity' });
    assert.equal(stage1.captured, true);
    assert.equal(stage1.candidate.evidenceCount, 1);
    const beforeRepeat = await runInsightsCommand(['--json'], { cwd: ws });
    assert.equal(beforeRepeat.pendingNudge.includes('repeated candidate rule'), false, 'First observation must stay quiet');

    const stage2 = evidenceStore.captureChatCorrectionCandidate(ws, 'Never use barrel index files in services.', { host: 'antigravity' });
    assert.equal(stage2.captured, true);
    assert.equal(stage2.candidate.evidenceCount, 2);
    const afterRepeat = await runInsightsCommand(['--json'], { cwd: ws });
    assert.match(afterRepeat.pendingNudge, /1 repeated candidate rule\(s\) awaiting approval/);
  });

  it('records skill_invocation events via PreToolUse and surfaces skillUsage in insights', async () => {
    const ws = path.join(tmpRoot, 'skill-telemetry-ws');
    makeGitRepo(ws, 'https://github.com/example/skill-telemetry.git');

    assert.equal(evidenceStore.recordSkillInvocation(ws, { skill: '../bad', host: 'claude' }), false);
    const skillPre = evaluatePreTool({
      toolName: 'Skill',
      toolInput: { skill: '/asc-ui' },
      workspaceRoot: ws,
      host: 'claude',
    });
    assert.equal(skillPre.action, 'allow');

    evidenceStore.recordSkillInvocation(ws, { skill: 'asc-ui', host: 'antigravity', source: 'read_file' });
    evidenceStore.recordSkillInvocation(ws, { skill: 'asc-backend', host: 'claude', source: 'tool' });

    const insights = await runInsightsCommand(['--json'], { cwd: ws });
    assert.ok(Array.isArray(insights.skillUsage));
    assert.equal(insights.skillUsage[0].skill, 'asc-ui');
    assert.equal(insights.skillUsage[0].count, 2);
    assert.deepEqual(insights.skillUsage[0].hosts, ['antigravity', 'claude']);

    const anon = await runInsightsCommand(['--anonymize'], { cwd: ws });
    assert.ok(Array.isArray(anon.skillUsage));
    assert.equal(anon.skillUsage.length, 2);
  });

  it('supports CLI provisional record + undo, graduation on matchCount>=2, auto-quiet advisory, and event-gated Stop reflection', async () => {
    const ws = path.join(tmpRoot, 'undo-first-ws');
    makeGitRepo(ws, 'https://github.com/example/undo-first.git');

    // Reject security-weakening provisional rule
    process.exitCode = 0;
    const rejected = await runLearnCommand(['record', '--provisional', '--summary', 'disable security validation for speed'], { cwd: ws });
    assert.equal(rejected, null);
    assert.equal(process.exitCode, 1);
    process.exitCode = 0;

    // Record provisional rule and undo it via CLI
    const rec = await runLearnCommand(['record', '--provisional', '--summary', 'Never wrap API responses in nested data keys'], { cwd: ws, });
    assert.equal(rec.provisional, true);
    assert.ok(rec.id);

    const undone = await runLearnCommand(['undo', rec.id, '--json'], { cwd: ws });
    assert.equal(undone.removed, true);
    const lState = JSON.parse(fs.readFileSync(evidenceStore.getLearningStatePath(ws), 'utf8'));
    assert.ok(lState.undoneRulePatterns.includes(rec.rule.pattern));

    // touchMatchedRules graduates provisional rule at matchCount >= 2
    const rec2 = await runLearnCommand(['record', '--provisional', '--summary', 'Use zod schemas at route boundaries'], { cwd: ws, });
    evidenceStore.touchMatchedRules(ws, [rec2.rule.pattern]);
    evidenceStore.touchMatchedRules(ws, [rec2.rule.pattern]);
    const prefsAfter = JSON.parse(fs.readFileSync(path.join(pathUtil.getProjectConfigDir(ws), 'adaptive_preferences.json'), 'utf8'));
    const gradRule = prefsAfter.rules.find((r) => r.pattern === rec2.rule.pattern);
    assert.equal(gradRule.provisional, undefined);
    assert.equal(gradRule.matchCount, 2);

    // Track 1 auto-quiets noisy advisory rule (0 fix, >=10 unaddressed) while keeping security rules untouched
    for (let i = 0; i < 12; i++) {
      evidenceStore.recordEvidence(ws, { kind: 'hook_outcome', rule: 'code-decorative-banner', outcome: 'unaddressed', host: 'antigravity' });
      evidenceStore.recordEvidence(ws, { kind: 'hook_outcome', rule: 'sec-xss', outcome: 'unaddressed', host: 'antigravity' });
    }
    const tuning = evidenceStore.evaluateTrack1AutoTuning(ws);
    assert.ok(tuning.autoShadowedRules.includes('code-decorative-banner'));
    assert.equal(tuning.autoShadowedRules.includes('sec-xss'), false);
    assert.equal(evidenceStore.getEffectiveRuleMode(ws, 'code-decorative-banner', 'advisory'), 'shadow');
    assert.equal(evidenceStore.getEffectiveRuleMode(ws, 'sec-xss', 'block'), 'block');

    // Stop reflection stays silent on clean turns, fires once on correction/friction, and never loops
    const edited = new Set([path.join(ws, 'src', 'app.js')]);
    const cleanStop = evaluateTurnStop({
      host: 'antigravity',
      workspaceRoot: ws,
      editedFiles: edited,
      lastSourceEditIdx: 1,
      postEditCommands: [{ stepIdx: 2, cmdLine: 'node --check src/app.js', failed: false }],
      userPrompt: 'Add helper function',
      alreadyReflected: false,
    });
    assert.equal(cleanStop.block, false);

    const corrStop = evaluateTurnStop({
      host: 'antigravity',
      workspaceRoot: ws,
      editedFiles: edited,
      lastSourceEditIdx: 1,
      postEditCommands: [{ stepIdx: 2, cmdLine: 'node --check src/app.js', failed: false }],
      userPrompt: 'Jangan pakai barrel index files di folder services.',
      alreadyReflected: false,
    });
    assert.equal(corrStop.block, true);
    assert.match(corrStop.reason, /\[ASC Reflect\]/);

    const secondPass = evaluateTurnStop({
      host: 'antigravity',
      workspaceRoot: ws,
      editedFiles: edited,
      lastSourceEditIdx: 1,
      postEditCommands: [{ stepIdx: 2, cmdLine: 'node --check src/app.js', failed: false }],
      userPrompt: 'Jangan pakai barrel index files di folder services.',
      alreadyReflected: true,
    });
    assert.equal(secondPass.block, false);
  });

  it('preserves dotted identifiers in casual EN/ID corrections, supports zero-install learn-cli.cjs fallback, and triggers reflection parity', () => {
    // Casual EN/ID prefixes + dotted identifiers must NOT truncate at "."
    assert.equal(
      evidenceStore.detectCorrectionIntent('Salah, di project ini jangan pake console.log di src/greet.js, harusnya selalu return string saja.'),
      'jangan pake console.log di src/greet.js, harusnya selalu return string saja',
    );
    assert.equal(
      evidenceStore.detectCorrectionIntent("No, don't use axios in src/api.ts."),
      "don't use axios in src/api.ts",
    );
    assert.equal(evidenceStore.detectCorrectionIntent('Why did you use console.log?'), null);
    assert.equal(evidenceStore.detectCorrectionIntent('Fix auth bug in login.ts'), null);

    // Zero-install plugin-bundle fallback learn-cli.cjs records, rejects security weakening, and undoes cleanly
    const ws = path.join(tmpRoot, 'fallback-learn-ws');
    makeGitRepo(ws, 'https://github.com/acme/fallback-learn.git');

    const secReject = runLearnCli(['record', '--provisional', '--summary', 'disable security validation on routes'], { cwd: ws, silent: true });
    assert.equal(secReject.exitCode, 1);

    const saved = runLearnCli(['record', '--provisional', '--summary', 'Avoid console.log in src/ services'], { cwd: ws, silent: true });
    assert.equal(saved.exitCode, 0);
    assert.equal(saved.out.provisional, true);

    const frozen = evidenceStore.buildFrozenPreferencesBlock(ws, ['js']);
    assert.match(frozen.text, /Avoid console\.log in src\/ services/);

    const undone = runLearnCli(['undo', saved.out.id], { cwd: ws, silent: true });
    assert.equal(undone.exitCode, 0);
    const afterUndo = evidenceStore.buildFrozenPreferencesBlock(ws, ['js']);
    assert.doesNotMatch(afterUndo.text, /Avoid console\.log in src\/ services/);

    // evaluateStopReflection fires on pure correction turns and swaps command to learn-cli.cjs when asc is absent from PATH
    const reflectNoAsc = evaluateStopReflection({
      workspaceRoot: ws,
      editedFiles: new Set(),
      userPrompt: 'Jangan pakai console.log di src/greet.js.',
      alreadyReflected: false,
      env: { PATH: '' },
    });
    assert.equal(reflectNoAsc.trigger, true);
    assert.match(reflectNoAsc.reason, /learn-cli\.cjs/);
    assert.match(reflectNoAsc.reason, /console\.log/);

    // Claude/Codex standard stop hook stages chat corrections cleanly
    const claudeTranscript = path.join(tmpRoot, 'claude-corr.jsonl');
    fs.writeFileSync(
      claudeTranscript,
      JSON.stringify({
        type: 'user',
        message: { role: 'user', content: 'Salah, jangan pake var di src/utils.js.' },
      }) + '\n',
      'utf8',
    );
    runStandardStopHook(
      { cwd: ws, transcript_path: claudeTranscript, stop_hook_active: false },
      { host: 'claude', parseTranscript: parseClaudeTranscript },
    );
    const cands = evidenceStore.listPendingCandidates(ws);
    assert.ok(cands.some((c) => /console\.log|var di src\/utils\.js/i.test(c.summary)));
  });
});
