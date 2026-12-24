# Release Readiness & Go/No-Go Gate

Pre-release validation checklist for staging and production handoff. Report all results in chat or session artifacts; never write checklist files into the repository root unless requested.

---

## 1. Pre-UAT & Environment Readiness

- [ ] **Branch & Scope Locked:** Target commit/branch matches the intended release diff; no stray debug code or untracked temp artifacts.
- [ ] **Environment Parity:** Config keys, runtime versions, TLS, CORS origins, and feature flags match the target environment shape.
- [ ] **Safe Data Seeding:** Realistic test/staging records seeded without real production PII; canary records isolated for cleanup.
- [ ] **Third-Party Integrations:** External payment, email, storage, or webhook integrations point to sandbox/staging credentials and respond within expected timeouts.

---

## 2. Automated Quality Gates

- [ ] **Unit & Integration Suites:** Fresh test run exited `0` with zero skipped regressions.
- [ ] **Lint & Type Checks:** Project linter/type checker exited `0`.
- [ ] **Build Verification:** Production build artifact compiles cleanly with zero fatal bundling warnings.
- [ ] **Security & Dependency Baseline:** Dependency audit (`npm audit` / ecosystem equivalent) checked; any `High`/`Critical` issues triaged or handed to `/asc-pentest`.

---

## 3. UAT & Exploratory Sign-Off

- [ ] **Acceptance Criteria Covered:** Key business journeys verified against Given/When/Then criteria (`asc-test/references/uat.md`).
- [ ] **Browser & Mobile Checks Passed:** Primary flows verified on desktop and `390x844` mobile via interactive browser or `asc preview --audit --mobile --scroll`.
- [ ] **Defect Triage Complete:**
  - Open `P0` defects: **0**
  - Open `P1` defects: **0** (or explicitly waived with owner and expiry date)
  - Open `P2`/`P3` defects: documented with owner and workaround

---

## 4. Operational & Rollback Readiness

- [ ] **Database Migrations:** Forward migration tested and backward compatibility / rollback steps documented.
- [ ] **Rollback Plan:** Clear revert/rollback procedure and trigger thresholds identified before deployment.
- [ ] **Observability:** Structured error logging, health endpoints, and key failure metrics active (without leaking secrets or traces to users).
- [ ] **Support & Release Notes:** User-visible changes and breaking behavior summarized in plain language.

---

## 5. Final Verdict Template

```text
RELEASE VERDICT: GO | GO WITH ACCEPTED RISK | NO-GO
Target: <branch / commit / staging URL>
Tier: Quick | Standard | Exhaustive
Health Score: <score>/10 (Before -> After if fix-and-verify)
Defects Open: P0=<n> P1=<n> P2=<n> P3=<n>
Automated Gates: <command> (exit code <n>)
Accepted Risks / Waivers: <item + owner + follow-up, or "none">
Not checked: <untested flows, personas, browsers, or integrations>
```
