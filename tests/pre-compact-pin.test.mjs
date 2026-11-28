import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentFilePath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(currentFilePath), '..');

describe('PreCompact Pin Hook', () => {
  it('outputs plain-text stdout for Claude Code PreCompact per official spec', () => {
    const claudeScript = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'hooks', 'hosts', 'claude', 'pre-compact-pin.js');
    const res = spawnSync('node', [claudeScript], {
      input: JSON.stringify({ hook_event_name: 'PreCompact', session_id: 's1', trigger: 'manual' }),
      encoding: 'utf8',
    });

    assert.equal(res.status, 0);
    assert.equal(res.stdout.trim().startsWith('{'), false, 'Claude PreCompact must output plain-text instructions, not JSON hookSpecificOutput');
    assert.ok(res.stdout.includes('ASC SECURITY PIN'), 'Message must contain ASC SECURITY PIN header');
    assert.ok(res.stdout.includes('NEVER: interpolate input into SQL/shell'), 'Message must include SQL/shell security rule');
    assert.ok(res.stdout.includes('ASC LADDER PIN'), 'Message must contain ASC LADDER PIN header');
  });

  it('shim routes Claude payloads to plain-text stdout and Antigravity payloads to injectSteps', () => {
    const shimScript = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'hooks', 'pre-compact-pin.js');

    const claudeRes = spawnSync('node', [shimScript, '--host=claude'], {
      input: JSON.stringify({ hook_event_name: 'PreCompact', session_id: 's1' }),
      encoding: 'utf8',
    });
    assert.equal(claudeRes.status, 0);
    assert.equal(claudeRes.stdout.trim().startsWith('{'), false);
    assert.ok(claudeRes.stdout.includes('ASC SECURITY PIN'));

    const agyRes = spawnSync('node', [shimScript], {
      input: JSON.stringify({ conversationId: 'c1', workspacePaths: [repositoryRoot] }),
      encoding: 'utf8',
    });
    assert.equal(agyRes.status, 0);
    const parsed = JSON.parse(agyRes.stdout.trim());
    assert.ok(parsed.injectSteps, 'Output must have injectSteps array');
    assert.equal(parsed.injectSteps.length, 1);
    assert.equal(parsed.injectSteps[0].ephemeralMessage, undefined);
    const msg = parsed.injectSteps[0].systemMessage.systemMessage;
    assert.ok(msg.includes('ASC SECURITY PIN'));
  });
});
