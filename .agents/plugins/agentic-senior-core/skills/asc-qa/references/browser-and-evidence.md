# Browser Discovery, Proof-of-Bug & Health Scoring

Execution guide for live browser exploration, deterministic defect reporting, triage classification, and ISO/IEC 25010 health scoring.

---

## 1. Browser Discovery Ladder

Check what is already available before proposing new tooling:

1. **Host Interactive Browser / System Browser (`asc preview`):**
   - If the host provides an interactive browser tool, use it for stateful clicks, form entry, modal checks, and multi-tab flows.
   - Use `asc preview <url|file> --audit --mobile --scroll --reduced-motion` to reuse the user's installed system browser (Chrome, Chromium, Edge, Brave, or Firefox) without installing dependencies. Record overflow pixels, clipped controls, heading order skips, and console errors.
2. **Reuse Existing Browser First:** Never prompt to download Playwright or Chromium when a working Chrome/Edge/Brave/Firefox binary is already detected on the machine.
3. **No Browser Detected:** When `asc preview` reports no installed browser (for example in a headless container or minimal CI runner), ask the user explicitly before offering to install `@playwright/cli` or Playwright (`npx playwright install chromium`).
4. **No Running Web UI:** When auditing a pure backend API, worker, or CLI, execute HTTP/CLI exploratory charters with isolated test records and document visual browser checks under `Not checked:`.

Note: `@playwright/cli` snapshots use compact accessibility-tree YAML references (`state-save` / `state-load`), avoiding large raw DOM dumps inside session context.

---

## 2. Mode Contract: `audit-only` vs `fix-and-verify`

- **`audit-only` (Default):** Never modify production source files, migrations, or tests. Produce evidence-backed findings and hand off recommendations.
- **`fix-and-verify` (Opt-In Only):** Activated only when the user explicitly asks QA to fix discovered defects. Record a **Before** Health Score, patch one confirmed defect at a time with a regression test via `/asc-test`, re-run the failing charter, and report the **After** Health Score.

---

## 3. Proof-of-Bug Defect Report Template

Drop any candidate finding that lacks concrete evidence. Use this format for confirmed bugs:

```text
[QA-01] <Short behavior-focused title>
Priority: P0 | P1 | P2 | P3
Severity: Blocker | Critical | Major | Minor
Charter / Area: <route, screen, or API endpoint>
Preconditions: <role, data state, viewport>
Steps to Reproduce:
  1. ...
  2. ...
Expected: <observable outcome>
Actual: <observed broken outcome>
Evidence: <exact console error, HTTP status/body, DOM snapshot excerpt, or asc preview temp screenshot ref>
Suggested Owner: /asc-test (regression test) | /asc-ui (layout/copy) | /asc-backend (API/data) | /asc-pentest (security)
```

---

## 4. Severity vs Priority Triage Matrix

Keep technical impact (**Severity**) separate from release urgency (**Priority**):

| Priority | Release Decision | Typical Example |
| :--- | :--- | :--- |
| **P0** | Immediate `NO-GO` | Data loss, duplicate financial charge, auth bypass, crash blocking primary journey. |
| **P1** | `NO-GO` unless waived | Core feature broken with no workaround, unhandled 500 on main form, broken mobile submit. |
| **P2** | Ship with tracked follow-up | Minor workflow friction with clear workaround, degraded empty/error copy, clipped secondary label. |
| **P3** | Backlog polish | Cosmetic spacing discrepancy, minor non-blocking alignment quirk. |

---

## 5. ISO/IEC 25010 Product Health Score (0-10)

Score each assessed dimension only when directly observed (mark unassessed dimensions as `N/A` rather than guessing):

| Dimension | What It Measures |
| :--- | :--- |
| **Functional Suitability** | Core flows and edge cases produce accurate, expected outcomes. |
| **Usability & Copy Clarity** | Labels, errors, confirmations, and navigation match user mental models. |
| **Compatibility & Responsive** | Desktop/mobile reflow (`390x844`), zero overflow, keyboard reachability. |
| **Reliability & Error Recovery** | Graceful handling of retries, double-clicks, empty states, and 500/offline paths. |
| **Performance Feel** | Visible responsiveness, loading skeletons, absence of freezes or layout shifts. |
| **Security Surface (Smoke)** | No exposed secrets, obvious cross-role UI leakage, or unmasked stack traces (deep probing delegates to `/asc-pentest`). |

Report the unweighted average of assessed dimensions alongside the count of open findings by priority (`P0`/`P1`/`P2`/`P3`).
