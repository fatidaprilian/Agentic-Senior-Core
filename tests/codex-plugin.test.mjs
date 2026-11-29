import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';

const currentFilePath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(currentFilePath), '..');

describe('Codex Plugin & Marketplace Support', () => {
  it('.codex-plugin/plugin.json exists and is valid Codex manifest', async () => {
    const codexManifestPath = path.join(
      repositoryRoot,
      '.agents',
      'plugins',
      'agentic-senior-core',
      '.codex-plugin',
      'plugin.json'
    );

    const content = await fs.readFile(codexManifestPath, 'utf8');
    const parsed = JSON.parse(content);

    assert.equal(parsed.name, 'agentic-senior-core');
    assert.equal(parsed.skills, './skills/');
    assert.equal(parsed.hooks, './hooks/codex-hooks.json');
    assert.ok(parsed.interface && parsed.interface.displayName);
  });

  it('hooks/codex-hooks.json uses $PLUGIN_ROOT, SessionStart fork+additionalContextLimit, canonical matchers, and omits PreCompact', async () => {
    const codexHooksPath = path.join(
      repositoryRoot,
      '.agents',
      'plugins',
      'agentic-senior-core',
      'hooks',
      'codex-hooks.json'
    );
    const parsed = JSON.parse(await fs.readFile(codexHooksPath, 'utf8'));
    assert.ok(parsed.hooks && typeof parsed.hooks === 'object');
    assert.equal(parsed.hooks.PreCompact, undefined, 'Codex PreCompact does not support context injection; SessionStart compact is used instead');
    assert.ok(parsed.hooks.SessionStart[0].matcher.includes('fork'));
    assert.equal(parsed.hooks.SessionStart[0].hooks[0].additionalContextLimit, 4000);
    assert.equal(parsed.hooks.PreToolUse[0].matcher, 'apply_patch|Edit|Write');
    assert.equal(parsed.hooks.PreToolUse[1].matcher, 'Bash');
    assert.equal(parsed.hooks.PostToolUse[0].matcher, 'apply_patch|Edit|Write');

    for (const [eventName, groups] of Object.entries(parsed.hooks)) {
      assert.ok(Array.isArray(groups), `${eventName} must be an array`);
      for (const group of groups) {
        assert.ok(Array.isArray(group.hooks) && group.hooks.length > 0, `${eventName} entries must wrap handlers in hooks[]`);
        for (const handler of group.hooks) {
          assert.ok(handler.command.includes('$PLUGIN_ROOT/hooks/hosts/codex/'), `${eventName} command must use $PLUGIN_ROOT`);
          assert.ok(handler.commandWindows.includes('%PLUGIN_ROOT%/hooks/hosts/codex/'), `${eventName} commandWindows must use %PLUGIN_ROOT%`);
        }
      }
    }
  });

  it('.agents/plugins/marketplace.json exists and is valid catalog', async () => {
    const marketplacePath = path.join(repositoryRoot, '.agents', 'plugins', 'marketplace.json');
    const content = await fs.readFile(marketplacePath, 'utf8');
    const parsed = JSON.parse(content);

    assert.equal(parsed.name, 'agentic-senior-core-marketplace');
    assert.ok(Array.isArray(parsed.plugins));
    assert.equal(parsed.plugins[0].name, 'agentic-senior-core');
  });

  it('hooks/hosts/codex/pre-tool.js parses apply_patch tool_input.command and emits clean exit 0 JSON without allow_tool or ask', async () => {
    const pluginDir = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core');
    const codexPreTool = path.join(pluginDir, 'hooks', 'hosts', 'codex', 'pre-tool.js');
    const tmpCfgHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-codex-pre-cfg-'));
    const codexEnv = { ...process.env, PLUGIN_ROOT: pluginDir, PLUGIN_DATA: path.join(repositoryRoot, '.codex-test'), ASC_CONFIG_HOME: tmpCfgHome };

    try {
      // Official Codex apply_patch passes patch text in tool_input.command
      const res = spawnSync(process.execPath, [codexPreTool], {
        env: codexEnv,
        input: JSON.stringify({
          tool_name: 'apply_patch',
          tool_input: {
            command: '*** Begin Patch\n*** Update File: package.json\n@@\n+  "dependencies": { "left-pad": "^1.3.0" }\n*** End Patch',
          },
          cwd: repositoryRoot,
        }),
        encoding: 'utf8',
      });
      assert.equal(res.status, 0);
      const out = JSON.parse(res.stdout.trim());
      assert.equal(out.allow_tool, undefined);
      assert.equal(out.deny_reason, undefined);
      assert.equal(out.hookSpecificOutput.hookEventName, 'PreToolUse');
      assert.equal(out.hookSpecificOutput.permissionDecision, 'deny');
      assert.match(out.hookSpecificOutput.permissionDecisionReason, /left-pad/);

      // Review-tier advisory emits additionalContext without permissionDecision:'allow'
      const advRes = spawnSync(process.execPath, [codexPreTool], {
        env: codexEnv,
        input: JSON.stringify({
          tool_name: 'Bash',
          tool_input: { command: 'npm install lodash' },
          cwd: repositoryRoot,
        }),
        encoding: 'utf8',
      });
      assert.equal(advRes.status, 0);
      const advOut = JSON.parse(advRes.stdout.trim());
      assert.equal(advOut.allow_tool, undefined);
      assert.equal(advOut.hookSpecificOutput.permissionDecision, undefined);
      assert.match(advOut.hookSpecificOutput.additionalContext, /\[ASC Review\]/);
    } finally {
      await fs.rm(tmpCfgHome, { recursive: true, force: true });
    }
  });

  it('hooks/hosts/codex/dedup-gate.js emits top-level decision:block on exit 0 when mode=block', async () => {
    const pluginDir = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core');
    const dedupScript = path.join(pluginDir, 'hooks', 'hosts', 'codex', 'dedup-gate.js');
    const tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-codex-dedup-'));
    const tmpCfgHome = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-codex-cfg-'));

    try {
      await fs.mkdir(path.join(tmpDir, '.asc'), { recursive: true });
      await fs.writeFile(
        path.join(tmpDir, '.asc', 'dedup-config.json'),
        JSON.stringify({ mode: 'block', minTokens: 20, NEW_FILE_LINE_THRESHOLD: 10 }),
        'utf8'
      );

      const sample = [
        'export function calculateQuarterlyInvoiceSettlement(rows, taxRate) {',
        '  let subtotal = 0;',
        '  let discount = 0;',
        '  for (let i = 0; i < rows.length; i++) {',
        '    const row = rows[i];',
        '    if (!row || row.disabled) continue;',
        '    subtotal += row.amount * row.quantity;',
        '    if (row.vip) discount += row.amount * 0.1;',
        '    if (row.adjustment) subtotal += row.adjustment;',
        '  }',
        '  const taxable = Math.max(0, subtotal - discount);',
        '  const tax = Math.round(taxable * taxRate * 100) / 100;',
        '  return { subtotal, discount, tax, total: taxable + tax };',
        '}',
      ].join('\n');

      await fs.writeFile(path.join(tmpDir, 'original.js'), sample, 'utf8');
      const dupPath = path.join(tmpDir, 'duplicate.js');
      const dupSample = sample.replace('calculateQuarterlyInvoiceSettlement', 'calculateMonthlyInvoiceSettlement');
      await fs.writeFile(dupPath, dupSample, 'utf8');

      const res = spawnSync(process.execPath, [dedupScript], {
        env: { ...process.env, PLUGIN_ROOT: pluginDir, ASC_CONFIG_HOME: tmpCfgHome },
        input: JSON.stringify({
          hook_event_name: 'PostToolUse',
          tool_name: 'Write',
          tool_input: { file_path: dupPath, content: dupSample },
          cwd: tmpDir,
        }),
        encoding: 'utf8',
      });
      assert.equal(res.status, 0);
      const out = JSON.parse(res.stdout.trim());
      assert.equal(out.decision, 'block');
      assert.match(out.reason, /\[ASC Dedup\]/);
      assert.equal(out.allow_tool, undefined);
    } finally {
      await fs.rm(tmpDir, { recursive: true, force: true });
      await fs.rm(tmpCfgHome, { recursive: true, force: true });
    }
  });
});
