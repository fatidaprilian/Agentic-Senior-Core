import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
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

  it('hooks/codex-hooks.json wraps every event including PreCompact and avoids pipe in if', async () => {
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
    for (const [eventName, groups] of Object.entries(parsed.hooks)) {
      assert.ok(Array.isArray(groups), `${eventName} must be an array`);
      for (const group of groups) {
        assert.ok(Array.isArray(group.hooks) && group.hooks.length > 0, `${eventName} entries must wrap handlers in hooks[]`);
        for (const handler of group.hooks) {
          assert.ok(handler.command, `${eventName} handler must define command`);
          if (typeof handler.if === 'string') {
            assert.equal(handler.if.includes('|'), false, `${eventName} handler if must not use pipe alternation`);
          }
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
});
