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
const { scanCodebaseProfile } = requireCJS('../.agents/plugins/agentic-senior-core/hooks/codebase-profiler.cjs');

const currentFilePath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(currentFilePath), '..');
const pluginRoot = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core');

describe('Plug-and-Use Codebase Profiler', () => {
  it('stays silent on tiny workspaces (< 3 source files) without touching workspace root', async () => {
    const tmpWs = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-tiny-'));
    const tmpCfgHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-cfg-'));
    const prevHome = process.env.ASC_CONFIG_HOME;

    try {
      process.env.ASC_CONFIG_HOME = tmpCfgHome;
      await fs.writeFile(path.join(tmpWs, 'index.js'), 'console.log("ok");\n', 'utf8');
      const profile = scanCodebaseProfile(tmpWs);
      assert.equal(profile.sourceFileCount, 1);
      assert.equal(profile.formatted, '');
      assert.deepEqual(await fs.readdir(tmpWs), ['index.js']);
    } finally {
      if (prevHome === undefined) delete process.env.ASC_CONFIG_HOME;
      else process.env.ASC_CONFIG_HOME = prevHome;
      await fs.rm(tmpWs, { recursive: true, force: true });
      await fs.rm(tmpCfgHome, { recursive: true, force: true });
    }
  });

  it('extracts stack, layers, import flow, naming, tests, and deps with deterministic cache hit', async () => {
    const tmpWs = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-app-'));
    const tmpCfgHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-cfg-'));
    const prevHome = process.env.ASC_CONFIG_HOME;

    try {
      process.env.ASC_CONFIG_HOME = tmpCfgHome;
      await fs.mkdir(path.join(tmpWs, 'src', 'controllers'), { recursive: true });
      await fs.mkdir(path.join(tmpWs, 'src', 'services'), { recursive: true });
      await fs.mkdir(path.join(tmpWs, 'src', 'repos'), { recursive: true });
      await fs.mkdir(path.join(tmpWs, 'tests'), { recursive: true });

      await fs.writeFile(path.join(tmpWs, 'package.json'), JSON.stringify({
        name: 'orders-api',
        dependencies: { express: '^4.19.0', zod: '^3.23.0' },
      }), 'utf8');
      await fs.writeFile(
        path.join(tmpWs, 'src', 'controllers', 'order-controller.js'),
        "import { createOrder } from '../services/order-service.js';\nexport function handle() { return createOrder(); }\n",
        'utf8',
      );
      await fs.writeFile(
        path.join(tmpWs, 'src', 'services', 'order-service.js'),
        "import { saveOrder } from '../repos/order-repo.js';\nexport function createOrder() { return saveOrder(); }\n",
        'utf8',
      );
      await fs.writeFile(
        path.join(tmpWs, 'src', 'repos', 'order-repo.js'),
        'export function saveOrder() { return true; }\n',
        'utf8',
      );
      await fs.writeFile(
        path.join(tmpWs, 'tests', 'order-service.test.js'),
        "import assert from 'node:assert/strict';\nassert.ok(true);\n",
        'utf8',
      );

      const first = scanCodebaseProfile(tmpWs);
      assert.equal(first.fromCache, false);
      assert.ok(first.languages.includes('js'));
      assert.equal(first.namingStyle, 'kebab-case');
      assert.equal(first.testConvention.placement, 'separate');
      assert.equal(first.testConvention.dominantSuffix, '.test.js');
      assert.ok(first.importEdges.some((e) => e.edge === 'src/controllers -> src/services'));
      assert.ok(first.importEdges.some((e) => e.edge === 'src/services -> src/repos'));
      assert.deepEqual(first.dependencies, ['express', 'zod']);
      assert.ok(first.formatted.startsWith('[ASC Codebase Profile'));
      assert.ok(first.cachePath.startsWith(tmpCfgHome));

      // Workspace root must remain untouched (cache lives strictly out-of-repo)
      const rootEntries = await fs.readdir(tmpWs);
      assert.equal(rootEntries.includes('.asc'), false);

      // Second run with unchanged workspace hits cache and emits byte-identical summary
      const second = scanCodebaseProfile(tmpWs);
      assert.equal(second.fromCache, true);
      assert.equal(second.formatted, first.formatted);

      // CLI --scan --json and SessionStart hook integration
      const cliOut = await runProfileCommand(['--scan', '--json'], { cwd: tmpWs });
      assert.equal(cliOut.namingStyle, 'kebab-case');
      assert.equal(cliOut.fromCache, false);

      const sessionStart = path.join(pluginRoot, 'hooks', 'session-start.js');
      const hookRes = spawnSync(process.execPath, [sessionStart], {
        cwd: pluginRoot,
        env: { ...process.env, ASC_CONFIG_HOME: tmpCfgHome },
        input: JSON.stringify({ workspacePaths: [tmpWs], invocationNum: 0 }),
        encoding: 'utf8',
      });
      assert.equal(hookRes.status, 0);
      const out = JSON.parse(hookRes.stdout.trim());
      const injectedText = out.injectSteps.map((s) => s.systemMessage.systemMessage).join('\n');
      assert.match(injectedText, /\[ASC Codebase Profile/);
      assert.match(injectedText, /src\/controllers -> src\/services/);
    } finally {
      if (prevHome === undefined) delete process.env.ASC_CONFIG_HOME;
      else process.env.ASC_CONFIG_HOME = prevHome;
      await fs.rm(tmpWs, { recursive: true, force: true });
      await fs.rm(tmpCfgHome, { recursive: true, force: true });
    }
  });

  it('invalidates codebase-profile cache on git worktree branch switches and .csproj edits', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-wt-inv-'));
    const tmpWtParent = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-wt-child-'));
    const tmpCfgHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-prof-wt-cfg-'));
    const prevHome = process.env.ASC_CONFIG_HOME;

    try {
      process.env.ASC_CONFIG_HOME = tmpCfgHome;
      const mainRepo = path.join(tmpRoot, 'dotnet-repo');
      const wtDir = path.join(tmpWtParent, 'feat-wt');
      await fs.mkdir(path.join(mainRepo, 'src'), { recursive: true });
      await fs.writeFile(path.join(mainRepo, 'App.csproj'), '<Project Sdk="Microsoft.NET.Sdk"></Project>\n', 'utf8');
      await fs.writeFile(path.join(mainRepo, 'src', 'OrderService.cs'), 'public class OrderService {}\n', 'utf8');
      await fs.writeFile(path.join(mainRepo, 'src', 'InvoiceService.cs'), 'public class InvoiceService {}\n', 'utf8');
      await fs.writeFile(path.join(mainRepo, 'src', 'Program.cs'), 'public class Program {}\n', 'utf8');

      const gitRun = (args, cwd) => {
        const res = spawnSync('git', args, {
          cwd,
          env: {
            ...process.env,
            GIT_AUTHOR_NAME: 'Dev',
            GIT_AUTHOR_EMAIL: 'dev@example.com',
            GIT_COMMITTER_NAME: 'Dev',
            GIT_COMMITTER_EMAIL: 'dev@example.com',
          },
          encoding: 'utf8',
        });
        assert.equal(res.status, 0, res.stderr);
      };

      gitRun(['init'], mainRepo);
      gitRun(['add', '.'], mainRepo);
      gitRun(['commit', '-m', 'init'], mainRepo);
      gitRun(['worktree', 'add', '-b', 'branch-a', wtDir], mainRepo);

      const first = scanCodebaseProfile(wtDir);
      assert.equal(first.fromCache, false);
      assert.equal(scanCodebaseProfile(wtDir).fromCache, true);

      // Switching branches inside worktree must invalidate cache via gitDir/HEAD
      gitRun(['checkout', '-b', 'branch-b'], wtDir);
      const afterBranchSwitch = scanCodebaseProfile(wtDir);
      assert.equal(afterBranchSwitch.fromCache, false);
      assert.equal(scanCodebaseProfile(wtDir).fromCache, true);

      // Modifying .csproj size/content must invalidate cache
      await fs.writeFile(
        path.join(wtDir, 'App.csproj'),
        '<Project Sdk="Microsoft.NET.Sdk"><ItemGroup><PackageReference Include="Serilog" Version="4.0.0" /></ItemGroup></Project>\n',
        'utf8'
      );
      const afterCsprojEdit = scanCodebaseProfile(wtDir);
      assert.equal(afterCsprojEdit.fromCache, false);
    } finally {
      if (prevHome === undefined) delete process.env.ASC_CONFIG_HOME;
      else process.env.ASC_CONFIG_HOME = prevHome;
      await fs.rm(tmpWtParent, { recursive: true, force: true });
      await fs.rm(tmpRoot, { recursive: true, force: true });
      await fs.rm(tmpCfgHome, { recursive: true, force: true });
    }
  });
});
