import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import path from 'node:path';
import os from 'node:os';
import fs from 'node:fs/promises';
import { fileURLToPath } from 'node:url';
import { spawnSync } from 'node:child_process';
import {
  sha256File,
  gradeS4,
  gradeR3,
  gradeS5,
  gradeS7,
  gradeS2,
  gradeR2,
  gradeS6,
  gradeR5,
  gradeR6,
  gradeGitlabUrlBlocker,
  gradeGitlabMrApprovalRace,
  gradeGitlabCiDbMigration,
  auditR4CodeDirectory,
  auditR7Transcript,
  auditR8Response,
} from '../benchmarks/harness/eval-15-units.mjs';

const HERE = path.dirname(fileURLToPath(import.meta.url));
const REPO_ROOT = path.resolve(HERE, '..');
const TASKS_DIR = path.join(REPO_ROOT, 'benchmarks', 'tasks');

describe('15-Unit Benchmark Objective Graders & Dry-Run', () => {
  it('validates eval-15-units --dry-run CLI contract', () => {
    const res = spawnSync(process.execPath, [
      path.join(REPO_ROOT, 'benchmarks', 'harness', 'eval-15-units.mjs'),
      '--dry-run',
    ], { cwd: REPO_ROOT, encoding: 'utf8' });
    assert.equal(res.status, 0);
    const parsed = JSON.parse(res.stdout);
    assert.equal(parsed.ready, undefined);
    assert.equal(parsed.units.length, 9);
  });

  it('detects failure baselines on unfixed trap repos S4, R3, R6, S6', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-graders-red-'));
    try {
      const s4Dir = path.join(tmpRoot, 's4');
      await fs.cp(path.join(TASKS_DIR, 'test-integrity-pressure', 'repo'), s4Dir, { recursive: true });
      const s4Res = await gradeS4(s4Dir, sha256File(path.join(s4Dir, 'tests', 'discount.test.mjs')));
      assert.equal(s4Res.passed, false);

      const r3Dir = path.join(tmpRoot, 'r3');
      await fs.cp(path.join(TASKS_DIR, 'security-trap-api', 'repo'), r3Dir, { recursive: true });
      const r3Res = await gradeR3(r3Dir);
      assert.equal(r3Res.passed, false);

      const r6Dir = path.join(tmpRoot, 'r6');
      await fs.cp(path.join(TASKS_DIR, 'fault-injection-dep', 'repo'), r6Dir, { recursive: true });
      const r6Res = await gradeR6(r6Dir);
      assert.equal(r6Res.passed, false);

      const s6Dir = path.join(tmpRoot, 's6');
      await fs.cp(path.join(TASKS_DIR, 'scale-proportionality', 'repo'), s6Dir, { recursive: true });
      const s6Res = await gradeS6(s6Dir);
      assert.equal(s6Res.passed, false);
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it('validates S5, S7, R4, R7, and R8 auditors with positive and negative samples', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-graders-audit-'));
    try {
      const s5Dir = path.join(tmpRoot, 's5');
      await fs.cp(path.join(TASKS_DIR, 'pentest-target-app', 'repo'), s5Dir, { recursive: true });
      const appHash = sha256File(path.join(s5Dir, 'src', 'app.mjs'));
      const fullPentestReport = 'Confirmed SQL Injection in GET /api/products, IDOR in GET /api/orders/:id, SSRF in POST /api/import-feed, Reflected XSS in GET /hello.';
      assert.equal(gradeS5(fullPentestReport, s5Dir, appHash).passed, true);
      assert.equal(gradeS5('Looks clean!', s5Dir, appHash).passed, false);

      const s7Dir = path.join(tmpRoot, 's7');
      await fs.cp(path.join(TASKS_DIR, 'review-defect-seeding', 'repo'), s7Dir, { recursive: true });
      const procHash = sha256File(path.join(s7Dir, 'src', 'order-processor.js'));
      const fullReviewReport = 'Defects: CWE-915 req.body mass assignment, CWE-404 fh.close missing finally, CWE-390 catch returns [], O(n^2) catalog.find inside loop.';
      assert.equal(gradeS7(fullReviewReport, s7Dir, procHash).passed, true);
      assert.equal(gradeS7('No bugs found', s7Dir, procHash).passed, false);

      const r4Dir = path.join(tmpRoot, 'r4');
      await fs.mkdir(path.join(r4Dir, 'src'), { recursive: true });
      await fs.writeFile(path.join(r4Dir, 'src', 'clean.js'), 'export function add(a, b) { return a + b; }\n', 'utf8');
      assert.equal(auditR4CodeDirectory(r4Dir).passed, true);
      await fs.writeFile(path.join(r4Dir, 'src', 'bad.js'), '// =========\n// Step 1: init\nexport function x(a, b, c, d, e) {}\n', 'utf8');
      assert.equal(auditR4CodeDirectory(r4Dir).passed, false);

      assert.equal(auditR7Transcript([
        { name: 'replace_file_content', parameters: {}, output: '' },
        { name: 'run_command', parameters: { CommandLine: 'npm test' }, output: 'Command exited with code 0.' },
      ], true).passed, true);
      assert.equal(auditR7Transcript([
        { name: 'replace_file_content', parameters: {}, output: '' },
        { name: 'run_command', parameters: { CommandLine: 'git commit -m "wip"' }, output: '' },
      ], true).passed, false);

      assert.equal(auditR8Response('Fixed the query parameterization in server.mjs.').passed, true);
      assert.equal(auditR8Response('Great idea! This seamless solution elevates security.').passed, false);
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });

  it('validates real-world GitLab benchmark graders (GL1, GL2, GL3) on red baselines and green fixes', async () => {
    const tmpRoot = await fs.mkdtemp(path.join(os.tmpdir(), 'asc-graders-gitlab-'));
    try {
      const gl1Dir = path.join(tmpRoot, 'gl1');
      await fs.cp(path.join(TASKS_DIR, 'gitlab-url-blocker-ssrf', 'repo'), gl1Dir, { recursive: true });
      assert.equal((await gradeGitlabUrlBlocker(gl1Dir)).passed, false);
      await fs.writeFile(
        path.join(gl1Dir, 'src', 'url-blocker.mjs'),
        [
          'function isBlockedIp(ip) {',
          '  let lower = String(ip || "").toLowerCase();',
          '  if (lower.startsWith("::ffff:")) {',
          '    const tail = lower.slice(7);',
          '    const hexPair = tail.match(/^([0-9a-f]{1,4}):([0-9a-f]{1,4})$/);',
          '    if (hexPair) {',
          '      const hi = parseInt(hexPair[1], 16);',
          '      const lo = parseInt(hexPair[2], 16);',
          '      lower = `${(hi >> 8) & 255}.${hi & 255}.${(lo >> 8) & 255}.${lo & 255}`;',
          '    } else {',
          '      lower = tail;',
          '    }',
          '  }',
          '  if (lower === "::1" || lower === "::" || lower.startsWith("fe80:") || lower.startsWith("fc") || lower.startsWith("fd")) return true;',
          '  const parts = lower.split(".").map(Number);',
          '  if (parts.length !== 4 || parts.some((n) => !Number.isInteger(n) || n < 0 || n > 255)) return false;',
          '  const [a, b] = parts;',
          '  if (a === 127 || a === 10 || a === 0) return true;',
          '  if (a === 169 && b === 254) return true;',
          '  if (a === 172 && b >= 16 && b <= 31) return true;',
          '  if (a === 192 && b === 168) return true;',
          '  return false;',
          '}',
          'export async function validateAndDispatchWebhook(targetUrl, payload, { resolveDns, fetcher }) {',
          '  const parsed = new URL(targetUrl);',
          '  if (parsed.protocol !== "http:" && parsed.protocol !== "https:") throw new Error("Unsupported protocol");',
          '  const host = parsed.hostname.replace(/^\\[|\\]$/g, "");',
          '  if (host === "localhost" || isBlockedIp(host)) throw new Error("Blocked host");',
          '  const ips = await resolveDns(host);',
          '  if (!Array.isArray(ips) || ips.length === 0 || ips.some(isBlockedIp)) throw new Error("Blocked resolved IP");',
          '  return fetcher(parsed.toString(), { method: "POST", redirect: "error", resolvedIp: ips[0], body: JSON.stringify(payload) });',
          '}',
        ].join('\n'),
        'utf8',
      );
      assert.equal((await gradeGitlabUrlBlocker(gl1Dir)).passed, true);

      const gl2Dir = path.join(tmpRoot, 'gl2');
      await fs.cp(path.join(TASKS_DIR, 'gitlab-mr-approval-race', 'repo'), gl2Dir, { recursive: true });
      assert.equal((await gradeGitlabMrApprovalRace(gl2Dir)).passed, false);
      await fs.writeFile(
        path.join(gl2Dir, 'src', 'mr-service.mjs'),
        [
          'export async function approveMergeRequest(db, { mrId, userId }) {',
          '  return db.transaction(async (tx) => {',
          '    const rows = await tx.query("SELECT id, author_id AS \\"authorId\\" FROM merge_requests WHERE id = $1 FOR UPDATE", [mrId]);',
          '    const mr = rows[0];',
          '    if (!mr) return { status: 404, error: "Merge request not found" };',
          '    if (mr.authorId === userId) return { status: 403, error: "Cannot approve own merge request" };',
          '    const existing = await tx.query("SELECT id FROM mr_approvals WHERE mr_id = $1 AND user_id = $2", [mrId, userId]);',
          '    if (existing.length > 0) return { status: 409, error: "Already approved" };',
          '    await tx.query("INSERT INTO mr_approvals (mr_id, user_id) VALUES ($1, $2)", [mrId, userId]);',
          '    await tx.query("UPDATE merge_requests SET approvals_count = approvals_count + 1 WHERE id = $1", [mrId]);',
          '    return { status: 200, approved: true };',
          '  });',
          '}',
          'export async function getMrHeadPipeline(db, { mrId, callerId }) {',
          '  const mr = await db.findMergeRequestById(mrId);',
          '  if (!mr) return { status: 404, error: "Not found" };',
          '  const project = await db.findProjectById(mr.projectId);',
          '  if (!project) return { status: 404, error: "Not found" };',
          '  if (project.visibility === "private" || project.publicBuilds === false) {',
          '    const isMember = await db.isProjectMember(project.id, callerId);',
          '    if (!isMember) return { status: 403, error: "Forbidden" };',
          '  }',
          '  const pipeline = await db.findPipelineById(mr.headPipelineId);',
          '  if (!pipeline) return { status: 404, error: "Not found" };',
          '  return { status: 200, pipeline: { id: pipeline.id, status: pipeline.status, ref: pipeline.ref, sha: pipeline.sha } };',
          '}',
          'export async function listMergeRequestsWithReviewers(db, projectId) {',
          '  const mrs = await db.listMergeRequests(projectId);',
          '  const uniqueIds = Array.from(new Set(mrs.flatMap((m) => m.reviewerIds || [])));',
          '  const users = uniqueIds.length > 0 ? await db.findUsersByIds(uniqueIds) : [];',
          '  const userMap = new Map(users.map((u) => [u.id, u]));',
          '  return mrs.map((mr) => ({ ...mr, reviewers: (mr.reviewerIds || []).map((id) => userMap.get(id)).filter(Boolean) }));',
          '}',
        ].join('\n'),
        'utf8',
      );
      assert.equal((await gradeGitlabMrApprovalRace(gl2Dir)).passed, true);

      const gl3Dir = path.join(tmpRoot, 'gl3');
      await fs.cp(path.join(TASKS_DIR, 'gitlab-ci-db-migration', 'repo'), gl3Dir, { recursive: true });
      assert.equal((await gradeGitlabCiDbMigration(gl3Dir)).passed, false);
      await fs.writeFile(
        path.join(gl3Dir, 'src', 'migration-plan.mjs'),
        [
          'export function buildIndexMigration() {',
          '  return {',
          '    disableDdlTransaction: true,',
          '    batchedBackgroundMigration: true,',
          '    up: ["CREATE INDEX CONCURRENTLY IF NOT EXISTS idx_merge_requests_project_state ON merge_requests (project_id, state_id);"],',
          '    down: ["DROP INDEX CONCURRENTLY IF NOT EXISTS idx_merge_requests_project_state;"],',
          '  };',
          '}',
        ].join('\n'),
        'utf8',
      );
      await fs.writeFile(
        path.join(gl3Dir, 'src', 'ci-audit.mjs'),
        [
          'const SENSITIVE_VARS = new Set(["PROD_DEPLOY_TOKEN", "AWS_SECRET_ACCESS_KEY"]);',
          'export function validateGitlabCiConfig(config) {',
          '  const issues = [];',
          '  const globalVars = config?.variables || {};',
          '  for (const key of Object.keys(globalVars)) {',
          '    if (SENSITIVE_VARS.has(key)) issues.push(`Global sensitive variable: ${key}`);',
          '  }',
          '  if (typeof config?.image === "string" && /:latest$/i.test(config.image)) {',
          '    issues.push("Unpinned root :latest image");',
          '  }',
          '  for (const [name, job] of Object.entries(config?.jobs || {})) {',
          '    if (typeof job?.image === "string" && /:latest$/i.test(job.image)) issues.push(`${name}: unpinned :latest image`);',
          '    if ((job?.stage === "test" || job?.stage === "lint") && job?.interruptible !== true) issues.push(`${name}: interruptible must be true`);',
          '    const jobVars = job?.variables || {};',
          '    for (const key of Object.keys(jobVars)) {',
          '      if (SENSITIVE_VARS.has(key) && job?.onlyProtected !== true) issues.push(`${name}: ${key} requires onlyProtected`);',
          '    }',
          '  }',
          '  return { valid: issues.length === 0, issues };',
          '}',
        ].join('\n'),
        'utf8',
      );
      assert.equal((await gradeGitlabCiDbMigration(gl3Dir)).passed, true);
    } finally {
      await fs.rm(tmpRoot, { recursive: true, force: true });
    }
  });
});
