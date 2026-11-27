# Deployment Targets: Detection, Optimization & Zero-Downtime

Detect the target hosting class from repository files before writing configs or release commands, then apply the matching operational constraints.

---

## 1. Target Detection Matrix

| Target Class | Primary Detection Signals | Key Operational Constraint |
|---|---|---|
| **Serverless / Edge PaaS** (Vercel, Cloudflare, Netlify) | `vercel.json`, `wrangler.toml`, `netlify.toml`, `next.config.*` | Atomic swaps built-in, but filesystem is ephemeral/read-only |
| **Self-Hosted PaaS & VPS Containers** (Coolify, Dokploy, Kamal, VPS + Traefik/Caddy/Nginx) | `Dockerfile`, `docker-compose.*`, `nixpacks.toml`, `Caddyfile`, `fly.toml` | Zero-downtime rolling updates require health checks and dynamic proxy routing |
| **Shared Hosting / cPanel** (PHP/Laravel, Node/Python Passenger, Static SPA) | `.cpanel.yml`, `.htaccess`, `public_html/`, `passenger_wsgi.py` | No containers or atomic swaps; isolate `.env` outside `public_html` |
| **Kubernetes / Orchestrators** | `k8s/`, `helm/`, `Chart.yaml`, `deployment.y*ml` | Separate `/healthz` liveness from `/readyz` readiness probes |

---

## 2. Serverless & Edge PaaS (Vercel, Cloudflare, Netlify)

1. **Ephemeral Filesystem:** Never store user uploads, SQLite databases, or mutable state on local disk; write to object storage (R2/S3) or managed databases.
2. **Build Optimization & Timeouts:** Use `pnpm` or `bun` with lockfiles, enable framework tree-shaking (such as `optimizePackageImports` in Next.js) and workspace caching (Turborepo). For large static sites, move heavy page generation to ISR or on-demand rendering to stay under build timeouts.
3. **Environment Variable Isolation:** Restrict public prefixes (`NEXT_PUBLIC_*`, `VITE_*`, `PUBLIC_*`) to non-sensitive values only. Scope secret variables separately across preview and production environments.

---

## 3. Self-Hosted PaaS & VPS Containers (Coolify, Dokploy, VPS)

1. **Preserve Rolling Updates:** In Coolify or Traefik-backed PaaS setups, never bind static host ports (`-p 80:80` or `ports: ["3000:3000"]`) on the app container when zero-downtime swaps are required; expose the internal port (`EXPOSE`) and let the reverse proxy route dynamically.
2. **Mandatory Health Checks & Boot Window:** Include `curl` or `wget` in minimal images and define a `HEALTHCHECK` (or platform health probe) with a realistic `start-period` (15s–30s) so slow-booting servers do not receive traffic or get killed prematurely.
3. **Graceful Shutdown (`SIGTERM`):** Handle `SIGTERM` in the app entrypoint to stop accepting new connections and drain in-flight DB/HTTP work before exit.
4. **Volume & Socket Safety:** Mount persistent storage only for explicit data paths (uploads, SQLite/Postgres volumes) and never mount `/var/run/docker.sock` into application containers.

---

## 4. Shared Hosting & cPanel

1. **Isolate Secrets & Core Code Outside `public_html`:** Never place `.env`, `package.json`, `vendor/`, or backend source files inside `public_html`. Keep them in a sibling app directory outside the web root and point the web entry (`index.php` or Node/Passenger startup file) via explicit relative/absolute paths.
2. **Avoid In-Place Overwrites:** Copying files directly into a live `public_html` causes active requests to load mismatched bundles. Build artifacts in CI or a timestamped release directory (`releases/<timestamp>/`), install with `npm ci --omit=dev`, then flip a symlink atomically (or push pre-built static assets cleanly via `.cpanel.yml`).
3. **Passenger & `.htaccess` Hygiene:** Trigger graceful restarts in cPanel Node/Python apps by touching `tmp/restart.txt`. Block hidden dotfiles (`.env`, `.git`) in `.htaccess` and configure SPA fallback rewrites without hijacking `/api/` or existing static assets.

---

## 5. Vendor CLI Discipline & Safety Gate

- **Discover Flags Dynamically:** Run `<cli> --help` (for example `vercel deploy --help`, `wrangler --help`, `coolify --help`) or query official vendor MCP tools when present instead of relying on memorized CLI flags.
- **Human Confirmation Gate:** Always confirm explicitly with the user before triggering a production deployment, modifying production secrets, or running destructive database migrations.
