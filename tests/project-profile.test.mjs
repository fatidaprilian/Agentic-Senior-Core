import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import { runProfileCommand } from '../lib/cli/commands/profile.mjs';

const requireCJS = createRequire(import.meta.url);
const { resolveProjectProfile } = requireCJS('../.agents/plugins/agentic-senior-core/hooks/project-profile.cjs');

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
});
