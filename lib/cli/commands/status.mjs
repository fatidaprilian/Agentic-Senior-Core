import fs from 'node:fs/promises';
import path from 'node:path';
import os from 'node:os';
import { execSync } from 'node:child_process';

const HOME = os.homedir();
const IS_WIN = process.platform === 'win32';
const IS_MAC = process.platform === 'darwin';

function commandExists(name) {
  try {
    execSync(IS_WIN ? `where ${name}` : `which ${name}`, { stdio: 'ignore' });
    return true;
  } catch {
    return false;
  }
}

const IDE_CHECKS = [
  {
    name: 'Claude Code',
    tier: 1,
    type: 'plugin',
    checkPaths: [path.join(HOME, '.claude')],
    checkCommands: ['claude'],
    installHint: 'claude plugin marketplace add fatidaprilian/Agentic-Senior-Core && claude plugin install agentic-senior-core@agentic-senior-core (or asc global --claude)',
  },
  {
    name: 'Codex CLI',
    tier: 1,
    type: 'plugin',
    checkPaths: [path.join(HOME, '.codex')],
    installHint: 'codex plugin marketplace add fatidaprilian/Agentic-Senior-Core (or asc global --codex)',
  },
  {
    name: 'Gemini CLI',
    tier: 3,
    type: 'plugin',
    checkPaths: [path.join(HOME, '.gemini')],
    installHint: 'Auto-detected via gemini-extension.json',
  },
  {
    name: 'Antigravity',
    tier: 1,
    type: 'plugin',
    checkPaths: [path.join(HOME, '.gemini')],
    checkCommands: ['agy'],
    installHint: 'agy plugin install https://github.com/fatidaprilian/Agentic-Senior-Core.git',
  },
  {
    name: 'OpenCode',
    tier: 2,
    type: 'plugin',
    checkPaths: [
      path.join(HOME, '.config', 'opencode'),
      path.join(HOME, '.opencode'),
    ],
    checkCommands: ['opencode'],
    installHint: 'asc global --opencode (or asc adapter --opencode)',
  },
  {
    name: 'Cursor',
    tier: 1,
    type: 'adapter',
    checkPaths: [
      path.join(HOME, '.cursor'),
      ...(IS_WIN ? [path.join(HOME, 'AppData', 'Roaming', 'Cursor')] : []),
      ...(!IS_WIN ? [path.join(HOME, '.config', 'Cursor')] : []),
    ],
    installHint: 'asc adapter --cursor',
  },
  {
    name: 'Devin Desktop',
    tier: 4,
    type: 'adapter',
    checkPaths: [
      path.join(HOME, '.devin'),
      path.join(HOME, '.codeium'),
      ...(IS_WIN ? [path.join(HOME, 'AppData', 'Roaming', 'Windsurf')] : []),
    ],
    installHint: 'asc adapter --devin',
  },
  {
    name: 'Cline',
    tier: 4,
    type: 'adapter',
    checkPaths: [
      path.join(HOME, '.cline'),
      ...(IS_WIN ? [path.join(HOME, 'Documents', 'Cline')] : []),
    ],
    installHint: 'asc adapter --cline',
  },
  {
    name: 'GitHub Copilot',
    tier: 4,
    type: 'adapter',
    checkPaths: [
      path.join(HOME, '.config', 'github-copilot'),
      ...(IS_WIN ? [path.join(HOME, 'AppData', 'Local', 'GitHub Copilot')] : []),
    ],
    installHint: 'asc adapter --copilot',
  },
  {
    name: 'Kiro',
    tier: 4,
    type: 'adapter',
    checkPaths: [path.join(HOME, '.kiro')],
    installHint: 'asc adapter --kiro',
  },
  {
    name: 'Continue',
    tier: 4,
    type: 'adapter',
    checkPaths: [path.join(HOME, '.continue')],
    installHint: 'asc adapter --continue',
  },
  {
    name: 'Zed',
    tier: 4,
    type: 'adapter',
    checkPaths: [
      path.join(HOME, '.config', 'zed'),
      ...(IS_MAC ? [path.join(HOME, 'Library', 'Application Support', 'Zed')] : []),
    ],
    installHint: 'asc adapter --zed',
  },
  {
    name: 'Aider',
    tier: 4,
    type: 'adapter',
    checkPaths: [],
    checkCommands: ['aider'],
    installHint: 'asc adapter --aider',
  },
  {
    name: 'Kilo Code',
    tier: 2,
    type: 'adapter',
    checkPaths: [
      path.join(HOME, '.config', 'kilo'),
      path.join(HOME, '.kilo'),
      path.join(HOME, '.kilocode'),
      ...(process.env.APPDATA ? [path.join(process.env.APPDATA, 'kilo')] : []),
    ],
    installHint: 'asc global --kilocode',
  },
  {
    name: 'Roo Code',
    tier: 3,
    type: 'adapter',
    checkPaths: [path.join(HOME, '.roo')],
    installHint: 'asc adapter --roo',
  },
  {
    name: 'OpenHands',
    tier: 4,
    type: 'adapter',
    checkPaths: [path.join(HOME, '.openhands')],
    installHint: 'asc adapter --openhands',
  },
];

async function pathExists(filePath) {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

export async function runStatusCommand() {
  console.log('Agentic Senior Core -- Host Status\n');

  for (const ide of IDE_CHECKS) {
    let detected = false;

    for (const checkPath of ide.checkPaths) {
      if (await pathExists(checkPath)) {
        detected = true;
        break;
      }
    }

    if (!detected && ide.checkCommands) {
      for (const cmd of ide.checkCommands) {
        if (commandExists(cmd)) {
          detected = true;
          break;
        }
      }
    }

    const icon = detected ? '[x]' : '[ ]';
    const support = `[Tier ${ide.tier} ${ide.type}]`;
    console.log(`  ${icon} ${ide.name.padEnd(18)} ${support.padEnd(16)} ${detected ? 'detected' : 'not found'}`);

    if (detected) {
      console.log(`      Install: ${ide.installHint}`);
      if (ide.tier >= 3) {
        console.log('      Fallback: asc install-git-hook (no runtime PreToolUse/Stop hooks)');
      }
    }
  }

  console.log('\nCapability tiers: Tier 1=Full Hooks | Tier 2=JS Plugin | Tier 3=Skills Only | Tier 4=Instruction Only.');
  console.log('Hosts without runtime hooks (Tier 3/4) should install git hooks via "asc install-git-hook".');
  console.log('\nTip: run "asc adapter --all" to generate adapters for all supported hosts.');
}
