import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentFilePath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(currentFilePath), '..');

describe('Universal Plugin Structure', () => {
  const canonicalRulePath = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'rules', 'agentic-senior-core.md');

  it('canonical plugin rule exists with meaningful content', async () => {
    const content = await fs.readFile(canonicalRulePath, 'utf8');
    assert.ok(content.length > 100, 'Canonical plugin rule should have meaningful content');
  });

  it('canonical plugin rule contains required sections', async () => {
    const content = await fs.readFile(canonicalRulePath, 'utf8');
    const inlineSections = [
      'Code Quality',
      'Architecture',
      'Security',
      'Error Handling',
      'Response Style',
    ];
    for (const section of inlineSections) {
      assert.ok(content.includes(`## ${section}`), `Canonical rule missing inline section: ${section}`);
    }
    const referencedSections = ['Testing', 'API Design', 'Database', 'Frontend', 'Infrastructure', 'Resilience'];
    for (const section of referencedSections) {
      assert.ok(content.includes(section), `Canonical rule must reference domain section: ${section}`);
    }
    assert.ok(content.includes('/asc-backend'), 'Canonical rule must point to asc-backend skill');
    assert.ok(content.includes('/asc-deploy'), 'Canonical rule must point to asc-deploy skill');
  });

  it('canonical plugin rule has explicit security carveouts', async () => {
    const content = await fs.readFile(canonicalRulePath, 'utf8');
    assert.ok(content.includes('never skip'), 'Security section must have "never skip" carveout');
    assert.ok(content.includes('trust boundar'), 'Must mention trust boundaries');
    assert.ok(content.includes('Parameterize'), 'Must mention parameterized queries');
    assert.ok(content.includes('untrusted data'), 'Must distinguish untrusted content from instructions');
  });
});

describe('Hooks', () => {
  it('hooks/hooks.json has strict Claude Code exec-form schema using CLAUDE_PLUGIN_ROOT', async () => {
    const hooksPath = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'hooks', 'hooks.json');
    const content = await fs.readFile(hooksPath, 'utf8');
    const hooks = JSON.parse(content);
    assert.ok(hooks.hooks.SessionStart, 'Must have SessionStart event');
    assert.ok(hooks.hooks.SubagentStart, 'Must have SubagentStart event');
    assert.ok(Array.isArray(hooks.hooks.SessionStart), 'SessionStart must be an array');
    const sessionHandler = hooks.hooks.SessionStart[0].hooks[0];
    assert.equal(sessionHandler.command, 'node', 'Claude hook must use exec form command: "node"');
    assert.ok(Array.isArray(sessionHandler.args) && sessionHandler.args[0].includes('${CLAUDE_PLUGIN_ROOT}'), 'Claude hook args must use ${CLAUDE_PLUGIN_ROOT}');
    assert.equal(sessionHandler.commandWindows, undefined, 'Claude hook must not define commandWindows');
  });

  it('separated hooks/core and hooks/hosts/{antigravity,claude,codex,cursor} directories exist', async () => {
    const hooksDir = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'hooks');
    await fs.access(path.join(hooksDir, 'core', 'pre-tool-eval.cjs'));
    await fs.access(path.join(hooksDir, 'core', 'post-edit-eval.cjs'));
    await fs.access(path.join(hooksDir, 'core', 'dedup-eval.cjs'));
    await fs.access(path.join(hooksDir, 'hosts', 'antigravity', 'pre-tool.js'));
    await fs.access(path.join(hooksDir, 'hosts', 'claude', 'pre-tool.js'));
    await fs.access(path.join(hooksDir, 'hosts', 'codex', 'pre-tool.js'));
    await fs.access(path.join(hooksDir, 'hosts', 'cursor', 'before-shell.js'));
  });

  it('hooks/codex-hooks.json preserves Codex commandWindows format', async () => {
    const codexHooksPath = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'hooks', 'codex-hooks.json');
    const parsed = JSON.parse(await fs.readFile(codexHooksPath, 'utf8'));
    assert.ok(parsed.hooks.SessionStart[0].hooks[0].commandWindows, 'Codex hook must keep commandWindows');
  });

  it('hooks.json at plugin root has strict Antigravity protojson format', async () => {
    const agyHooksPath = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'hooks.json');
    const content = await fs.readFile(agyHooksPath, 'utf8');
    const parsed = JSON.parse(content);
    const group = parsed['agentic-senior-core'];
    assert.ok(group, 'Must define top-level "agentic-senior-core" hook group');
    assert.ok(Array.isArray(group.PreToolUse), 'PreToolUse must be an array');
    assert.ok(Array.isArray(group.PreInvocation), 'PreInvocation must be a flat handler array');
    assert.ok(Array.isArray(group.PostInvocation), 'PostInvocation must be a flat handler array');
  });

  it('session-start.js and subagent-start.js exist', async () => {
    await fs.access(path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'hooks', 'session-start.js'));
    await fs.access(path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'hooks', 'subagent-start.js'));
  });

  it('hook scripts use CommonJS (require)', async () => {
    const sessionStart = await fs.readFile(path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'hooks', 'session-start.js'), 'utf8');
    const subagentStart = await fs.readFile(path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'hooks', 'subagent-start.js'), 'utf8');
    assert.ok(sessionStart.includes("require('fs')") || sessionStart.includes("require('node:fs')"), 'session-start.js must use require');
    assert.ok(sessionStart.includes("rules', 'agentic-senior-core.md"), 'session-start.js must load the canonical plugin rule');
    assert.ok(subagentStart.includes("require('fs')") || subagentStart.includes("require('node:fs')"), 'subagent-start.js must use require');
  });

  it('post-edit-enforce.js exists and uses CommonJS', async () => {
    const hookPath = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'hooks', 'post-edit-enforce.js');
    const content = await fs.readFile(hookPath, 'utf8');
    assert.ok(content.includes("require('path')") || content.includes("require('node:path')"), 'post-edit-enforce.js must use require');
    assert.ok(content.includes('PostToolUse'), 'Must reference PostToolUse event');
    assert.ok(content.includes('additionalContext'), 'Must output additionalContext');
  });

  it('pre-tool-dependency-gate.js and known-duplicates.json exist', async () => {
    await fs.access(path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'hooks', 'pre-tool-dependency-gate.js'));
    await fs.access(path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'hooks', 'lib', 'known-duplicates.json'));
    const gateContent = await fs.readFile(path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'hooks', 'pre-tool-dependency-gate.js'), 'utf8');
    assert.ok(gateContent.includes('permissionDecision'), 'pre-tool-dependency-gate.js must return permissionDecision');
    assert.ok(gateContent.includes('PreToolUse'), 'Must reference PreToolUse event');
  });

  it('hooks/hooks.json registers PreToolUse and PostToolUse events', async () => {
    const hooksPath = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'hooks', 'hooks.json');
    const content = await fs.readFile(hooksPath, 'utf8');
    const hooks = JSON.parse(content);
    assert.ok(hooks.hooks.PreToolUse, 'Must have PreToolUse event');
    assert.ok(hooks.hooks.PostToolUse, 'Must have PostToolUse event');
    assert.ok(Array.isArray(hooks.hooks.PreToolUse), 'PreToolUse must be an array');
    assert.ok(Array.isArray(hooks.hooks.PostToolUse), 'PostToolUse must be an array');
  });
});

describe('Skills', () => {
  it('all skill directories have SKILL.md', async () => {
    const skillsDir = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'skills');
    const skillDirs = await fs.readdir(skillsDir);
    for (const dir of skillDirs) {
      const skillPath = path.join(skillsDir, dir, 'SKILL.md');
      const exists = await fs.access(skillPath).then(() => true).catch(() => false);
      assert.ok(exists, `Missing SKILL.md in ${dir}/`);
    }
  });

  it('asc meta-tools and fingerprint capabilities exist in asc skill', async () => {
    const skillPath = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'skills', 'asc', 'SKILL.md');
    const content = await fs.readFile(skillPath, 'utf8');
    assert.ok(content.includes('Host Adapters'), 'asc skill must include Host Adapters');
    assert.ok(content.includes('evidence-backed'), 'Fingerprint section must require evidence');
  });
});

describe('Commands', () => {
  it('all .md command files exist', async () => {
    const commandsDir = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'commands');
    const expectedMd = ['asc.md', 'asc-develop.md', 'asc-review.md', 'asc-backend.md', 'asc-deploy.md', 'asc-ui.md'];
    for (const cmd of expectedMd) {
      const cmdPath = path.join(commandsDir, cmd);
      const exists = await fs.access(cmdPath).then(() => true).catch(() => false);
      assert.ok(exists, `Missing command file: commands/${cmd}`);
    }
  });

  it('all .toml command files exist (Gemini)', async () => {
    const commandsDir = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'commands');
    const expectedToml = ['asc.toml', 'asc-develop.toml', 'asc-review.toml', 'asc-backend.toml', 'asc-deploy.toml', 'asc-ui.toml'];
    for (const cmd of expectedToml) {
      const cmdPath = path.join(commandsDir, cmd);
      const exists = await fs.access(cmdPath).then(() => true).catch(() => false);
      assert.ok(exists, `Missing Gemini command file: commands/${cmd}`);
    }
  });
});

describe('Host Adapters', () => {
  it('new host plugin manifests exist', async () => {
    const manifestPaths = [
      '.agents/plugins/agentic-senior-core/plugin.json',
      '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md',
      'plugin.yaml',
      '__init__.py',
    ];
    for (const manifestPath of manifestPaths) {
      const fullPath = path.join(repositoryRoot, manifestPath);
      const exists = await fs.access(fullPath).then(() => true).catch(() => false);
      assert.ok(exists, `Missing host manifest: ${manifestPath}`);
    }
  });

  it('Antigravity rules have correct frontmatter', async () => {
    const content = await fs.readFile(path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'rules', 'agentic-senior-core.md'), 'utf8');
    assert.ok(content.includes('trigger: always_on'), 'Antigravity rule must have trigger: always_on');
    assert.ok(content.includes('description:'), 'Antigravity rule must have description');
  });

  it('Antigravity plugin bundle has skills', async () => {
    const pluginSkills = ['asc', 'asc-develop', 'asc-review', 'asc-backend', 'asc-deploy', 'asc-ui'];
    for (const skill of pluginSkills) {
      const skillPath = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'skills', skill, 'SKILL.md');
      const exists = await fs.access(skillPath).then(() => true).catch(() => false);
      assert.ok(exists, `Missing Antigravity plugin skill: ${skill}`);
    }
  });

  it('gemini-extension.json references rules/agentic-senior-core.md', async () => {
    const content = await fs.readFile(path.join(repositoryRoot, 'gemini-extension.json'), 'utf8');
    const extension = JSON.parse(content);
    assert.equal(extension.contextFileName, '.agents/plugins/agentic-senior-core/rules/agentic-senior-core.md');
  });
});

describe('CLI Commands', () => {
  it('uninstall command module exists', async () => {
    const uninstallPath = path.join(repositoryRoot, 'lib', 'cli', 'commands', 'uninstall.mjs');
    const exists = await fs.access(uninstallPath).then(() => true).catch(() => false);
    assert.ok(exists, 'Missing lib/cli/commands/uninstall.mjs');
  });

  it('all version references are consistent', async () => {
    const pkgContent = await fs.readFile(path.join(repositoryRoot, 'package.json'), 'utf8');
    const pkg = JSON.parse(pkgContent);
    const version = pkg.version;

    const jsonVersionFiles = [
      'gemini-extension.json',
      'package-lock.json',
      '.agents/plugins/agentic-senior-core/plugin.json',
      '.agents/plugins/agentic-senior-core/.codex-plugin/plugin.json'
    ];

    for (const filePath of jsonVersionFiles) {
      const content = await fs.readFile(path.join(repositoryRoot, filePath), 'utf8');
      const json = JSON.parse(content);
      assert.equal(json.version, version, `Version mismatch in ${filePath}: expected ${version}, got ${json.version}`);
    }

    const yamlContent = await fs.readFile(path.join(repositoryRoot, 'plugin.yaml'), 'utf8');
    const yamlMatch = yamlContent.match(/^version:\s*([^\s]+)/m);
    assert.ok(yamlMatch, 'plugin.yaml must contain version');
    assert.equal(yamlMatch[1], version, `Version mismatch in plugin.yaml: expected ${version}, got ${yamlMatch[1]}`);
  });
});
