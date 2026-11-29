import { createRequire } from 'node:module';
import { getCliFlagValue } from './learn.mjs';

const requireCJS = createRequire(import.meta.url);
const {
  buildProjectInsights,
  MIN_CONFIRMED_SAMPLE,
  DEFAULT_TUNING_WINDOW_DAYS,
} = requireCJS('../../../.agents/plugins/agentic-senior-core/hooks/core/evidence-store.cjs');

function printInsightsHelp() {
  console.log('Agentic Senior Core -- Evidence & Learning Insights\n');
  console.log('Usage:');
  console.log('  asc insights [--days <N>] [--json]');
}

export async function runInsightsCommand(args = [], options = {}) {
  const cwd = options.cwd || process.cwd();
  if (args.includes('--help') || args.includes('-h')) {
    printInsightsHelp();
    return null;
  }

  const rawDays = getCliFlagValue(args, '--days');
  const parsedDays = rawDays ? Number.parseInt(rawDays, 10) : DEFAULT_TUNING_WINDOW_DAYS;
  const windowDays = Number.isFinite(parsedDays) && parsedDays > 0 ? parsedDays : DEFAULT_TUNING_WINDOW_DAYS;

  const insights = buildProjectInsights(cwd, { windowDays });
  if (args.includes('--json')) {
    console.log(JSON.stringify(insights, null, 2));
    return insights;
  }

  const idLabel = `${insights.repoIdentity.source}:${insights.repoIdentity.hash}`;
  console.log(`Agentic Senior Core -- Insights (project: ${insights.workspaceRoot})`);
  console.log(
    `  Learning mode: ${insights.learningMode.toUpperCase()} (${idLabel}) | `
    + `Evidence: ${insights.evidenceCount} events (${insights.windowDays}d) | `
    + `Frozen inject: ${insights.frozenTokens} tokens`
  );

  console.log(`\n  Active Gates (minimum confirmed sample: n >= ${MIN_CONFIRMED_SAMPLE}):`);
  if (insights.metrics.length === 0) {
    console.log('    (no gate hits recorded yet in this window)');
  } else {
    for (const m of insights.metrics) {
      const pct = Math.round(m.overrideRate * 100);
      const fpPct = Math.round((m.effectiveFalsePositiveRate || 0) * 100);
      const nameCol = String(m.rule).padEnd(24);
      const nCol = `n=${String(m.confirmedSample).padStart(2)}`;
      const fixCol = `${String(m.confirmedFix).padStart(2)} confirmed_fix`;
      const ovCol = `${String(m.explicitOverride).padStart(2)} explicit_override (${String(pct).padStart(2)}%)`;
      const unCol = `${String(m.unaddressed).padStart(2)} unaddressed (${String(fpPct).padStart(2)}% eff. FP)`;
      console.log(`    ${nameCol} ${nCol} | ${fixCol} | ${ovCol} | ${unCol} -> ${m.status}`);
    }
  }

  const revertTargets = Array.from(new Set(insights.reverts.map((r) => r.target).filter(Boolean))).slice(0, 5);
  console.log(
    `\n  Git Undo / Reverts: ${insights.reverts.length} detected`
    + (revertTargets.length > 0 ? ` (${revertTargets.join(', ')})` : '')
  );
  console.log(
    `  Jalur 1 (Auto): ${insights.autoDemotedRules.length} auto-demoted, `
    + `${insights.candidateDisableRules.length} tighten/disable candidate(s), `
    + `${insights.autoAllowlistedTargets.length} auto-allowlisted`
  );
  console.log(
    `  Jalur 2 (Queue): ${insights.globalPromotionCandidates.length} global promotion candidate(s)`
    + (insights.pendingNudge ? ` | Next nudge: ${insights.pendingNudge}` : '')
  );
  return insights;
}
