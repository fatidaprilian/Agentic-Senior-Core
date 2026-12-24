# Exploratory Charters, Heuristics & Adversarial User Vectors

Structured exploratory testing protocol grounded in Rapid Software Testing (James Bach & Michael Bolton) and diff-aware QA scoping.

---

## 1. Diff-Aware Scoping

When invoked on a feature branch without an explicit URL list, narrow exploration from actual repository changes first:

1. Run `git diff --stat` (or compare against the base branch) to identify modified routes, components, API handlers, and schemas.
2. Trace one hop outward to adjacent flows sharing the same state, layout shell, database table, or auth middleware.
3. Convert each high-risk area into a time-boxed **QA Charter** rather than clicking through unrelated screens blindly.

---

## 2. SBTM QA Charter Format

Every exploratory session targets one explicit mission statement:

```text
Charter: Explore <target flow or screen>
With:    <persona, browser/viewport, data state, network condition>
To discover: <specific failure risks or usability defects>
Tier:    Quick | Standard | Exhaustive
```

Example:
```text
Charter: Explore invoice creation and edit forms
With:    Standard editor role, 390x844 mobile viewport, throttled response
To discover: Duplicate submissions, lost drafts on refresh, and clipped actions
Tier:    Standard
```

---

## 3. Coverage & Oracle Heuristics

Use **SFDPOT** to prevent blind spots in what you test:
- **Structure:** Navigation shells, modals, tabs, drawers, tables, and dependencies.
- **Functions:** Core create/read/update/delete paths, exports, filters, and search.
- **Data:** Empty values, single-item views, max lengths, Unicode, decimals, and duplicates.
- **Platform:** Desktop (`1440x900`), mobile (`390x844`), dark/light theme, keyboard-only.
- **Operations:** Multi-step workflows, role switches, concurrent edits, and error recovery.
- **Time:** Double-clicks, timeouts, expired sessions, clock boundaries, and stale caches.

Use **HICCUPPS** as the oracle when written specs are incomplete:
- **History:** Does behavior stay consistent with prior working versions?
- **Image:** Does UI quality and tone match product standards?
- **Comparison:** Does it match established conventions of sibling screens?
- **Claims:** Does it match README, docs, tooltips, and labels accurately?
- **Users' expectations:** Would a first-time user predict the outcome correctly?
- **Product:** Are counts, totals, and terminology consistent across views?
- **Purpose:** Does it actually let the user finish the task without workarounds?
- **Statutes:** Does it satisfy accessibility (WCAG 2.2 AA) and privacy basics?

---

## 4. Execution Tiers

| Tier | Scope | Expected Output |
| :--- | :--- | :--- |
| **Quick** | Diff-aware critical paths (`P0`/`P1`), zero console/5xx errors, mobile overflow smoke. | Defect list (`P0`/`P1`) + `GO` / `NO-GO` recommendation. |
| **Standard** | Quick + adjacent regressions, negative user vectors below, keyboard `Tab`/`Esc` traversal, copy clarity check. | Full defect log (`P0`-`P3`) + dimension scores + `Not checked:`. |
| **Exhaustive** | Standard + multi-persona role checks, boundary data sets, offline/500 recovery, release checklist (`release-readiness.md`). | Complete Release Readiness scorecard + Go/No-Go sign-off table. |

---

## 5. Adversarial User-Behavior Vectors

Check behaviors that unit tests and happy-path E2E specs routinely miss:

1. **Rapid Double-Click / Repeat Submit:** Click primary submit buttons 2-3 times quickly; verify pending lock prevents duplicate records or double charges.
2. **Back/Forward & Mid-Mutation Reload:** Refresh or navigate backward during form submission or async transition; verify no corrupted partial state or blank screen.
3. **Multi-Tab Stale State:** Open the same record in two tabs, save in Tab A, then submit stale data in Tab B; verify explicit conflict warning or safe overwrite semantics.
4. **Extreme Input Payloads:** Empty/whitespace-only fields, 1000+ character strings, emojis/Unicode, negative numbers, and pagination boundaries (`0`, `1`, max page).
5. **Degraded Network & Server Failures:** Simulate HTTP `500`/`429`, slow responses, or offline state; confirm user-readable error copy and working retry control.
6. **Mobile Containment & Keyboard Navigation:** Inspect at `390x844` for horizontal overflow, overlapping sticky bars, trapped focus inside modals, and unreachable controls using `Tab`/`Shift+Tab`/`Enter`/`Esc`.
7. **Cross-Role UI Leakage:** Check lower-privilege roles to ensure forbidden actions are absent or blocked cleanly rather than triggering broken 403/500 dialogs.
