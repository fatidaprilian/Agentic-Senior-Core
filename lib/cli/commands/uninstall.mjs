import fs from 'node:fs/promises';
import path from 'node:path';

const ASC_SIGNATURE = '# Agentic Senior Core';

const ADAPTER_FILES = [
  { label: 'Cursor', path: '.cursor/rules/agentic-senior-core.mdc' },
  { label: 'Cursor Hooks', path: '.cursor/hooks.json' },
  { label: 'Codex CLI / Extension', path: '.codex/AGENTS.md' },
  { label: 'Windsurf (legacy)', path: '.windsurf/rules/agentic-senior-core.md' },
  { label: 'Devin Desktop', path: '.devin/rules/agentic-senior-core.md' },
  { label: 'Cline', path: '.clinerules/agentic-senior-core.md' },
  { label: 'GitHub Copilot', path: '.github/copilot-instructions.md' },
  { label: 'Kiro', path: '.kiro/steering/agentic-senior-core.md' },
  { label: 'Continue', path: '.continue/rules/agentic-senior-core.md' },
  { label: 'Zed', path: '.zed/rules/agentic-senior-core.md' },
  { label: 'Aider', path: 'CONVENTIONS.md' },
  { label: 'Kilo Code (modern rules)', path: '.kilo/rules/agentic-senior-core.md' },
  { label: 'Kilo Code (modern plugin)', path: '.kilo/plugin/agentic-senior-core.js' },
  { label: 'Kilo Code (legacy rules)', path: '.kilocode/rules/agentic-senior-core.md' },
  { label: 'OpenCode (plugin)', path: '.opencode/plugins/agentic-senior-core.js' },
  { label: 'OpenCode (rules)', path: 'AGENTS.md' },
  { label: 'Roo Code', path: '.roo/rules/agentic-senior-core.md' },
  { label: 'OpenHands', path: '.openhands/microagents/agentic-senior-core.md' },
  { label: 'ASC Compiled Validator', path: '.asc/hooks/pre-commit-validator.cjs' },
  { label: 'ASC Git Pre-Commit Runner', path: '.asc/hooks/pre-commit-runner.cjs' },
];

const ADAPTER_DIRECTORIES = [
  { label: 'Roo Code skills', path: '.roo/skills', markerFile: 'asc/SKILL.md' },
  { label: 'Kilo Code skills', path: '.kilo/skills', markerFile: 'asc/SKILL.md' },
  { label: 'OpenCode skills', path: '.opencode/skills', markerFile: 'asc/SKILL.md' },
];

const GIT_HOOK_PATHS = [
  { label: 'Husky Pre-Commit Hook', path: '.husky/pre-commit' },
  { label: 'Git Pre-Commit Hook', path: '.git/hooks/pre-commit' },
];

async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

async function isAscFile(filePath) {
  try {
    const content = await fs.readFile(filePath, 'utf8');
    return (
      content.includes(ASC_SIGNATURE) ||
      content.includes('pre-commit-runner.cjs') ||
      content.includes('pre-tool-dependency-gate.js') ||
      content.includes('session-start.js') ||
      content.includes('hooks/hosts/cursor/')
    );
  } catch {
    return false;
  }
}

export async function runUninstallCommand(commandArguments) {
  const targetDirectory = process.cwd();
  const dryRun = commandArguments.includes('--dry-run');

  console.log('Agentic Senior Core -- Uninstall adapters\n');
  console.log(`Target: ${targetDirectory}`);
  if (dryRun) console.log('Mode: dry-run (no files will be deleted)\n');
  else console.log('');

  let found = 0;
  let removed = 0;

  for (const adapter of ADAPTER_FILES) {
    const fullPath = path.join(targetDirectory, adapter.path);
    if (!(await pathExists(fullPath))) continue;
    if (!(await isAscFile(fullPath))) {
      console.log(`  skip: ${adapter.path} (not an ASC file)`);
      continue;
    }

    found++;

    if (dryRun) {
      console.log(`  would remove: ${adapter.path} (${adapter.label})`);
    } else {
      await fs.rm(fullPath, { force: true });
      console.log(`  removed: ${adapter.path} (${adapter.label})`);
      removed++;
    }
  }

  for (const dirItem of ADAPTER_DIRECTORIES) {
    const fullPath = path.join(targetDirectory, dirItem.path);
    if (!(await pathExists(fullPath))) continue;
    const markerFullPath = path.join(fullPath, dirItem.markerFile);
    if (!(await pathExists(markerFullPath)) || !(await isAscFile(markerFullPath))) {
      continue;
    }

    found++;

    if (dryRun) {
      console.log(`  would remove: ${dirItem.path} (${dirItem.label})`);
    } else {
      await fs.rm(fullPath, { recursive: true, force: true });
      console.log(`  removed: ${dirItem.path} (${dirItem.label})`);
      removed++;
    }
  }

  for (const hookItem of GIT_HOOK_PATHS) {
    const fullPath = path.join(targetDirectory, hookItem.path);
    if (!(await pathExists(fullPath))) continue;

    try {
      const content = await fs.readFile(fullPath, 'utf8');
      if (!content.includes('Agentic Senior Core') && !content.includes('pre-commit-runner.cjs')) {
        continue;
      }

      found++;

      // Check if file contains ONLY ASC lines or if it has extra user commands
      const lines = content.split('\n');
      const nonAscLines = lines.filter(l => {
        const trimmed = l.trim();
        return trimmed && !trimmed.startsWith('#!') && !trimmed.includes('Agentic Senior Core') && !trimmed.includes('pre-commit-runner.cjs') && !trimmed.includes('pre-commit-validator.cjs');
      });

      if (nonAscLines.length === 0) {
        // Safe to remove completely
        if (dryRun) {
          console.log(`  would remove: ${hookItem.path} (${hookItem.label})`);
        } else {
          await fs.rm(fullPath, { force: true });
          console.log(`  removed: ${hookItem.path} (${hookItem.label})`);
          removed++;
        }
      } else {
        // File has user modifications / additional commands — preserve user commands, remove ASC block
        if (dryRun) {
          console.log(`  would clean ASC block from: ${hookItem.path} (${hookItem.label})`);
        } else {
          const cleanedLines = lines.filter(l => !l.includes('Agentic Senior Core') && !l.includes('pre-commit-runner.cjs') && !l.includes('pre-commit-validator.cjs'));
          await fs.writeFile(fullPath, cleanedLines.join('\n').trimEnd() + '\n', 'utf8');
          console.log(`  cleaned ASC lines from: ${hookItem.path} (${hookItem.label})`);
          removed++;
        }
      }
    } catch (err) {
      console.log(`  warn: could not process ${hookItem.path}: ${err.message}`);
    }
  }

  if (found === 0) {
    console.log('No ASC adapter files found in this project.');
    return;
  }

  if (dryRun) {
    console.log(`\n${found} adapter file(s) found. Run without --dry-run to remove.`);
  } else {
    console.log(`\n${removed} adapter file(s) removed.`);
  }
}
