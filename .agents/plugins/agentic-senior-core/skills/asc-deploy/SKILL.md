---
name: asc-deploy
description: >
  Trigger this skill when working on: Docker containers, CI/CD pipelines, Kubernetes manifests, or deploying to Vercel, Cloudflare, Netlify, VPS, Coolify, or cPanel. Also trigger when the user says: "set up Docker", "set up CI", "deploy this", "cara deploy ini", "zero-downtime", "healthcheck". Also trigger on `Dockerfile`, `docker-compose.*`, `.github/workflows/*`, `.gitlab-ci.yml`, `vercel.json`, `wrangler.toml`, `netlify.toml`, `nixpacks.toml`, `.cpanel.yml`.
---

# Deployment, Containers & CI/CD (`asc-deploy`)

Operational baseline for deterministic builds, container hardening, CI/CD pipelines, and hosting targets (Serverless/Edge, VPS/Coolify, and Shared Hosting/cPanel).

---

## 1. The Core Deployment Floor

1. **Detect Target From Project Files First:** Inspect manifests and hosting descriptors (`vercel.json`, `wrangler.toml`, `netlify.toml`, `Dockerfile`, `docker-compose.*`, `nixpacks.toml`, `.cpanel.yml`, `.htaccess`, `k8s/`) before proposing build or release steps.
2. **Deterministic Builds & Pinned Base Images:** Install dependencies strictly from lockfiles (`npm ci`, `poetry install --no-root`, `cargo check --locked`) and pin container images by version or digest (never `:latest`).
3. **Zero Baked Secrets & Fail-Fast Boot:** Never bake `.env` files, SSH keys, or tokens into images or public roots (`public_html`). Validate required environment variables at startup so misconfigured deployments exit immediately.
4. **Non-Root Runtime & Minimal Attack Surface:** Use multi-stage Docker builds, run containers as `USER node` or `USER 10001`, and include `.dockerignore`.
5. **Health Probes & Graceful Shutdown:** Expose `/healthz` and `/readyz` (or platform `HEALTHCHECK` with realistic `start-period`), handle `SIGTERM`, and never map static host ports (`-p 80:80`) on PaaS rolling-update apps.
6. **Production Confirmation Gate:** Require explicit user confirmation and least-privilege credentials before running production deploys, mutating production env vars, or executing destructive migrations.

---

## 2. Deployment Pre-Flight Gate & Reference Library (BLOCKING)

> [!IMPORTANT]
> **Reference Path Resolution:**
> Reference files do NOT reside in the user workspace root. They are located adjacent to this `SKILL.md` file:
> `<skill_directory>/references/<file>.md`
> Prepend this skill's directory path when calling `read_file`.

Before drafting Dockerfiles, CI workflows, or hosting/deployment configurations, call `read_file` on the matching reference:

| Domain | Scope & Trigger | Mandatory Reference Path |
|---|---|---|
| **Containers & CI/CD** | Multi-stage Docker, non-root users, 12-factor env validation, liveness/readiness probes, GitHub/GitLab CI | `references/infrastructure.md` |
| **Hosting Targets** | Auto-detection, Vercel/Cloudflare/Netlify optimization, Coolify/VPS rolling updates, cPanel atomic releases | `references/deployment-targets.md` |

*Do not generate deployment configs, Dockerfiles, or CI pipelines until the applicable reference is loaded.*

---

## 3. Verification & Handoff Sweep

Before completing deployment or infrastructure work:
1. Confirm constraints from the loaded `references/*.md` file were applied (no baked secrets, non-root user, lockfile install, health probe).
2. Validate startup fails fast on missing environment variables.
3. Verify build outputs, `.dockerignore`/`.htaccess` exclusions, and rollback paths match the detected target class.
4. Inspect `<cli> --help` dynamically if invoking vendor CLIs rather than guessing flags from memory.
