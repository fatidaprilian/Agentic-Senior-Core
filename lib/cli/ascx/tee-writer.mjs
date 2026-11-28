import { createHash } from 'node:crypto';
import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';

export const MAX_TEE_FILES = 20;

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
  teeDirectoryPath = getDefaultTeeDirectory(cwd),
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
