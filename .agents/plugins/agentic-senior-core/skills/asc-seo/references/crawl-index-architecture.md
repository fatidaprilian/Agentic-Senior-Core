# Crawlability, Indexation & Rendering Architecture

Stable protocol guide for HTTP status codes, crawling directives, XML sitemaps, rendering parity, and URL-space control.

---

## 1. HTTP Status Codes & URL Consolidation

| Scenario | Required Status | Anti-Pattern to Avoid |
|---|---|---|
| Healthy indexable or `noindex` page | `200 OK` | Rendering empty shell or error UI with `200 OK` |
| Permanently moved URL (exact replacement) | `301` or `308` (single hop) | Multi-hop redirect chains (`A -> B -> C`) or `302` for permanent moves |
| Temporarily unavailable / maintenance | `503` (+ `Retry-After`) | Returning `200 OK` maintenance banner or `404` during short outage |
| Deleted content with no replacement | `404` or `410` | Bulk-redirecting deleted pages to `/` (Soft 404) |
| Missing catalog search / empty filter result | `200` with clear guidance or `noindex` | Allowing infinite empty search result URLs to be indexed |

**Single-Host URL Consolidation:** Enforce one canonical origin (`https`, `www` vs apex) and one trailing-slash convention consistently via server/edge config and internal links.

---

## 2. `robots.txt` (RFC 9309) vs `noindex` / `X-Robots-Tag`

- **`robots.txt` controls crawling, not indexing.** It lives at `/robots.txt` and must never block CSS, JavaScript, or image assets required for rendering.
- **`noindex` controls indexing.** Apply via `<meta name="robots" content="noindex, follow">` (HTML) or `X-Robots-Tag: noindex` (HTTP header for PDFs, APIs, or non-HTML assets).
- **Direct Conflict Rule:** Never block a URL in `robots.txt` when you need search engines to see a `noindex` directive on that URL. If Googlebot cannot crawl the page, it cannot read `noindex`, and externally linked URLs can remain *"Indexed, though blocked by robots.txt"*.
- **Staging & Preview Isolation:** Protect staging/preview environments with HTTP auth (preferred) or `X-Robots-Tag: noindex` on all responses. Keep production `robots.txt` free of accidental `Disallow: /` copied from staging.
- **Internal App Boundaries:** Authenticated dashboards, admin routes, checkout states, and internal search endpoints belong behind auth and `noindex` rather than sitemap listings.

---

## 3. XML Sitemaps Protocol

- **Hard limits per file:** maximum `50,000` URLs and `50 MB` uncompressed. Above either limit, split into segmented sitemaps referenced by a `<sitemapindex>` file.
- **Indexable canonicals only:** Include only `200 OK`, canonical, indexable URLs. Exclude `301`/`302` redirects, `404`/`410`, `noindex` pages, and non-canonical parameter variants.
- **Tags that matter:** Populate `<loc>` and an accurate ISO 8601 `<lastmod>` reflecting real content changes (never stamp `new Date()` on every build). Omit or ignore `<priority>` and `<changefreq>` because Google ignores both.
- **Discovery:** Reference sitemap URLs in `robots.txt` via `Sitemap: https://example.com/sitemap.xml` and submit in Google Search Console.

---

## 4. Rendering Parity (SSR / SSG / ISR vs CSR)

Search engines and non-JS crawlers consume initial HTTP HTML reliably; deferred client-side rendering introduces delayed indexing, missing metadata, or blank Soft 404s when scripts fail or time out.

- **Public marketing, docs, blog, catalog pages:** Serve complete HTML content, `<title>`, meta description, canonical, JSON-LD, and `<a href>` links in the initial server response (SSG, ISR, SSR, or Server Components).
- **CSR Trap Detection:** Compare raw HTML (`curl` / `asc preview <url> --seo`) against the rendered DOM. When raw body text is near zero while rendered text is substantial (`suspectedCsrOnly: true`), migrate public routes to SSR/SSG/ISR or pre-rendering.
- **Crawlable Internal Links:** Use native HTML anchor elements (`<a href="/path">`) for all navigable links. Never rely exclusively on `onClick` handlers, `<div>` buttons, or `javascript:void(0)` links for discovery.

---

## 5. Faceted Navigation, Parameters & Pagination

Unconstrained filter combinations (for example `/items?color=red&size=10&sort=asc&page=3`) create combinatorial URL bloat that wastes crawl budget and fragments index signals.

1. **Allowlist indexable facets explicitly:** Only expose clean, static-like routes for filter combinations with real standalone demand (for example `/shoes/running`).
2. **Constrain secondary facets:** Apply `noindex, follow` on low-value sort/filter/pagination combinations or handle purely UI state in client memory/hash fragments instead of crawlable query URLs.
3. **Pagination hygiene:** Keep paginated pages self-canonicalized (do not point `page=2` canonical to `page=1` unless `page=1` is a complete view-all page) and link sequentially via standard `<a href>`.
4. **Prevent orphan pages:** Ensure every important indexable URL is reachable via internal links within shallow navigation depth, not solely from XML sitemaps.
