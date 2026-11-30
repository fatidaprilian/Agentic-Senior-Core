import fs from 'node:fs';
import { createRequire } from 'node:module';

const requireCJS = createRequire(import.meta.url);
const {
  resolveProjectProfile,
  saveProjectConfig,
  addAllowedDependency,
} = requireCJS('../../../.agents/plugins/agentic-senior-core/hooks/project-profile.cjs');
const { scanCodebaseProfile } = requireCJS('../../../.agents/plugins/agentic-senior-core/hooks/codebase-profiler.cjs');
const { recordEvidence } = requireCJS('../../../.agents/plugins/agentic-senior-core/hooks/core/evidence-store.cjs');
const knownDupesCatalog = requireCJS('../../../.agents/plugins/agentic-senior-core/hooks/lib/known-duplicates.json');
const BLOCKED_DEP_SET = new Set(Array.isArray(knownDupesCatalog?.block) ? knownDupesCatalog.block : []);

function printProfileHelp() {
  console.log('Agentic Senior Core -- Zero-Footprint Project Profile\n');
  console.log('Usage:');
  console.log('  asc profile [--show] [--json]               Inspect detected context & out-of-repo config');
  console.log('  asc profile --scan [--json]                 Scan codebase conventions & write out-of-repo profile');
  console.log('  asc profile --set <solo|team-guest>         Override detected project profile');
  console.log('  asc profile --ui-aesthetic <on|off>         Enable/disable subjective aesthetic slop notes');
  console.log('  asc profile --copy-audit <advisory|block|off> Set UI copy audit behavior on Stop');
  console.log('  asc profile --allow-dep <pkg>               Whitelist dependency in out-of-repo allowlist');
  console.log('  asc profile --reset                         Remove out-of-repo config.json override');
}

function getArgValue(args, flag) {
  const idx = args.indexOf(flag);
  if (idx === -1 || idx + 1 >= args.length) return null;
  return args[idx + 1];
}

export async function runProfileCommand(args = [], options = {}) {
  const cwd = options.cwd || process.cwd();
  if (args.includes('--help') || args.includes('-h')) {
    printProfileHelp();
    return null;
  }

  if (args.includes('--reset')) {
    const resolved = resolveProjectProfile(cwd);
    if (fs.existsSync(resolved.effectiveConfigPath)) {
      fs.unlinkSync(resolved.effectiveConfigPath);
    }
    const after = resolveProjectProfile(cwd);
    if (!args.includes('--json')) {
      console.log(`Reset out-of-repo profile config. Active profile: ${after.profile} (auto-detected).`);
    }
    return after;
  }

  const setProfile = getArgValue(args, '--set');
  if (setProfile) {
    if (setProfile !== 'solo' && setProfile !== 'team-guest') {
      console.error(`Invalid profile "${setProfile}". Expected "solo" or "team-guest".`);
      process.exitCode = 1;
      return null;
    }
    saveProjectConfig(cwd, { profile: setProfile });
  }

  const aestheticArg = getArgValue(args, '--ui-aesthetic');
  if (aestheticArg) {
    if (aestheticArg !== 'on' && aestheticArg !== 'off') {
      console.error(`Invalid --ui-aesthetic value "${aestheticArg}". Expected "on" or "off".`);
      process.exitCode = 1;
      return null;
    }
    const enabled = aestheticArg === 'on';
    saveProjectConfig(cwd, (prev) => ({
      ...prev,
      ui: { ...(prev.ui || {}), aestheticSlopChecks: enabled },
    }));
  }

  const copyAuditArg = getArgValue(args, '--copy-audit');
  if (copyAuditArg) {
    if (!['advisory', 'block', 'off'].includes(copyAuditArg)) {
      console.error(`Invalid --copy-audit value "${copyAuditArg}". Expected "advisory", "block", or "off".`);
      process.exitCode = 1;
      return null;
    }
    saveProjectConfig(cwd, (prev) => ({
      ...prev,
      ui: { ...(prev.ui || {}), copyAudit: copyAuditArg },
    }));
  }

  const allowDepArg = getArgValue(args, '--allow-dep');
  if (allowDepArg) {
    const savedAllow = addAllowedDependency(cwd, allowDepArg);
    const depRule = BLOCKED_DEP_SET.has(String(allowDepArg).trim()) ? 'dep-duplicate-block' : 'dep-duplicate-review';
    recordEvidence(cwd, {
      kind: 'hook_outcome',
      rule: depRule,
      outcome: 'explicit_override',
      target: String(allowDepArg).trim(),
      host: 'cli',
    });
    if (!args.includes('--json')) {
      console.log(`Added "${allowDepArg}" to ${savedAllow.path}`);
    }
  }

  if (args.includes('--scan')) {
    const scanned = scanCodebaseProfile(cwd, { force: true });
    if (args.includes('--json')) {
      console.log(JSON.stringify(scanned, null, 2));
    } else {
      console.log('Agentic Senior Core -- Codebase Profile');
      console.log(`  Source files : ${scanned.sourceFileCount}`);
      console.log(`  Languages    : ${scanned.languages.length > 0 ? scanned.languages.join(', ') : 'none'}`);
      console.log(`  Layers       : ${scanned.directories.length > 0 ? scanned.directories.join(', ') : 'none'}`);
      console.log(`  Import flow  : ${scanned.importEdges.length > 0 ? scanned.importEdges.map((e) => `${e.edge} (${e.count})`).join(', ') : 'none'}`);
      console.log(`  Naming style : ${scanned.namingStyle}`);
      console.log(`  Tests        : ${scanned.testConvention.placement}${scanned.testConvention.dominantSuffix ? ` (${scanned.testConvention.dominantSuffix})` : ''}`);
      console.log(`  Cache store  : ${scanned.cachePath || 'none'}`);
    }
    return scanned;
  }

  const profile = resolveProjectProfile(cwd);
  if (args.includes('--json')) {
    console.log(JSON.stringify(profile, null, 2));
  } else {
    console.log('Agentic Senior Core -- Project Profile');
    console.log(`  Effective profile : ${profile.profile} (detected: ${profile.detectedProfile})`);
    if (profile.profileMismatch) {
      console.log('  Notice            : manual override differs from detected profile; run "asc profile --reset" to follow auto-detection.');
    }
    console.log(`  Repo signals      : ${profile.signals.length > 0 ? profile.signals.join(', ') : 'none'}`);
    console.log(`  UI aesthetic slop : ${profile.ui.aestheticSlopChecks ? 'on' : 'off'}`);
    console.log(`  UI copy audit     : ${profile.ui.copyAudit}`);
    console.log(`  Out-of-repo store : ${profile.effectiveConfigPath}`);
  }
  return profile;
}
