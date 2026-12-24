---
name: asc-qa
disable-model-invocation: true
description: >
  Trigger this skill when the user is: running exploratory QA, live product validation, browser-based QA audits, SBTM QA charters, bug bashes, defect triage, or release readiness Go/No-Go sign-off. Also trigger when user says: "QA this", "run QA", "exploratory QA", "release readiness", "go/no-go", "bug bash", "audit QA", "uji eksplorasi", "cek kesiapan rilis", "uji manual aplikasi".
---

# Exploratory QA & Release Readiness (`asc-qa`)

Validates running products from a real user perspective through charter-based exploration, live browser checks, evidence-backed defect triage, and Go/No-Go release gates.

Grounded in: Rapid Software Testing (HTSM / SBTM / SFDPOT / HICCUPPS), ISO/IEC 25010, and Diff-Aware Exploratory QA workflows.

---

## 1. QA Posture & Mode Contract

1. **Audit-Only by Default (Read-Only):** Do not edit production source code during a QA session. Inspect, probe, gather evidence, and report findings. Switch to **Fix-and-Verify** only when the user explicitly requests fixes.
2. **Proof-of-Bug Invariant:** Every reported defect requires deterministic reproduction steps, expected vs actual behavior, and concrete evidence (console error, network status/payload, or screenshot/DOM snapshot). Drop unverified guesses.
3. **Zero-Footprint Reporting:** Present QA reports, defect logs, and release scorecards in chat or conversation artifacts. Never write `QA_REPORT.md` or tracking files into the repository root unless explicitly requested.
4. **Role Separation:** `/asc-test` owns automated code verification (TDD, unit/integration/E2E specs, debugging). `/asc-pentest` owns adversarial security verification (DAST, BOLA/IDOR, fuzzing). `/asc-qa` owns product validation, UX behavior, and release readiness.

---

## 2. Browser Discovery & Execution Ladder

Follow this order before running live web UI exploration:

1. **Host Browser Tool / System Browser First:** Use an available host interactive browser tool or the user's installed system browser (Chrome, Chromium, Edge, Brave, or Firefox) via `asc preview <url|file> --audit --mobile --scroll` to capture overflow, clipped controls, heading order, console errors, and scroll frames.
2. **Zero Forced Installs When a Browser Exists:** If a local system browser is detected, use it directly without installing extra browser packages.
3. **Offer Playwright Only When No Browser Is Installed:** If no browser binary is available (headless CI or minimal container), ask the user explicitly before installing `@playwright/cli` or Playwright browsers.
4. **Non-UI Fallback:** If the target has no running web UI (backend API or CLI), run API/CLI exploratory charters and a manual verification matrix instead of skipping QA.

---

## 3. Tiered QA Decision Tree

```
What is the requested depth / blast radius?
  ├─ Quick (Smoke / PR):    git diff paths + P0/P1 critical journeys + console/overflow check
  ├─ Standard (Feature):    Quick + adjacent regression flows + negative vectors + mobile 390px + keyboard
  └─ Exhaustive (Release):  Standard + multi-persona flows + ISO/IEC 25010 health score + Go/No-Go gate
```

---

## 4. On-Demand Reference Library

Reference paths below are relative to this skill's directory (`.../skills/asc-qa/`); prepend its folder path when calling `read_file`.

| QA Phase / Focus Area | Mandatory Reference Path |
|---|---|
| Diff-aware scoping, SBTM charters, SFDPOT/HICCUPPS & adversarial user vectors | `references/exploratory-charters.md` |
| Browser discovery ladder, Proof-of-Bug template, triage (`P0`-`P3`) & Health Score | `references/browser-and-evidence.md` |
| Pre-UAT environment parity, rollback checks, observability & Go/No-Go gate | `references/release-readiness.md` |

---

## 5. Verification & Handoff Sweep

Before closing any QA session:
1. **Evidence Check:** Confirm every defect includes repro steps, expected vs actual, and raw log/screenshot/snapshot evidence.
2. **Triage Separation:** Assign both **Severity** (technical impact) and **Priority** (`P0`-`P3` release urgency) to each confirmed finding.
3. **Score & Gate Verdict:** Emit the ISO/IEC 25010 Health Score (or Before/After scores in Fix-and-Verify mode) and verdict (`GO`, `GO WITH ACCEPTED RISK`, or `NO-GO`).
4. **Explicit Coverage Boundary:** Include a `Not checked:` footer naming untested routes, personas, viewports, or missing browser/server dependencies.
5. **Cross-Skill Handoff:** Route confirmed code defects needing automated regression tests to `/asc-test`, and auth/injection anomalies to `/asc-pentest`.
