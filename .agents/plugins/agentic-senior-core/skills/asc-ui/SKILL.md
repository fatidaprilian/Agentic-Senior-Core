---
name: asc-ui
description: >
  Trigger this skill when working on: UI components, UX, layouts, landing pages, microcopy, typography, design systems, modals, forms, tables, dashboards, empty/error states. Trigger when user says: "design this page", "upgrade UI", "redesign", "clean up UI", "write UI copy", "fix UI slop", "make it look professional", "too verbose", "improve the design", "broken on mobile", "bikin UI", "rapikan tampilan", "tulisan UI berlebihan", "tampilan di hp rusak", "angka beda", "terlalu kaku", "jangan kayak AI". Trigger on files: `*.tsx`, `*.jsx`, `*.vue`, `*.svelte`, `*.html`, `*.blade.php`, `*.css`.
---

# Frontend & UI Engineering (`asc-ui`)

Enforces structural semantics, token reuse, state completeness, accessibility, and anti-card-soup invariants across frontend codebases. Pure visual art direction belongs to design tools (Figma MCP, Stitch) or pre-built component kits (Shadcn/Radix blocks); this skill governs verifiable UI engineering.

---

## 1. The Quality Floor (Non-Negotiable Invariants)

1. **Token & primitive reuse:** Resolve all colors, radii, and spacing through project CSS variables/tokens and existing `components/ui/` primitives. Use design tokens instead of raw hex codes (`#6366f1`) and stay within one neutral palette family (keep `slate` separate from `stone`).
2. **Anti-card-soup rule:** Separate consecutive multi-column sections with tables, lists, or stat strips rather than stacked card grids; render sequential steps (`01`, `02`, `03`), rubrics, or directories as `<ol>` steppers, tables, or `divide-y` rows instead of bordered cards.
3. **Flat card hierarchy:** Keep cards single-level instead of nesting bordered cards, and use subtle `border` + `shadow-sm` (matching `shadcn/ui`) rather than pairing borders with heavy drop shadows (`shadow-lg`/`shadow-xl`/`shadow-2xl`).
4. **GPU-only motion & reduced motion:** Animate only `transform` and `opacity` (skip `transition-all` and layout properties like `width`, `height`, `top`, `left`), and honor `@media (prefers-reduced-motion: reduce)`.
5. **Focus & WCAG 2.2 AA contrast:** Maintain >= 4.5:1 text contrast (3:1 large text/controls), and pair any `outline-none` override with an immediate `:focus-visible` ring.
6. **Mobile containment & touch targets:** Use `min-h-dvh` (over `100vh`/`h-screen`), `overflow-x: clip` on root shells, >= **24x24px** targets for WCAG 2.2 AA (`SC 2.5.8`), and **44x44px** hit targets on primary touch controls (WCAG 2.2 AAA `SC 2.5.5` / Apple HIG).
7. **Factual, restraint-first visual craft:** Use only verified workspace facts (derive versions and measured counts from a single source of truth; skip invented testimonials, partner logos, unbacked KPIs, small-caps eyebrow kickers above headings, purple-to-blue gradients, terminal cosplay, and simulated live-trace/telemetry widgets with fabricated timings across all apps including developer tools).
8. **Single-language human microcopy:** Keep every visible string on a surface in one language with natural domain terms, one consistent term per business concept (Glossary Lock), specific `Verb + Object` CTAs, and 3-part blame-free error copy instead of mixed neologisms, literal calques, or vague labels (`Submit`, `OK`, `Terjadi kesalahan`).
9. **Shell & action boundary invariants:** Page components must never render outer chrome (navbars, duplicate page titles, or root wrapper padding) when an enclosing layout shell exists. Enforce single action boundaries (one primary CTA per viewport region; secondary/row actions use overflow menus).
10. **Zero data echoing & enterprise tabular rigor:** Never echo identical key-values across adjacent summary and detail panels. Numeric and currency columns in tables must be right-aligned (`text-right font-mono tabular-nums`). Edge-to-edge tables in cards must eliminate outer padding (`CardContent className="p-0"`). Loading skeletons must mirror exact component geometry to prevent layout shift.
11. **Surface mode & scope discipline:** Match restraint to the surface—**Operate** (dashboards, admin, forms, tools: fixed `rem` scale `1.125–1.2`, one clean sans family, `150–250ms` state transitions, zero page-load choreography), **Read** (docs/articles: `65–75ch` prose measure), or **Persuade** (landing/pricing: clear offer, working primary action, and a real functional or factual focal element in the first viewport—avoid defaulting to cream-and-terracotta editorial cosplay, decorative compass/concentric blueprint SVGs, or ornamental plate stamps unless requested or defined by brand tokens). **Refinement preserves; redesign replaces:** narrow edits on existing screens preserve incumbent identity, layout, and factual copy outside the requested scope.

---

## 2. Pre-Flight & Reuse Gate

Before building or refactoring non-trivial UI files (`*.tsx`, `*.jsx`, `*.vue`, `*.svelte`, `*.html`, `*.blade.php`, `*.css`) — skip reference loading only for narrow single-line copy or token tweaks:

1. **Audit Workspace Primitives:** Inspect `components/ui/`, shared layouts, `app.css`/`globals.css`, and Tailwind config. Reuse existing tables, dialogs, buttons, and form primitives rather than inventing ad-hoc markup.
2. **Lock Visual Direction on Open-Ended Persuade Redesigns:** When the user asks for an open-ended landing page or full visual redesign without specifying aesthetic direction or hero focal point, ask 1 concise clarifying question (visual direction + hero focal element) before writing multi-file markup instead of guessing a default template.
3. **Load Matching Reference (1-Hop):**
   - Building a new page or drafting UI text -> lock one page language + Terminology Glossary, draft a **Copy Deck** (with Slot Contract & 1-Pass Self-Critique) & **Data Assignment Table** (`references/copy-deck.md`) before writing markup, and omit system-centered narration or prompt/formula leaks.
   - Building a new page, dashboard, or multi-section layout -> read `references/data-to-structure.md` before writing markup.
   - Implementing async data views, forms, modals, or interactive controls -> read `references/states-and-a11y.md`.
   - Adjusting responsive behavior, CSS tokens, or microcopy details -> read `references/responsive-and-copy.md`.

---

## 3. Data-to-Structure Mapping

Never default to `Card` grids as a generic layout wrapper. Select containers strictly by data shape:

| Data Shape | Required Semantic Structure |
| :--- | :--- |
| Sequential workflow (`Step 1 -> 4`) | Connected `<ol>` stepper or timeline |
| Criteria, weights, feature matrices, logs, records | `<table/>` with `sticky top-0` header & `tabular-nums` |
| Team members, rosters, activity streams | Compact `divide-y divide-border` rows |
| 3–5 summary counts / KPIs | Flat `<dl>` stat strip with hairline dividers |
| Compact pricing tiers / catalog items / isolated auth form | Single-level `Card` container |

---

## 4. On-Demand Engineering References

Reference paths below are relative to this skill's directory (`.../skills/asc-ui/`); prepend its folder path when calling `read_file`.

| Engineering Concern | Reference Path |
| :--- | :--- |
| Pre-JSX language lock, Copy Deck & Data Assignment Table | `references/copy-deck.md` |
| Anti-card-soup structural templates (`<ol>`, `<table>`, `divide-y`, `<dl>`) | `references/data-to-structure.md` |
| 4-state data contract, pending mutation lock & WCAG 2.2 AA focus/contrast | `references/states-and-a11y.md` |
| Brownfield token reuse, `100dvh` mobile reflow, GPU transitions & microcopy | `references/responsive-and-copy.md` |

---

## 5. Verification & Handoff Sweep

Before declaring any UI task complete:
1. **Structural Rhythm & Shell Check:** Confirm the page does not declare outer chrome (no double navbar, duplicate titles, or redundant root padding) and does not stack consecutive card grids.
2. **Action Boundary & Anti-Echoing Check:** Confirm exactly one primary CTA per viewport region, overflow menus for >= 3 row actions, and zero mirrored fields between summary and detail panels.
3. **Tabular Rigor & Geometry Check:** Verify numeric columns are right-aligned, edge-to-edge tables omit card padding (`CardContent className="p-0"`), and loading skeletons match exact table/grid geometry (zero layout shift).
4. **State & Mutation Check:** Verify loading skeleton, empty state with single action trigger, error state with retry, and `disabled` pending state on submit buttons.
5. **Mobile & Overflow Check:** Confirm `min-h-dvh`, wrapped horizontal tables (`overflow-x-auto`), and no fixed-pixel button widths (`w-[120px]`) that clip +30% text expansion.
6. **Rendered Preview (`asc preview`):** When a local server or static HTML target is available, run `asc preview <url|file> --audit [--mobile] [--scroll]` to verify layout balance, zero horizontal overflow, and zero console errors in OS temp storage before handoff.
