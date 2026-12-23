import { createRequire } from 'node:module';
import { addRule, removeRule, isSecurityWeakeningRule } from '../../core/adaptive-preferences.mjs';
import { compileAndSaveValidator } from '../../core/rule-compiler.mjs';

const requireCJS = createRequire(import.meta.url);
const {
  getLearningMode,
  setLearningEnabled,
  clearEvidence,
  recordEvidence,
  recordExplicitOverride,
  recordUndoneRule,
  setShadowRule,
  analyzeRuleContextLeak,
  scanGlobalPromotionCandidates,
  promoteCandidateToGlobal,
  stageCandidateRule,
  listPendingCandidates,
  approveCandidateRule,
  rejectCandidateRule,
  dismissLearningNudge,
  getLearningStatePath,
} = requireCJS('../../../.agents/plugins/agentic-senior-core/hooks/core/evidence-store.cjs');

function printLearnHelp() {
  console.log('Agentic Senior Core -- Evidence & Preference Learning Control\n');
  console.log('Usage:');
  console.log('  asc learn [status] [--json]                         Show active learning mode and shadow rules');
  console.log('  asc learn off [--global]                            Disable learning for this repo or globally');
  console.log('  asc learn on [--global]                             Enable learning for this repo or globally');
  console.log('  asc learn clear [--all]                             Wipe project evidence & rollups (or all repos)');
  console.log('  asc learn record --summary "<rule>" [--provisional] Record a rule (provisional = 21d TTL, cap 15)');
  console.log('  asc learn undo [<id|pattern>] [--json]              Remove a learned/provisional rule');
  console.log('  asc learn stage --summary "<rule>" [--source scout] Stage a scout candidate for 1-click approval');
  console.log('  asc learn candidates [--all] [--json]               List staged candidate rules');
  console.log('  asc learn approve <id|index> [--json]               Approve staged candidate into active preferences');
  console.log('  asc learn reject <id|index> [--json]                Reject staged candidate rule');
  console.log('  asc learn override <ruleId> [--target <file>]       Record an explicit gate override');
  console.log('  asc learn shadow <ruleId> [--off]                   Toggle shadow mode for an experimental rule');
  console.log('  asc learn promote [--list | --approve <target>]     Review/approve context-free global rules');
  console.log('  asc learn dismiss [--all]                           Snooze/dismiss active learning nudge (14d)');
}

export function getCliFlagValue(args, flag) {
  const idx = args.indexOf(flag);
  if (idx !== -1 && idx + 1 < args.length) return args[idx + 1];
  const prefix = `${flag}=`;
  const found = args.find((a) => String(a).startsWith(prefix));
  return found ? String(found).slice(prefix.length) : null;
}

export async function runLearnCommand(args = [], options = {}) {
  const cwd = options.cwd || process.cwd();
  if (args.includes('--help') || args.includes('-h')) {
    printLearnHelp();
    return null;
  }

  const sub = args.find((a) => !String(a).startsWith('-')) || 'status';
  const asJson = args.includes('--json');

  if (sub === 'off' || sub === 'on') {
    const isGlobal = args.includes('--global');
    const result = setLearningEnabled(cwd, sub === 'on', { global: isGlobal });
    if (asJson) console.log(JSON.stringify(result, null, 2));
    else console.log(`ASC learning (${result.scope}) is now ${result.enabled ? 'ON' : 'OFF'} -> ${result.path}`);
    return result;
  }

  if (sub === 'clear') {
    const clearAll = args.includes('--all');
    const result = clearEvidence(cwd, { all: clearAll });
    if (asJson) console.log(JSON.stringify(result, null, 2));
    else if (clearAll) console.log(`Cleared evidence logs across ${result.clearedCount} project store(s).`);
    else console.log(result.removed ? `Cleared evidence log at ${result.path}` : 'No evidence log found for this project.');
    return result;
  }

  if (sub === 'shadow') {
    const ruleId = args.find((a) => a !== 'shadow' && !String(a).startsWith('-'));
    if (!ruleId) {
      console.error('Missing <ruleId>. Usage: asc learn shadow <ruleId> [--off]');
      process.exitCode = 1;
      return null;
    }
    const enable = !args.includes('--off');
    const state = setShadowRule(cwd, ruleId, enable);
    const out = { ruleId, shadowEnabled: enable, shadowRules: state.shadowRules };
    if (asJson) console.log(JSON.stringify(out, null, 2));
    else console.log(`Rule "${ruleId}" shadow mode ${enable ? 'ON' : 'OFF'} (active shadow rules: ${state.shadowRules.join(', ') || 'none'})`);
    return out;
  }

  if (sub === 'record') {
    const summary = getCliFlagValue(args, '--summary') || '';
    const pattern = getCliFlagValue(args, '--pattern') || summary.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '');
    const ruleType = getCliFlagValue(args, '--type') === 'syntactic' ? 'syntactic' : 'taste';
    const provisional = args.includes('--provisional');
    const source = getCliFlagValue(args, '--source') || (provisional ? 'host-llm' : 'learn');
    const rawStack = getCliFlagValue(args, '--stack') || '';
    const stackTags = rawStack
      ? Array.from(new Set(rawStack.split(/[,\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean)))
      : [];
    if (!summary) {
      console.error('Missing --summary "<rule description>".');
      process.exitCode = 1;
      return null;
    }

    if (provisional && (isSecurityWeakeningRule(summary) || isSecurityWeakeningRule(pattern))) {
      console.error('Rejected: provisional auto-learned rules cannot weaken security protections.');
      process.exitCode = 1;
      return null;
    }

    const summaryLeak = analyzeRuleContextLeak(summary);
    const patternLeak = analyzeRuleContextLeak(pattern);
    const contextFree = summaryLeak.contextFree && patternLeak.contextFree;
    const leakReasons = Array.from(new Set([...summaryLeak.reasons, ...patternLeak.reasons]));

    const evRes = recordEvidence(cwd, {
      kind: 'explicit_correction',
      scope: 'project',
      contextFree,
      ruleType,
      pattern,
      summary,
      stackTags,
      host: provisional ? source : 'cli',
    });
    const prefRes = addRule({
      cwd,
      scope: 'project',
      rule: {
        pattern,
        type: ruleType,
        reason: summary,
        source,
        provisional,
        contextFree,
        stackTags,
      },
    });
    const savedRule = prefRes.rule || { id: '', reason: summary, pattern };
    const compiledPath = args.includes('--compile') ? compileAndSaveValidator({ cwd }) : null;
    const out = {
      id: savedRule.id,
      recorded: evRes.recorded,
      provisional: Boolean(savedRule.provisional),
      expiresAt: savedRule.expiresAt || '',
      contextFree,
      leakReasons,
      rule: { id: savedRule.id, pattern: savedRule.pattern || pattern, summary: savedRule.reason || summary, type: ruleType, stackTags },
      added: prefRes.added,
      compiledPath,
    };
    if (asJson) {
      console.log(JSON.stringify(out, null, 2));
    } else if (savedRule.provisional) {
      console.log(`[ASC Learned] "${savedRule.reason}" (id: ${savedRule.id} | provisional 21d | undo: asc learn undo ${savedRule.id})`);
    } else {
      console.log(`Recorded rule "${summary}" (${ruleType}, contextFree=${contextFree}).`);
      if (!contextFree) {
        console.log(`  Locked to project scope only (${leakReasons.join(', ')}).`);
      }
      if (compiledPath) console.log(`  Compiled validator -> ${compiledPath}`);
    }
    return out;
  }

  if (sub === 'undo') {
    const idOrPattern = args.find((a) => a !== 'undo' && !String(a).startsWith('-')) || '';
    const res = removeRule({ cwd, scope: 'project', idOrPattern });
    if (!res.removed) {
      console.error('No matching rule to undo.');
      process.exitCode = 1;
      return res;
    }
    recordUndoneRule(cwd, res.rule.pattern);
    if (asJson) {
      console.log(JSON.stringify(res, null, 2));
    } else {
      console.log(`Undid rule [${res.rule.id}]: "${res.rule.reason || res.rule.pattern}" (remaining: ${res.remainingCount})`);
    }
    return res;
  }

  if (sub === 'stage') {
    const summary = getCliFlagValue(args, '--summary') || '';
    if (!summary) {
      console.error('Missing --summary "<candidate rule description>".');
      process.exitCode = 1;
      return null;
    }
    const pattern = getCliFlagValue(args, '--pattern') || '';
    const ruleType = getCliFlagValue(args, '--type') === 'syntactic' ? 'syntactic' : 'taste';
    const rawStack = getCliFlagValue(args, '--stack') || '';
    const stackTags = rawStack ? rawStack.split(/[,\s]+/).map((s) => s.trim().toLowerCase()).filter(Boolean) : [];
    const source = getCliFlagValue(args, '--source') || 'scout';
    const countRaw = getCliFlagValue(args, '--count');
    const evidenceCount = countRaw ? Number.parseInt(countRaw, 10) : 1;
    const staged = stageCandidateRule(cwd, {
      summary,
      pattern,
      ruleType,
      stackTags,
      source,
      evidenceCount: Number.isFinite(evidenceCount) && evidenceCount > 0 ? evidenceCount : 1,
    });
    if (asJson) console.log(JSON.stringify(staged, null, 2));
    else console.log(`Staged candidate [${staged.candidate.id}]: "${staged.candidate.summary}" (count=${staged.candidate.evidenceCount})`);
    return staged;
  }

  if (sub === 'candidates') {
    const includeAll = args.includes('--all');
    const candidates = listPendingCandidates(cwd, { includeAll });
    const out = { candidates };
    if (asJson) {
      console.log(JSON.stringify(out, null, 2));
    } else if (candidates.length === 0) {
      console.log('No pending scout candidate rules.');
    } else {
      console.log('Staged Scout Candidate Rules:');
      candidates.forEach((c, i) => {
        console.log(`  [${i + 1}] ${c.id} (${c.status}, count=${c.evidenceCount}, source=${c.source}) -- ${c.summary}`);
      });
      console.log('\nApprove via: asc learn approve 1');
    }
    return out;
  }

  if (sub === 'approve' || sub === 'reject') {
    const target = args.find((a) => a !== sub && !String(a).startsWith('-'));
    if (!target) {
      console.error(`Missing <id|index>. Usage: asc learn ${sub} <id|index>`);
      process.exitCode = 1;
      return null;
    }
    const res = sub === 'approve' ? approveCandidateRule(cwd, target) : rejectCandidateRule(cwd, target);
    if (!res) {
      console.error(`No pending candidate matching "${target}".`);
      process.exitCode = 1;
      return null;
    }
    if (asJson) console.log(JSON.stringify(res, null, 2));
    else if (sub === 'approve') console.log(`Approved "${res.candidate.summary}" -> ${res.preferencePath}`);
    else console.log(`Rejected candidate "${res.candidate.summary}" (${res.candidate.id}).`);
    return res;
  }

  if (sub === 'override') {
    const ruleId = args.find((a) => a !== 'override' && !String(a).startsWith('-'));
    if (!ruleId) {
      console.error('Missing <ruleId>. Usage: asc learn override <ruleId> [--target <file>]');
      process.exitCode = 1;
      return null;
    }
    const target = getCliFlagValue(args, '--target') || '';
    const ext = getCliFlagValue(args, '--ext') || '';
    const res = recordExplicitOverride(cwd, { rule: ruleId, target, ext, host: 'cli' });
    if (asJson) console.log(JSON.stringify(res, null, 2));
    else console.log(res.recorded ? `Recorded explicit override for "${ruleId}".` : `Skipped override (${res.reason}).`);
    return res;
  }

  if (sub === 'dismiss') {
    const dismissAll = args.includes('--all');
    const result = dismissLearningNudge(cwd, { all: dismissAll });
    if (asJson) console.log(JSON.stringify(result, null, 2));
    else if (result.dismissed) console.log(`Dismissed learning nudge (${result.key}) until ${result.until}`);
    else console.log('No active learning nudge to dismiss.');
    return result;
  }

  if (sub === 'promote') {
    const candidates = scanGlobalPromotionCandidates({ minProjects: 2 });
    const approveArg = getCliFlagValue(args, '--approve');
    if (approveArg !== null) {
      const idx = /^\d+$/.test(approveArg) ? Number.parseInt(approveArg, 10) - 1 : -1;
      const target = idx >= 0
        ? candidates[idx]
        : candidates.find((c) => c.pattern.toLowerCase() === approveArg.trim().toLowerCase());
      if (!target) {
        console.error(`No eligible context-free promotion candidate matching "${approveArg}".`);
        process.exitCode = 1;
        return null;
      }
      const promoted = promoteCandidateToGlobal(target);
      if (asJson) console.log(JSON.stringify(promoted, null, 2));
      else console.log(`Promoted "${promoted.rule.reason}" to global preferences -> ${promoted.path}`);
      return promoted;
    }

    const out = { candidates };
    if (asJson) {
      console.log(JSON.stringify(out, null, 2));
    } else if (candidates.length === 0) {
      console.log('No context-free rules eligible for global promotion yet (requires >= 2 distinct repos).');
    } else {
      console.log('Global Promotion Candidates (context-free, >= 2 repos):');
      candidates.forEach((c, i) => {
        console.log(`  [${i + 1}] ${c.pattern} (${c.projectCount} repos) -- ${c.summary}`);
      });
      console.log('\nApprove explicitly via: asc learn promote --approve 1');
    }
    return out;
  }

  const mode = getLearningMode(cwd);
  const out = { mode, statePath: getLearningStatePath(cwd) };
  if (asJson) console.log(JSON.stringify(out, null, 2));
  else console.log(`ASC learning mode: ${mode.toUpperCase()} (${out.statePath})`);
  return out;
}
