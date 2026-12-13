import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import { createRequire } from 'node:module';
import path from 'node:path';
import os from 'node:os';

const requireCJS = createRequire(import.meta.url);
const {
  getProjectConfigDir,
  shouldPersistProjectStore,
} = requireCJS('../../../.agents/plugins/agentic-senior-core/hooks/path-util.cjs');

export const MAX_TEE_FILES = 20;
const TEE_ID_RE = /-([a-f0-9]{12})\.log$/i;

function sanitizeFileNamePart(rawValue) {
  return String(rawValue || 'command')
    .toLowerCase()
    .replace(/[^a-z0-9._-]+/g, '-')
    .replace(/^-+|-+$/g, '')
    .slice(0, 60) || 'command';
}

export function getDefaultTeeDirectory() {
  if (typeof process.env.ASC_CONFIG_HOME === 'string' && process.env.ASC_CONFIG_HOME.trim()) {
    return path.join(path.resolve(process.env.ASC_CONFIG_HOME.trim()), 'state', 'token-saver', 'tee');
  }
  return path.join(os.homedir(), '.asc', 'state', 'token-saver', 'tee');
}

/**
 * Resolves a project-isolated tee directory when persistence is allowed,
 * falling back to getDefaultTeeDirectory() for ephemeral temp workspaces.
 */
export function resolveProjectTeeDirectory(cwd = process.cwd()) {
  if (cwd && shouldPersistProjectStore(cwd)) {
    return path.join(getProjectConfigDir(cwd), 'tee');
  }
  return getDefaultTeeDirectory();
}

export function extractTeeIdFromPath(teeFilePath) {
  if (!teeFilePath || typeof teeFilePath !== 'string') return null;
  const match = path.basename(teeFilePath).match(TEE_ID_RE);
  return match ? match[1].toLowerCase() : null;
}

export async function listRecentTeeIds(teeDirectoryPath, limit = 5) {
  let entries;
  try {
    entries = await fs.readdir(teeDirectoryPath);
  } catch (err) {
    if (err && err.code !== 'ENOENT' && process.env.ASC_DEBUG === '1') {
      process.stderr.write(`[ascx-tee] readdir failed: ${err.message}\n`);
    }
    return [];
  }

  const items = [];
  for (const name of entries) {
    const id = extractTeeIdFromPath(name);
    if (!id) continue;
    try {
      const st = await fs.stat(path.join(teeDirectoryPath, name));
      items.push({ id, fileName: name, mtimeMs: st.mtimeMs });
    } catch (err) {
      if (process.env.ASC_DEBUG === '1') {
        process.stderr.write(`[ascx-tee] stat failed for ${name}: ${err.message}\n`);
      }
    }
  }
  items.sort((a, b) => (b.mtimeMs - a.mtimeMs) || a.fileName.localeCompare(b.fileName));
  return items.slice(0, Math.max(1, limit));
}

async function sweepOldTeeFiles(directoryPath, maxFiles = MAX_TEE_FILES) {
  let entries;

  try {
    entries = await fs.readdir(directoryPath);
  } catch {
    return;
  }

  const logNames = entries.filter((name) => name.endsWith('.log'));
  if (logNames.length <= maxFiles) {
    return;
  }

  const withMtime = await Promise.all(
    logNames.map(async (name) => {
      try {
        const stat = await fs.stat(path.join(directoryPath, name));
        return { name, mtimeMs: stat.mtimeMs };
      } catch {
        return { name, mtimeMs: 0 };
      }
    }),
  );
  withMtime.sort((a, b) => (a.mtimeMs - b.mtimeMs) || a.name.localeCompare(b.name));

  const excess = withMtime.length - maxFiles;
  for (let i = 0; i < excess; i++) {
    try {
      await fs.unlink(path.join(directoryPath, withMtime[i].name));
    } catch {
      // Best-effort cleanup; do not fail the write path.
    }
  }
}

export async function writeRawTeeFile({
  commandText,
  cwd = process.cwd(),
  exitCode,
  rawOutput,
  teeDirectoryPath = resolveProjectTeeDirectory(cwd),
}) {
  const commandName = sanitizeFileNamePart(commandText);
  const contentHash = createHash('sha256')
    .update(`${commandText}\n${exitCode}\n${rawOutput}`)
    .digest('hex')
    .slice(0, 12);
  const teeFilePath = path.resolve(teeDirectoryPath, `${commandName}-${contentHash}.log`);
  const fileContent = [
    `[ascx raw output]`,
    `command: ${commandText}`,
    `exit: ${exitCode}`,
    '',
    rawOutput,
  ].join('\n');

  await fs.mkdir(path.dirname(teeFilePath), { recursive: true });
  await fs.writeFile(teeFilePath, fileContent, 'utf8');
  await sweepOldTeeFiles(teeDirectoryPath);

  return teeFilePath;
}
