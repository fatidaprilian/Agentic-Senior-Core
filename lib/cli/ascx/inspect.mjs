import fs from 'node:fs/promises';
import path from 'node:path';

import { listRecentTeeIds, resolveProjectTeeDirectory } from './tee-writer.mjs';

const VALID_TEE_ID_RE = /^[a-f0-9]{12}$/i;
const MAX_INSPECT_LINES = 80;
const MAX_INSPECT_CHARS = 4000;

function stripTeeHeader(rawText) {
  const lines = String(rawText || '').split(/\r?\n/u);
  if (lines[0] === '[ascx raw output]') {
    const sepIdx = lines.indexOf('', 1);
    if (sepIdx !== -1) {
      return {
        command: (lines[1] || '').replace(/^command:\s*/, ''),
        exit: (lines[2] || '').replace(/^exit:\s*/, ''),
        bodyLines: lines.slice(sepIdx + 1),
      };
    }
  }
  return { command: '', exit: '', bodyLines: lines };
}

function parseRangeFlag(rawRange) {
  const m = String(rawRange || '').trim().match(/^(\d+)(?:-(\d+))?$/);
  if (!m) return null;
  const start = Math.max(1, Number.parseInt(m[1], 10));
  const end = m[2] ? Math.max(start, Number.parseInt(m[2], 10)) : start + MAX_INSPECT_LINES - 1;
  return { start, end };
}

function parseInspectArgs(rawArgs) {
  const args = Array.isArray(rawArgs) ? rawArgs.map(String) : [];
  let teeId = '';
  let grep = '';
  let linesRange = null;
  let tail = 0;
  let list = false;

  for (let i = 0; i < args.length; i++) {
    const tok = args[i];
    if (tok === '--list') {
      list = true;
    } else if (tok === '--grep' && i + 1 < args.length) {
      grep = args[++i];
    } else if (tok.startsWith('--grep=')) {
      grep = tok.slice('--grep='.length);
    } else if (tok === '--lines' && i + 1 < args.length) {
      linesRange = parseRangeFlag(args[++i]);
    } else if (tok.startsWith('--lines=')) {
      linesRange = parseRangeFlag(tok.slice('--lines='.length));
    } else if (tok === '--tail' && i + 1 < args.length) {
      tail = Math.max(1, Number.parseInt(args[++i], 10) || 0);
    } else if (tok.startsWith('--tail=')) {
      tail = Math.max(1, Number.parseInt(tok.slice('--tail='.length), 10) || 0);
    } else if (!tok.startsWith('-') && !teeId) {
      teeId = tok;
    }
  }

  return { teeId, grep, linesRange, tail, list };
}

function formatBoundedLines(entries, headerLabel) {
  const kept = [];
  let charBudget = headerLabel.length + 1;
  let truncatedCount = 0;

  for (let i = 0; i < entries.length; i++) {
    if (kept.length >= MAX_INSPECT_LINES) {
      truncatedCount = entries.length - i;
      break;
    }
    const line = `${entries[i].num}: ${entries[i].text}`;
    if (charBudget + line.length + 1 > MAX_INSPECT_CHARS && kept.length > 0) {
      truncatedCount = entries.length - i;
      break;
    }
    kept.push(line);
    charBudget += line.length + 1;
  }

  const out = [headerLabel, ...kept];
  if (truncatedCount > 0) {
    out.push(`[ascx inspect: truncated ${truncatedCount} more lines; narrow with --lines or --grep]`);
  }
  return out.join('\n') + '\n';
}

/**
 * Reads bounded slices or grep matches from a project-isolated raw tee log.
 */
export async function runAscxInspect(rawArgs = [], options = {}) {
  const cwd = options.cwd || process.cwd();
  const teeDir = options.teeDirectoryPath || resolveProjectTeeDirectory(cwd);
  const parsed = parseInspectArgs(rawArgs);

  if (parsed.list || !parsed.teeId) {
    const recent = await listRecentTeeIds(teeDir, 10);
    if (recent.length === 0) {
      return { stdout: 'No raw tee logs recorded for this project.\n', stderr: '', exitCode: 0 };
    }
    const lines = recent.map((item) => `${item.id}  ${item.fileName}`);
    return { stdout: `${lines.join('\n')}\n`, stderr: '', exitCode: 0 };
  }

  if (!VALID_TEE_ID_RE.test(parsed.teeId)) {
    return {
      stdout: '',
      stderr: `ascx inspect: invalid tee ID "${parsed.teeId}" (expected 12 hex characters)\n`,
      exitCode: 1,
    };
  }

  const targetId = parsed.teeId.toLowerCase();
  let entries;
  try {
    entries = await fs.readdir(teeDir);
  } catch {
    return { stdout: '', stderr: `ascx inspect: no tee log found for ID ${targetId}\n`, exitCode: 1 };
  }

  const matchName = entries.find((name) => name.toLowerCase().endsWith(`-${targetId}.log`));
  if (!matchName) {
    return { stdout: '', stderr: `ascx inspect: no tee log found for ID ${targetId}\n`, exitCode: 1 };
  }

  const rawText = await fs.readFile(path.join(teeDir, matchName), 'utf8');
  const { command, exit, bodyLines } = stripTeeHeader(rawText);
  let numbered = bodyLines.map((text, idx) => ({ num: idx + 1, text }));

  if (parsed.grep) {
    const needle = parsed.grep.toLowerCase();
    numbered = numbered.filter((row) => row.text.toLowerCase().includes(needle));
  }
  if (parsed.linesRange) {
    const { start, end } = parsed.linesRange;
    numbered = numbered.filter((row) => row.num >= start && row.num <= end);
  } else if (parsed.tail > 0) {
    numbered = numbered.slice(-parsed.tail);
  }

  const header = `[ascx inspect: ${targetId} | cmd: ${command || 'unknown'} | exit: ${exit || '?'} | matched: ${numbered.length}]`;
  if (numbered.length === 0) {
    return { stdout: `${header}\n(no matching lines)\n`, stderr: '', exitCode: 0 };
  }

  return { stdout: formatBoundedLines(numbered, header), stderr: '', exitCode: 0 };
}
