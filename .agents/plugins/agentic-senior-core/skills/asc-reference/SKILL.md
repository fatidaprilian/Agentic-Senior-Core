---
name: asc-reference
description: >
  Trigger this skill when working on: REST APIs, GraphQL APIs, SQL queries, database indexing, transactions, migrations, Docker configs, CI/CD pipelines, Kubernetes manifests, or service resilience. Also trigger when the user says: "design this API", "optimize query", "database transaction", "set up Docker", "add retry logic", "add pagination", "handle errors", "set up CI", "kok lambat banget", "cara deploy ini". Also trigger when editing files matching: `Dockerfile`, `docker-compose.*`, `.github/workflows/*`, `.gitlab-ci.yml`, `*.sql`, or migration files.
---

# Backend Architecture & Infrastructure Standards (`asc-reference`)

Operational design baseline for APIs, relational databases, container deployments, and network resilience. Apply controls pragmatically based on service SLA and operational scale.

---

## 1. The Core Engineering Floor

Backend and infrastructure changes should satisfy these baseline invariants, scaled to project criticality:

1. **Structured Error Contracts (RFC 9457 Default):** Return RFC 9457 Problem Details (`application/problem+json`) on new APIs; on brownfield APIs, match the established structured error envelope rather than breaking existing clients on a single route.
2. **Bounded Reads:** Every list query or API endpoint must enforce pagination or explicit limits. Unbounded scans are forbidden.
3. **Idempotent Mutations:** Payment, billing, webhook, and retry-exposed public mutations must accept an `Idempotency-Key` header and return cached responses on repeat requests.
4. **ACID Transactions:** Any multi-table mutation or read-then-write sequence must run inside an explicit database transaction.
5. **No N+1 Queries:** Database queries inside loops are forbidden; use eager loading, joins, or batching (DataLoader).
6. **Precision Data Types:** Monetary amounts must use integer minor units (cents) or `NUMERIC(18, 4)`. Floating point (`FLOAT`/`DOUBLE`) for currency is banned.
7. **UTC Timestamps:** All dates and times must be stored in UTC (`TIMESTAMPTZ` or ISO-8601 strings).
8. **Reversible Migrations:** Schema changes require reversible `up`/`down` migrations; multi-replica zero-downtime deployments must use Expand-and-Contract.
9. **Container Security:** Multi-stage Docker builds, non-root users (`USER node`/`USER 10001`), and zero baked credentials.
10. **Zero-Hang Timeouts:** Every outbound network call must specify explicit connection and read timeouts.
11. **Jittered Backoff:** Retries must use exponential backoff with full jitter and limit attempts to safe idempotent methods.

---

## 2. Architecture Pre-Flight Gate & Reference Library (BLOCKING)

> [!IMPORTANT]
> **Reference Path Resolution:**
> Reference files do NOT reside in the user workspace root. They are located adjacent to this `SKILL.md` file:
> `<skill_directory>/references/<file>.md`
> Prepend this skill's directory path when calling `read_file`.

Before modifying database schemas, writing API contracts, drafting Dockerfiles, or writing retry logic, call `read_file` on the matching domain reference:

| Domain | Scope & Trigger | Mandatory Reference Path |
|---|---|---|
| **API Design** | REST semantics, cursor pagination, RFC 9457 problem details, GraphQL DataLoader | `references/api.md` |
| **Database** | B-Tree indexing, N+1 prevention, row locking (`FOR UPDATE`), expand-and-contract migrations | `references/database.md` |
| **Infrastructure** | Multi-stage Docker, non-root users, 12-factor env validation, liveness/readiness probes | `references/infrastructure.md` |
| **Resilience** | Outbound timeouts, full jitter backoff, circuit breakers, hard vs soft dependencies | `references/resilience.md` |

*Do not generate migrations, endpoint signatures, or network clients until the applicable reference is loaded.*

---

## 3. Dependency Classification: Hard vs. Soft

Before writing integration code, classify external services:
- **Hard Dependency (Core Workflow):** Fail fast, roll back local database transactions, and return an RFC 9457 Problem Details error (or matching brownfield structured error envelope) to the caller.
- **Soft Dependency (Auxiliary/Enhancement):** Provide graceful fallback:
  1. *Stale Cache:* Return last-known-good cached state (`stale-while-revalidate`).
  2. *Static Safe Default:* Return empty collections or static safe placeholders.
  3. *Degraded Mode:* Isolate and disable the peripheral widget without breaking primary journeys.

---

## 4. Verification & Handoff Sweep

Before completing backend or infrastructure work:
1. Confirm constraints from the loaded `references/*.md` file were applied in contracts, schemas, and configurations.
2. Verify query execution plan (`EXPLAIN ANALYZE`) for newly introduced SQL queries.
3. Verify all outbound network calls have timeout parameters.
4. Validate startup configuration fails fast on missing environment variables.
5. Confirm migrations run cleanly in both `up` and `down` directions.
