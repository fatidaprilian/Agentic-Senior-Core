# Core Web Vitals, Verification Ladder & Site Migrations

Engineering fixes for page-experience metrics, evidence-backed verification commands, CI regression checks, and zero-drop URL migrations.

---

## 1. Core Web Vitals Engineering (75th Percentile Field Targets)

| Metric | Target | Primary Root Causes | Concrete Engineering Fixes |
|---|---|---|---|
| **LCP** (Largest Contentful Paint) | `<= 2.5s` | Slow TTFB, unoptimized hero image, render-blocking CSS/JS | Server-render/cache HTML at CDN edge; compress hero assets to WebP/AVIF; preload hero image (`fetchpriority="high"` / framework `priority`); avoid lazy-loading above-the-fold LCP images |
| **INP** (Interaction to Next Paint) | `<= 200ms` | Long main-thread JS tasks, oversized hydration bundles | Code-split heavy interactive widgets; defer non-critical third-party scripts; yield long event handlers (`requestAnimationFrame` / chunked work); keep root client wrappers thin |
| **CLS** (Cumulative Layout Shift) | `<= 0.1` | Unsized images/iframes, late web fonts, injected banners | Set explicit `width` and `height` (or `aspect-ratio`) on media; self-host or use font size-adjust fallbacks (`next/font`); reserve fixed space for async widgets/ads |

Always separate **lab measurements** (local Lighthouse / headless browser) from **field measurements** (CrUX / Real User Monitoring / Search Console). Never claim field CWV passes from a single local lab run.

---

## 2. Verification Ladder (Zero Forced Installs)

1. **Static Source-to-Route Check:** Inspect framework metadata exports, `robots.txt`/`robots.ts`, `sitemap.xml`/`sitemap.ts`, JSON-LD components, and server redirect tables.
2. **Raw HTTP Check (No Blind `-L`):**
   ```bash
   curl -sSI https://target.example.com/path
   ```
   Verify HTTP status (`200`, `301`, `308`, `404`, `410`), single-hop `Location` header staying inside the expected host, `X-Robots-Tag`, and `Cache-Control`.
3. **Zero-Dependency Browser & Raw-vs-Rendered Delta (`asc preview --seo`):**
   ```bash
   asc preview <url-or-html-file> --seo --mobile --audit
   ```
   Reuses the installed system browser (Chromium CDP) to extract `raw` vs `dom` title/canonical/body text delta (`suspectedCsrOnly`), duplicate canonicals, `metaRobots`, `htmlLang`, `viewport`, `hreflang`, JSON-LD syntax and `@type` extraction, missing `alt` (excluding decorative `alt=""`), and non-crawlable links. On non-Chromium browsers or headless environments, inspect the reported raw HTML/HTTP signals and note DOM checks under `Not checked:`.
4. **Optional Lighthouse CLI:** Run `lighthouse` only when already installed on the machine. Ask explicitly before offering to install new packages.
5. **User-Supplied Field Data (Optional):** When the user exports Google Search Console reports or raw access logs, cross-reference high-impression URLs against `404`/Soft-404 spikes, redirect chains, canonical mismatches, and bot crawl waste.

---

## 3. 4-Phase Enterprise Site / Domain Migration Runbook

Use for domain changes, URL restructuring, framework replatforming, or large catalog migrations.

### Phase 1: Inventory & 1-to-1 Mapping
- Combine all legacy URL sources: sitemap(s), crawl export, Search Console top pages, and server logs so orphan URLs are captured.
- Build an explicit 1-to-1 redirect table (`old_url -> new_url`) matching user intent. Map permanently removed URLs with no equivalent to `404`/`410`, never bulk-redirected to `/`.
- Flatten any existing legacy redirect chains so every mapping resolves in a single hop.

### Phase 2: Staging Parity Verification
- Isolate staging behind HTTP auth or `X-Robots-Tag: noindex`.
- Verify every template keeps equivalent `<title>`, meta description, self-referencing canonical, `hreflang` cluster, active JSON-LD, and internal `<a href>` links pointing directly to **new** URLs (never routing internal navigation through old redirect URLs).
- Confirm raw HTML parity on SSR/SSG routes.

### Phase 3: Launch & Single-Hop Edge Routing
- Deploy permanent `301` or `308` rules at the CDN/reverse proxy/edge layer before switching DNS.
- Verify HTTPS certificates and single-host consolidation (`www`/apex + trailing slash) without mixed-content errors or redirect loops.
- Publish updated XML sitemaps containing only new `200 OK` canonical URLs. For domain moves, submit the Search Console **Change of Address** request.

### Phase 4: Post-Launch Telemetry (24-72h & Weekly)
- Check raw server logs for genuine crawler hits (`200`, `301`/`308`, `404`, `5xx`) and zero redirect chains.
- Watch Search Console Indexing reports for spikes in `Not found (404)`, `Soft 404`, `Redirect error`, or `Duplicate without user-selected canonical`.
- Compare field Core Web Vitals (`LCP`, `INP`, `CLS` p75) against pre-launch baselines.

---

## 4. Proof-of-Issue Report Template & CI Regression Bridge

Drop unverified guesses. Format confirmed technical SEO findings as:

```text
[SEO-01] <Short defect title>
Priority: P0 (index/migration blocker) | P1 (major crawl/render loss) | P2 (hygiene) | P3 (polish)
Scope: <route, template, or redirect pattern>
Verification Class: Lab-verified | Static-verified | Field-data (user-supplied)
Evidence: <exact file:line, curl header, JSON-LD error, or asc preview --seo output>
Fix: <smallest code/config change + owning skill>
```

**CI Regression Bridge (`/asc-test`):** For Tier 2 and Tier 3 sites, convert confirmed `P0`/`P1` defects into automated checks in CI:
- Assert public routes return `200 OK` with expected `<title>`, single absolute canonical, and non-empty raw SSR body.
- Assert removed/moved legacy paths return single-hop `301`/`308` to their exact `200 OK` destination.
- Assert every `<script type="application/ld+json">` parses cleanly via `JSON.parse` and `robots.txt` does not block critical public routes or `noindex` pages.
- Assert XML sitemaps stay within `50,000` URLs / `50 MB` and list only canonical `200` routes.
