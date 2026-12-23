import fs from 'node:fs';
import { createRequire } from 'node:module';
import { getCliFlagValue } from './learn.mjs';

const requireCJS = createRequire(import.meta.url);
const {
  buildProjectInsights,
  buildAnonymizedInsights,
  buildScoutDeltaPayload,
  MIN_CONFIRMED_SAMPLE,
  DEFAULT_TUNING_WINDOW_DAYS,
} = requireCJS('../../../.agents/plugins/agentic-senior-core/hooks/core/evidence-store.cjs');

function readAscVersion() {
  try {
    const pkg = JSON.parse(fs.readFileSync(new URL('../../../package.json', import.meta.url), 'utf8'));
    return pkg && pkg.version ? String(pkg.version) : '0.0.0';
  } catch (_) {
    return '0.0.0';
  }
}

function printInsightsHelp() {
  console.log('Agentic Senior Core -- Evidence & Learning Insights\n');
  console.log('Usage:');
  console.log('  asc insights [--days <N>] [--json]');
  console.log('  asc insights --anonymize [--days <N>]          Export stripped allowlist-only JSON for sharing');
  console.log('  asc insights --scout-payload [--mark-distilled] Emit bounded delta payload for Host-LLM scout');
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

  if (args.includes('--anonymize')) {
    const anon = buildAnonymizedInsights(cwd, { windowDays, ascVersion: readAscVersion() });
    console.log(JSON.stringify(anon, null, 2));
    return anon;
  }

  if (args.includes('--scout-payload')) {
    const scout = buildScoutDeltaPayload(cwd, { markDistilled: args.includes('--mark-distilled') });
    console.log(JSON.stringify(scout, null, 2));
    return scout;
  }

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
    + `Frozen inject: ${insights.frozenTokens} tokens (${insights.activePreferenceCount} rules)`
  );

  console.log(`\n  Active Gates (minimum confirmed sample: n >= ${MIN_CONFIRMED_SAMPLE}):`);
  if (insights.metrics.length === 0) {
    console.log('    (no gate hits recorded yet in this window)');
  } else {
    for (const m of insights.metrics) {
      const nameCol = String(m.rule).padEnd(24);
      if (m.status === 'SHADOW') {
        const shCol = `shadow=${String(m.shadowHits).padStart(2)} hits`;
        const shFix = `${String(m.shadowFixed || 0).padStart(2)} fixed`;
        const shUnt = `${String(m.shadowUnaddressed || 0).padStart(2)} untouched`;
        console.log(`    ${nameCol} ${shCol} | ${shFix} | ${shUnt} -> SHADOW`);
        continue;
      }
      const ovPct = Math.round((m.overrideRate || 0) * 100);
      const fixPct = Math.round((m.fixRate || 0) * 100);
      const ignPct = Math.round((m.ignoreRate || 0) * 100);
      const nCol = `n=${String(m.confirmedSample).padStart(2)}`;
      const fixCol = `${String(m.confirmedFix).padStart(2)} confirmed_fix (${String(fixPct).padStart(3)}%)`;
      const ovCol = `${String(m.explicitOverride).padStart(2)} override (${String(ovPct).padStart(3)}%)`;
      const unCol = `${String(m.unaddressed).padStart(2)} unaddressed (${String(ignPct).padStart(3)}%)`;
      console.log(`    ${nameCol} ${nCol} | ${fixCol} | ${ovCol} | ${unCol} -> ${m.status}`);
    }
  }

  if (Array.isArray(insights.hostBreakdown) && insights.hostBreakdown.length > 0) {
    const hostList = insights.hostBreakdown
      .map((h) => `${h.host}:${h.hits}h/${h.explicitOverride}ov`)
      .join(', ');
    console.log(`\n  Hosts: ${hostList}`);
  }
  if (Array.isArray(insights.skillUsage) && insights.skillUsage.length > 0) {
    const skillList = insights.skillUsage
      .map((s) => `${s.skill}(${s.count})`)
      .join(', ');
    console.log(`  Skills: ${skillList}`);
  }

  const ver = insights.verificationSummary || { total: 0, passed: 0, failed: 0, passRate: 0, postHitTotal: 0, postHitPassed: 0 };
  if (ver.total > 0) {
    const verPct = Math.round(ver.passRate * 100);
    console.log(
      `  Verification: ${ver.passed}/${ver.total} passed (${verPct}%)`
      + (ver.postHitTotal > 0 ? ` | Post-hit: ${ver.postHitPassed}/${ver.postHitTotal}` : '')
    );
  }

  const delta = insights.periodDelta;
  if (delta) {
    const sign = (n) => (n > 0 ? `+${n}` : String(n));
    const rollupNote = insights.rollupSummary && insights.rollupSummary.totalRolledUp > 0
      ? ` | Rollup: ${insights.rollupSummary.totalRolledUp} events (${insights.rollupSummary.weeksCount}w)`
      : '';
    console.log(
      `  Trend (${delta.periodDays}d vs prev): hits ${sign(delta.hitsDelta)}, reverts ${sign(delta.revertsDelta)}${rollupNote}`
    );
  }

  const revertTargets = Array.from(new Set(insights.reverts.map((r) => r.target).filter(Boolean))).slice(0, 5);
  console.log(
    `\n  Git Undo / Reverts: ${insights.reverts.length} detected`
    + (revertTargets.length > 0 ? ` (${revertTargets.join(', ')})` : '')
  );
  console.log(
    `  Track 1 (Auto): ${insights.autoDemotedRules.length} auto-demoted, `
    + `${(insights.autoShadowedRules || []).length} auto-quieted, `
    + `${insights.candidateDisableRules.length} tighten/disable candidate(s), `
    + `${insights.autoAllowlistedTargets.length} auto-allowlisted`
  );
  const pendingCount = Array.isArray(insights.pendingCandidates) ? insights.pendingCandidates.length : 0;
  console.log(
    `  Track 2 (Queue): ${insights.globalPromotionCandidates.length} global promotion candidate(s), `
    + `${pendingCount} pending scout candidate(s)`
    + (insights.pendingNudge ? ` | Next nudge: ${insights.pendingNudge.replace(/\n/g, ' ; ')}` : '')
  );
  return insights;
}
