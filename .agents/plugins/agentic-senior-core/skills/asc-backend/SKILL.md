---
name: asc-backend
description: >
  Trigger this skill when working on: system design, REST or GraphQL APIs, SQL queries, caching, message queues, multi-tenancy, database indexing, transactions, migrations, or service resilience. Also trigger when the user says: "system design", "architecture", "design this API", "optimize query", "database transaction", "add retry logic", "add pagination", "rate limit", "outbox", "scaling", "handle errors", "desain sistem", "arsitektur", "kok lambat banget". Also trigger when editing files matching: `*.sql` or database migration files.
---

# Backend API, Database & Resilience (`asc-backend`)

Operational design baseline for APIs, relational databases, and network resilience. Apply controls pragmatically based on service SLA and operational scale.

---

## 1. The Core Backend Floor

Backend changes should satisfy these baseline invariants, scaled to project criticality:

1. **Structured Error Contracts (RFC 9457 Default):** Return RFC 9457 Problem Details (`application/problem+json`) on new APIs; on brownfield APIs, match the established structured error envelope rather than breaking existing clients on a single route.
2. **Bounded Reads:** Every list query or API endpoint must enforce pagination or explicit limits. Unbounded scans are forbidden.
3. **Idempotent Mutations:** Payment, billing, webhook, and retry-exposed public mutations must accept an `Idempotency-Key` header and return cached responses on repeat requests.
4. **ACID Transactions:** Any multi-table mutation or read-then-write sequence must run inside an explicit database transaction.
5. **No N+1 Queries:** Database queries inside loops are forbidden; use eager loading, joins, or batching (DataLoader).
6. **Precision Data Types:** Monetary amounts must use integer minor units (cents) or `NUMERIC(18, 4)`. Floating point (`FLOAT`/`DOUBLE`) for currency is banned.
7. **UTC Timestamps:** All dates and times must be stored in UTC (`TIMESTAMPTZ` or ISO-8601 strings).
8. **Reversible Migrations:** Schema changes require reversible `up`/`down` migrations; multi-replica zero-downtime deployments must use Expand-and-Contract.
9. **Zero-Hang Timeouts:** Every outbound network call must specify explicit connection and read timeouts.
10. **Jittered Backoff:** Retries must use exponential backoff with full jitter and limit attempts to safe idempotent methods.

---

## 2. Backend Pre-Flight Gate & Reference Library (BLOCKING)

> [!IMPORTANT]
> **Reference Path Resolution:**
> Reference files do NOT reside in the user workspace root. They are located adjacent to this `SKILL.md` file:
> `<skill_directory>/references/<file>.md`
> Prepend this skill's directory path when calling `read_file`.

Before modifying database schemas, writing API contracts, or writing retry logic, call `read_file` on the matching domain reference:

| Domain | Scope & Trigger | Mandatory Reference Path |
|---|---|---|
| **System Design** | Modular monolith vs services, caching/stampede, outbox/durable execution, multi-tenancy, load shedding, 6-step ADR | `references/system-design.md` |
| **API Design** | REST semantics, cursor pagination, RFC 9457 problem details, GraphQL DataLoader | `references/api.md` |
| **Database** | B-Tree indexing, N+1 prevention, row locking (`FOR UPDATE`), expand-and-contract migrations | `references/database.md` |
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

Before completing backend work:
1. Confirm constraints from the loaded `references/*.md` file were applied in contracts and schemas.
2. Verify query execution plan (`EXPLAIN ANALYZE`) for newly introduced SQL queries when a local or staging database is accessible; otherwise document it under `Not checked:`.
3. Verify all outbound network calls have timeout parameters.
4. Confirm migrations run cleanly in both `up` and `down` directions when a database runner is available.
