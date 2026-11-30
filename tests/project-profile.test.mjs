import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { runProfileCommand } from '../lib/cli/commands/profile.mjs';
import { addRule } from '../lib/core/adaptive-preferences.mjs';

const requireCJS = createRequire(import.meta.url);
const { resolveProjectProfile } = requireCJS('../.agents/plugins/agentic-senior-core/hooks/project-profile.cjs');
const { resolveRepoIdentity, getProjectConfigDir } = requireCJS('../.agents/plugins/agentic-senior-core/hooks/path-util.cjs');
const { buildSessionContext } = requireCJS('../.agents/plugins/agentic-senior-core/hooks/core/session-context.cjs');
const { evaluatePreTool } = requireCJS('../.agents/plugins/agentic-senior-core/hooks/core/pre-tool-eval.cjs');

const currentFilePath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(currentFilePath), '..');
const pluginRoot = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core');

describe('Zero-Footprint Project Profile & Context Detection', () => {
  it('detects empty workspace as solo and creates zero files in workspace', async () => {
    const tmpWs = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-solo-'));
    const tmpCfgHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-home-'));
    const prevHome = process.env.ASC_CONFIG_HOME;

    try {
      process.env.ASC_CONFIG_HOME = tmpCfgHome;
      const profile = resolveProjectProfile(tmpWs);
      assert.equal(profile.detectedProfile, 'solo');
      assert.equal(profile.profile, 'solo');
      assert.equal(profile.ui.aestheticSlopChecks, true);
      assert.equal(profile.ui.copyAudit, 'advisory');
      assert.deepEqual(await fs.readdir(tmpWs), [], 'Profile resolution must leave workspace clean');
    } finally {
      if (prevHome === undefined) delete process.env.ASC_CONFIG_HOME;
      else process.env.ASC_CONFIG_HOME = prevHome;
      await fs.rm(tmpWs, { recursive: true, force: true });
      await fs.rm(tmpCfgHome, { recursive: true, force: true });
    }
  });

  it('auto-detects team signals read-only as team-guest and disables subjective aesthetic slop checks', async () => {
    const tmpWs = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-team-'));
    const tmpCfgHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-home-'));
    const prevHome = process.env.ASC_CONFIG_HOME;

    try {
      process.env.ASC_CONFIG_HOME = tmpCfgHome;
      await fs.mkdir(path.join(tmpWs, '.github'), { recursive: true });
      await fs.writeFile(path.join(tmpWs, '.github', 'CODEOWNERS'), '* @platform-team\n', 'utf8');
      await fs.mkdir(path.join(tmpWs, '.husky'), { recursive: true });

      const profile = resolveProjectProfile(tmpWs);
      assert.equal(profile.detectedProfile, 'team-guest');
      assert.equal(profile.profile, 'team-guest');
      assert.ok(profile.signals.includes('codeowners'));
      assert.ok(profile.signals.includes('team-git-hooks'));
      assert.equal(profile.ui.aestheticSlopChecks, false);

      // Verify post-edit-enforce skips aesthetic notes while keeping engineering checks active
      const enforceScript = path.join(pluginRoot, 'hooks', 'post-edit-enforce.js');
      const uiPath = path.join(tmpWs, 'Panel.tsx');
      await fs.writeFile(
        uiPath,
        '<button className="from-purple-500 to-blue-500 outline-none">Action</button>',
        'utf8'
      );
      const transcriptPath = path.join(tmpCfgHome, 'transcript.jsonl');
      await fs.writeFile(
        transcriptPath,
        JSON.stringify({
          step_index: 1,
          type: 'PLANNER_RESPONSE',
          tool_calls: [{ name: 'write_file', args: { Path: uiPath, Content: '...' } }],
        }) + '\n',
        'utf8'
      );

      const res = spawnSync(process.execPath, [enforceScript], {
        cwd: pluginRoot,
        env: { ...process.env, ASC_CONFIG_HOME: tmpCfgHome },
        input: JSON.stringify({ invocationNum: 1, initialNumSteps: 0, workspacePaths: [tmpWs], transcriptPath }),
        encoding: 'utf8',
      });
      assert.equal(res.status, 0);
      const out = JSON.parse(res.stdout.trim());
      assert.ok(Array.isArray(out.injectSteps) && out.injectSteps.length > 0);
      const combined = out.injectSteps.map((s) => s.systemMessage.systemMessage).join('\n');
      assert.match(combined, /outline-none/);
      assert.equal(combined.includes('purple-to-blue gradient'), false, 'team-guest must suppress aesthetic slop notes');
    } finally {
      if (prevHome === undefined) delete process.env.ASC_CONFIG_HOME;
      else process.env.ASC_CONFIG_HOME = prevHome;
      await fs.rm(tmpWs, { recursive: true, force: true });
      await fs.rm(tmpCfgHome, { recursive: true, force: true });
    }
  });

  it('persists and resets overrides via runProfileCommand outside the workspace', async () => {
    const tmpWs = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-cli-'));
    const tmpCfgHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-home-'));
    const prevHome = process.env.ASC_CONFIG_HOME;

    try {
      process.env.ASC_CONFIG_HOME = tmpCfgHome;

      await runProfileCommand(['--set', 'team-guest', '--json'], { cwd: tmpWs });
      await runProfileCommand(['--ui-aesthetic', 'off', '--json'], { cwd: tmpWs });
      await runProfileCommand(['--allow-dep', 'left-pad', '--json'], { cwd: tmpWs });

      const updated = resolveProjectProfile(tmpWs);
      assert.equal(updated.profile, 'team-guest');
      assert.equal(updated.ui.aestheticSlopChecks, false);
      assert.ok(updated.effectiveConfigPath.startsWith(tmpCfgHome));

      const allowPath = path.join(path.dirname(updated.effectiveConfigPath), 'dependency-allowlist.json');
      const allowJson = JSON.parse(await fs.readFile(allowPath, 'utf8'));
      assert.ok(allowJson.allowedDependencies.includes('left-pad'));

      await runProfileCommand(['--reset', '--json'], { cwd: tmpWs });
      const resetProfile = resolveProjectProfile(tmpWs);
      assert.equal(resetProfile.profile, 'solo');

      assert.deepEqual(await fs.readdir(tmpWs), [], 'CLI profile commands must never create files in workspace');
    } finally {
      if (prevHome === undefined) delete process.env.ASC_CONFIG_HOME;
      else process.env.ASC_CONFIG_HOME = prevHome;
      await fs.rm(tmpWs, { recursive: true, force: true });
      await fs.rm(tmpCfgHome, { recursive: true, force: true });
    }
  });

  it('ignores bot commits and same-author GitHub noreply commits when classifying solo vs team-guest', async () => {
    const tmpWs = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-git-'));
    const tmpCfgHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-git-home-'));
    const prevHome = process.env.ASC_CONFIG_HOME;

    try {
      process.env.ASC_CONFIG_HOME = tmpCfgHome;
      const runGit = (args, extraEnv = {}) => {
        const res = spawnSync('git', args, {
          cwd: tmpWs,
          env: { ...process.env, ...extraEnv },
          encoding: 'utf8',
        });
        assert.equal(res.status, 0, `git ${args.join(' ')} failed: ${res.stderr}`);
      };

      runGit(['init']);
      await fs.writeFile(path.join(tmpWs, 'a.txt'), 'v1\n', 'utf8');
      runGit(['add', '.']);
      runGit(['commit', '-m', 'init'], {
        GIT_AUTHOR_NAME: 'Solo Dev',
        GIT_AUTHOR_EMAIL: 'solo@example.com',
        GIT_COMMITTER_NAME: 'Solo Dev',
        GIT_COMMITTER_EMAIL: 'solo@example.com',
      });

      await fs.writeFile(path.join(tmpWs, 'a.txt'), 'v2\n', 'utf8');
      runGit(['add', '.']);
      runGit(['commit', '-m', 'chore: bump dep'], {
        GIT_AUTHOR_NAME: 'dependabot[bot]',
        GIT_AUTHOR_EMAIL: '49699333+dependabot[bot]@users.noreply.github.com',
        GIT_COMMITTER_NAME: 'GitHub',
        GIT_COMMITTER_EMAIL: 'noreply@github.com',
      });

      await fs.writeFile(path.join(tmpWs, 'a.txt'), 'v3\n', 'utf8');
      runGit(['add', '.']);
      runGit(['commit', '-m', 'edit via web'], {
        GIT_AUTHOR_NAME: 'Solo Dev',
        GIT_AUTHOR_EMAIL: '12345+solodev@users.noreply.github.com',
        GIT_COMMITTER_NAME: 'Solo Dev',
        GIT_COMMITTER_EMAIL: '12345+solodev@users.noreply.github.com',
      });

      const soloProfile = resolveProjectProfile(tmpWs);
      assert.equal(soloProfile.detectedProfile, 'solo');

      await fs.writeFile(path.join(tmpWs, 'a.txt'), 'v4\n', 'utf8');
      runGit(['add', '.']);
      runGit(['commit', '-m', 'teammate change'], {
        GIT_AUTHOR_NAME: 'Second Engineer',
        GIT_AUTHOR_EMAIL: 'second@example.com',
        GIT_COMMITTER_NAME: 'Second Engineer',
        GIT_COMMITTER_EMAIL: 'second@example.com',
      });

      const teamProfile = resolveProjectProfile(tmpWs);
      assert.equal(teamProfile.detectedProfile, 'team-guest');
      assert.ok(teamProfile.signals.includes('multi-author-git'));
    } finally {
      if (prevHome === undefined) delete process.env.ASC_CONFIG_HOME;
      else process.env.ASC_CONFIG_HOME = prevHome;
      await fs.rm(tmpWs, { recursive: true, force: true });
      await fs.rm(tmpCfgHome, { recursive: true, force: true });
    }
  });

  it('prevents false team-guest on solo starters while detecting PR templates and proven single-author history', async () => {
    const tmpWs = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-signals-'));
    const tmpCfgHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-sig-home-'));
    const prevHome = process.env.ASC_CONFIG_HOME;

    try {
      process.env.ASC_CONFIG_HOME = tmpCfgHome;
      const runGit = (args) => {
        const res = spawnSync('git', args, {
          cwd: tmpWs,
          env: {
            ...process.env,
            GIT_AUTHOR_NAME: 'Solo Starter',
            GIT_AUTHOR_EMAIL: 'starter@example.com',
            GIT_COMMITTER_NAME: 'Solo Starter',
            GIT_COMMITTER_EMAIL: 'starter@example.com',
          },
          encoding: 'utf8',
        });
        assert.equal(res.status, 0, `git ${args.join(' ')} failed: ${res.stderr}`);
      };

      await fs.writeFile(path.join(tmpWs, 'components.json'), '{}', 'utf8');
      await fs.mkdir(path.join(tmpWs, '.husky'), { recursive: true });
      let profile = resolveProjectProfile(tmpWs);
      assert.equal(profile.detectedProfile, 'solo', 'design-system + husky alone must stay solo');

      await fs.rm(path.join(tmpWs, '.husky'), { recursive: true, force: true });
      await fs.writeFile(path.join(tmpWs, 'CLAUDE.md'), '# Rules\n', 'utf8');
      profile = resolveProjectProfile(tmpWs);
      assert.equal(profile.detectedProfile, 'solo', 'design-system + CLAUDE.md alone must stay solo');

      await fs.mkdir(path.join(tmpWs, '.husky'), { recursive: true });
      profile = resolveProjectProfile(tmpWs);
      assert.equal(profile.detectedProfile, 'team-guest', '3 weak signals without git history falls back to team-guest');

      runGit(['init']);
      for (let i = 1; i <= 5; i++) {
        await fs.writeFile(path.join(tmpWs, 'app.txt'), `v${i}\n`, 'utf8');
        runGit(['add', '.']);
        runGit(['commit', '-m', `solo commit ${i}`]);
      }
      profile = resolveProjectProfile(tmpWs);
      assert.equal(profile.detectedProfile, 'solo', '5 commits by single human author overrides 3 weak starter signals');

      await fs.mkdir(path.join(tmpWs, '.github'), { recursive: true });
      await fs.writeFile(path.join(tmpWs, '.github', 'PULL_REQUEST_TEMPLATE.md'), '## Summary\n', 'utf8');
      profile = resolveProjectProfile(tmpWs);
      assert.equal(profile.detectedProfile, 'team-guest');
      assert.ok(profile.signals.includes('pr-template'));
    } finally {
      if (prevHome === undefined) delete process.env.ASC_CONFIG_HOME;
      else process.env.ASC_CONFIG_HOME = prevHome;
      await fs.rm(tmpWs, { recursive: true, force: true });
      await fs.rm(tmpCfgHome, { recursive: true, force: true });
    }
  });

  it('retains team-guest multi-author detection beyond 25 consecutive single-author commits', async () => {
    const tmpWs = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-100-'));
    const tmpCfgHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-100-home-'));
    const prevHome = process.env.ASC_CONFIG_HOME;

    try {
      process.env.ASC_CONFIG_HOME = tmpCfgHome;
      const commitAs = async (fileContent, name, email, msg) => {
        await fs.writeFile(path.join(tmpWs, 'log.txt'), fileContent, 'utf8');
        const addRes = spawnSync('git', ['add', '.'], { cwd: tmpWs, encoding: 'utf8' });
        assert.equal(addRes.status, 0);
        const res = spawnSync('git', ['commit', '-m', msg], {
          cwd: tmpWs,
          env: {
            ...process.env,
            GIT_AUTHOR_NAME: name,
            GIT_AUTHOR_EMAIL: email,
            GIT_COMMITTER_NAME: name,
            GIT_COMMITTER_EMAIL: email,
          },
          encoding: 'utf8',
        });
        assert.equal(res.status, 0, res.stderr);
      };

      assert.equal(spawnSync('git', ['init'], { cwd: tmpWs, encoding: 'utf8' }).status, 0);
      await commitAs('0\n', 'Alice', 'alice@example.com', 'initial teammate commit');
      for (let i = 1; i <= 30; i++) {
        await commitAs(`${i}\n`, 'Bob', 'bob@example.com', `bob sprint commit ${i}`);
      }

      const profile = resolveProjectProfile(tmpWs);
      assert.equal(profile.detectedProfile, 'team-guest');
      assert.ok(profile.signals.includes('multi-author-git'));
    } finally {
      if (prevHome === undefined) delete process.env.ASC_CONFIG_HOME;
      else process.env.ASC_CONFIG_HOME = prevHome;
      await fs.rm(tmpWs, { recursive: true, force: true });
      await fs.rm(tmpCfgHome, { recursive: true, force: true });
    }
  });

  it('auto-migrates out-of-repo config across path -> git-common-dir -> remote transitions', async () => {
    const tmpWs = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-mig-'));
    const tmpCfgHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-mig-home-'));
    const prevHome = process.env.ASC_CONFIG_HOME;

    try {
      process.env.ASC_CONFIG_HOME = tmpCfgHome;

      // Phase 1: from scratch (no .git)
      assert.equal(resolveRepoIdentity(tmpWs).source, 'path');
      const pathDir = getProjectConfigDir(tmpWs);
      await runProfileCommand(['--allow-dep', 'left-pad', '--json'], { cwd: tmpWs });
      addRule({
        cwd: tmpWs,
        scope: 'project',
        rule: { pattern: 'use-zod', type: 'taste', reason: 'Validate inputs with zod' },
      });
      assert.ok((await fs.readdir(pathDir)).includes('dependency-allowlist.json'));

      // Phase 2: git init -> migrates path dir to git-common-dir
      assert.equal(spawnSync('git', ['init'], { cwd: tmpWs, encoding: 'utf8' }).status, 0);
      assert.equal(resolveRepoIdentity(tmpWs).source, 'git-common-dir');
      const gitDir = getProjectConfigDir(tmpWs);
      assert.notEqual(gitDir, pathDir);
      const gitAllow = JSON.parse(await fs.readFile(path.join(gitDir, 'dependency-allowlist.json'), 'utf8'));
      assert.ok(gitAllow.allowedDependencies.includes('left-pad'));
      const gitPrefs = JSON.parse(await fs.readFile(path.join(gitDir, 'adaptive_preferences.json'), 'utf8'));
      assert.equal(gitPrefs.rules[0].pattern, 'use-zod');
      await assert.rejects(() => fs.access(pathDir));

      // Phase 3: git remote add origin -> migrates git-common-dir to remote
      assert.equal(
        spawnSync('git', ['remote', 'add', 'origin', 'https://github.com/acme/migrated-app.git'], {
          cwd: tmpWs,
          encoding: 'utf8',
        }).status,
        0
      );
      assert.equal(resolveRepoIdentity(tmpWs).source, 'remote');
      const remoteDir = getProjectConfigDir(tmpWs);
      assert.notEqual(remoteDir, gitDir);
      const remoteAllow = JSON.parse(await fs.readFile(path.join(remoteDir, 'dependency-allowlist.json'), 'utf8'));
      assert.ok(remoteAllow.allowedDependencies.includes('left-pad'));
      const remotePrefs = JSON.parse(await fs.readFile(path.join(remoteDir, 'adaptive_preferences.json'), 'utf8'));
      assert.equal(remotePrefs.rules[0].pattern, 'use-zod');
      await assert.rejects(() => fs.access(gitDir));
    } finally {
      if (prevHome === undefined) delete process.env.ASC_CONFIG_HOME;
      else process.env.ASC_CONFIG_HOME = prevHome;
      await fs.rm(tmpWs, { recursive: true, force: true });
      await fs.rm(tmpCfgHome, { recursive: true, force: true });
    }
  });

  it('surfaces a transition notice when manual solo override conflicts with detected team-guest signals', async () => {
    const tmpWs = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-mismatch-'));
    const tmpCfgHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-mm-home-'));
    const prevHome = process.env.ASC_CONFIG_HOME;

    try {
      process.env.ASC_CONFIG_HOME = tmpCfgHome;
      await runProfileCommand(['--set', 'solo', '--json'], { cwd: tmpWs });
      await fs.mkdir(path.join(tmpWs, '.github'), { recursive: true });
      await fs.writeFile(path.join(tmpWs, '.github', 'CODEOWNERS'), '* @platform\n', 'utf8');

      const profile = resolveProjectProfile(tmpWs);
      assert.equal(profile.profile, 'solo');
      assert.equal(profile.detectedProfile, 'team-guest');
      assert.equal(profile.manualOverride, 'solo');
      assert.equal(profile.profileMismatch, true);

      const sessionCtx = buildSessionContext(tmpWs, pluginRoot, { includeRules: false });
      assert.match(sessionCtx.text, /\[ASC Profile Notice\]/);
      assert.match(sessionCtx.text, /asc profile --reset/);
    } finally {
      if (prevHome === undefined) delete process.env.ASC_CONFIG_HOME;
      else process.env.ASC_CONFIG_HOME = prevHome;
      await fs.rm(tmpWs, { recursive: true, force: true });
      await fs.rm(tmpCfgHome, { recursive: true, force: true });
    }
  });

  it('invalidates fingerprint cache on newly watched markers and detects multi-author history inside git worktrees', async () => {
    const tmpWs = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-wt-'));
    const tmpWt = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-wt-child-'));
    const tmpCfgHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-wt-home-'));
    const prevHome = process.env.ASC_CONFIG_HOME;

    try {
      process.env.ASC_CONFIG_HOME = tmpCfgHome;
      const cacheWs = path.join(tmpWs, 'cache-check');
      await fs.mkdir(cacheWs, { recursive: true });
      assert.equal(resolveProjectProfile(cacheWs).detectedProfile, 'solo');

      await fs.mkdir(path.join(cacheWs, '.gitlab'), { recursive: true });
      await fs.writeFile(path.join(cacheWs, '.gitlab', 'CODEOWNERS'), '* @backend\n', 'utf8');
      const updated = resolveProjectProfile(cacheWs);
      assert.equal(updated.detectedProfile, 'team-guest');
      assert.ok(updated.signals.includes('codeowners'));

      const mainRepo = path.join(tmpWs, 'main-repo');
      const wtDir = path.join(tmpWt, 'feature-wt');
      await fs.mkdir(mainRepo, { recursive: true });
      assert.equal(spawnSync('git', ['init'], { cwd: mainRepo, encoding: 'utf8' }).status, 0);

      const commitInMain = async (content, name, email, msg) => {
        await fs.writeFile(path.join(mainRepo, 'file.txt'), content, 'utf8');
        assert.equal(spawnSync('git', ['add', '.'], { cwd: mainRepo, encoding: 'utf8' }).status, 0);
        const res = spawnSync('git', ['commit', '-m', msg], {
          cwd: mainRepo,
          env: {
            ...process.env,
            GIT_AUTHOR_NAME: name,
            GIT_AUTHOR_EMAIL: email,
            GIT_COMMITTER_NAME: name,
            GIT_COMMITTER_EMAIL: email,
          },
          encoding: 'utf8',
        });
        assert.equal(res.status, 0, res.stderr);
      };

      await commitInMain('a\n', 'Dev One', 'one@example.com', 'first commit');
      await commitInMain('b\n', 'Dev Two', 'two@example.com', 'second commit');

      const wtRes = spawnSync('git', ['worktree', 'add', '-b', 'feat-wt', wtDir], {
        cwd: mainRepo,
        encoding: 'utf8',
      });
      assert.equal(wtRes.status, 0, wtRes.stderr);

      const wtProfile = resolveProjectProfile(wtDir);
      assert.equal(wtProfile.detectedProfile, 'team-guest');
      assert.ok(wtProfile.signals.includes('multi-author-git'));
    } finally {
      if (prevHome === undefined) delete process.env.ASC_CONFIG_HOME;
      else process.env.ASC_CONFIG_HOME = prevHome;
      await fs.rm(tmpWt, { recursive: true, force: true });
      await fs.rm(tmpWs, { recursive: true, force: true });
      await fs.rm(tmpCfgHome, { recursive: true, force: true });
    }
  });

  it('guards new root CONVENTIONS.md on team-guest repos while allowing existing files and solo repos', async () => {
    const tmpTeam = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-conv-team-'));
    const tmpSolo = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-conv-solo-'));
    const tmpCfgHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-conv-home-'));
    const prevHome = process.env.ASC_CONFIG_HOME;

    try {
      process.env.ASC_CONFIG_HOME = tmpCfgHome;
      await fs.mkdir(path.join(tmpTeam, '.github'), { recursive: true });
      await fs.writeFile(path.join(tmpTeam, '.github', 'CODEOWNERS'), '* @team\n', 'utf8');

      const teamNew = evaluatePreTool({
        toolName: 'Write',
        toolInput: {
          file_path: path.join(tmpTeam, 'CONVENTIONS.md'),
          content: '# Conventions\n',
        },
        workspaceRoot: tmpTeam,
      });
      assert.equal(teamNew.action, 'ask');
      assert.equal(teamNew.ruleId, 'team-guest-footprint');

      await fs.writeFile(path.join(tmpTeam, 'CONVENTIONS.md'), '# Existing\n', 'utf8');
      const teamExisting = evaluatePreTool({
        toolName: 'Write',
        toolInput: {
          file_path: path.join(tmpTeam, 'CONVENTIONS.md'),
          content: '# Updated\n',
        },
        workspaceRoot: tmpTeam,
      });
      assert.equal(teamExisting.action, 'allow');

      const soloNew = evaluatePreTool({
        toolName: 'Write',
        toolInput: {
          file_path: path.join(tmpSolo, 'CONVENTIONS.md'),
          content: '# Solo\n',
        },
        workspaceRoot: tmpSolo,
      });
      assert.equal(soloNew.action, 'allow');
    } finally {
      if (prevHome === undefined) delete process.env.ASC_CONFIG_HOME;
      else process.env.ASC_CONFIG_HOME = prevHome;
      await fs.rm(tmpTeam, { recursive: true, force: true });
      await fs.rm(tmpSolo, { recursive: true, force: true });
      await fs.rm(tmpCfgHome, { recursive: true, force: true });
    }
  });

  it('ignores AI agent authors and collapses same-name multi-email + .mailmap commits to solo', async () => {
    const tmpWs = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-ai-'));
    const tmpCfgHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-ai-home-'));
    const prevHome = process.env.ASC_CONFIG_HOME;

    try {
      process.env.ASC_CONFIG_HOME = tmpCfgHome;
      const commitAs = async (fileContent, name, email, msg) => {
        await fs.writeFile(path.join(tmpWs, 'app.txt'), fileContent, 'utf8');
        assert.equal(spawnSync('git', ['add', '.'], { cwd: tmpWs, encoding: 'utf8' }).status, 0);
        const res = spawnSync('git', ['commit', '-m', msg], {
          cwd: tmpWs,
          env: {
            ...process.env,
            GIT_AUTHOR_NAME: name,
            GIT_AUTHOR_EMAIL: email,
            GIT_COMMITTER_NAME: name,
            GIT_COMMITTER_EMAIL: email,
          },
          encoding: 'utf8',
        });
        assert.equal(res.status, 0, res.stderr);
      };

      assert.equal(spawnSync('git', ['init'], { cwd: tmpWs, encoding: 'utf8' }).status, 0);
      await commitAs('1\n', 'fatidaprilian', 'farid@gmail.com', 'human commit 1');
      await commitAs('2\n', 'fatidaprilian', 'bot@example.com', 'human commit 2 alt email');
      await commitAs('3\n', 'Kiro Agent', '244629292+kiro-agent@users.noreply.github.com', 'kiro commit');
      await commitAs('4\n', 'Claude', 'noreply@anthropic.com', 'claude commit');
      await commitAs('5\n', 'Legacy Alias', 'legacy@alias.dev', 'aliased commit');
      await fs.writeFile(path.join(tmpWs, '.mailmap'), 'fatidaprilian <farid@gmail.com> Legacy Alias <legacy@alias.dev>\n', 'utf8');

      const profile = resolveProjectProfile(tmpWs);
      assert.equal(profile.detectedProfile, 'solo');
      assert.deepEqual(profile.signals, []);
    } finally {
      if (prevHome === undefined) delete process.env.ASC_CONFIG_HOME;
      else process.env.ASC_CONFIG_HOME = prevHome;
      await fs.rm(tmpWs, { recursive: true, force: true });
      await fs.rm(tmpCfgHome, { recursive: true, force: true });
    }
  });
});
