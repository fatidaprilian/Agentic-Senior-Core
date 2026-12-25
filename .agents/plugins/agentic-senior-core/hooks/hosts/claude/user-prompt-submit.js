#!/usr/bin/env node
// Claude Code UserPromptSubmit hook adapter.
// Stages chat corrections (excluding <pasted_content> blocks) and injects unseen BM25 scoped preferences.

const fs = require('fs');
const { readStdinJson } = require('../../core/io.cjs');
const { resolveWorkspaceRoot } = require('../../path-util.cjs');
const {
  captureChatCorrectionCandidate,
  retrieveScopedPreferences,
  touchMatchedRules,
} = require('../../core/evidence-store.cjs');

const PASTED_CONTENT_RE = /<pasted_content\b[^>]*>[\s\S]*?<\/pasted_content[^>]*>/gi;

function stripPastedContent(promptText) {
  return String(promptText || '').replace(PASTED_CONTENT_RE, ' ').trim();
}

function readTranscriptSafe(transcriptPath) {
  if (!transcriptPath || typeof transcriptPath !== 'string' || !fs.existsSync(transcriptPath)) {
    return '';
  }
  try {
    return fs.readFileSync(transcriptPath, 'utf8');
  } catch (err) {
    if (process.env.ASC_DEBUG === '1') {
      process.stderr.write('[asc-user-prompt] transcript read failed: ' + err.message + '\n');
    }
    return '';
  }
}

function run(data) {
  try {
    if (!data || typeof data !== 'object') {
      process.exit(0);
      return;
    }
    const workspaceRoot = resolveWorkspaceRoot(data);
    const cleanPrompt = stripPastedContent(data.prompt);
    if (!workspaceRoot || !cleanPrompt) {
      process.exit(0);
      return;
    }

    captureChatCorrectionCandidate(workspaceRoot, cleanPrompt, { host: 'claude' });

    const scoped = retrieveScopedPreferences(workspaceRoot, {
      queryText: cleanPrompt,
      maxChars: 900,
      maxRules: 3,
      recordMatches: false,
    });
    if (scoped.matchedCount > 0) {
      const rawTranscript = readTranscriptSafe(data.transcript_path);
      const unseen = scoped.rules.filter((r) => {
        const text = String(r.reason || r.pattern || '');
        return text && !rawTranscript.includes(text);
      });
      if (unseen.length > 0) {
        touchMatchedRules(
          workspaceRoot,
          unseen.map((r) => String(r.pattern || r.reason || '').trim().toLowerCase()),
        );
        process.stdout.write(JSON.stringify({
          hookSpecificOutput: {
            hookEventName: 'UserPromptSubmit',
            additionalContext: '[ASC Scoped Preferences]\n' + unseen.map((r) => `- ${r.reason || r.pattern}`).join('\n'),
          },
        }) + '\n');
      }
    }
  } catch (err) {
    if (process.env.ASC_DEBUG === '1') {
      process.stderr.write('[asc-user-prompt] error: ' + err.message + '\n');
    }
  }
  process.exit(0);
}

if (require.main === module) {
  readStdinJson(2000, run, function () { process.exit(0); });
}

module.exports = { run, stripPastedContent };
