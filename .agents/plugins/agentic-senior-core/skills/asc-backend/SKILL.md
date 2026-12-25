---
name: asc-backend
description: >
  Trigger this skill when working on: system design, REST/GraphQL APIs, SQL, caching, queues, multi-tenancy, indexing, transactions, migrations, service resilience, or schema/enum contracts. Also trigger when user says: "system design", "architecture", "design this API", "build this endpoint", "optimize query", "database transaction", "add retry logic", "add pagination", "rate limit", "outbox", "scaling", "handle errors", "schema drift", "desain sistem", "arsitektur", "bikin API", "bikin endpoint", "desain database", "query lambat", "migrasi db", "kok lambat banget". Also trigger on files: `*.sql`, `*.prisma`, `openapi.*`, or migration files.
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
11. **Schema & Enum Single Source of Truth:** Define API schemas, domain enums, and shared contract constants in one authoritative source (OpenAPI, Protobuf, Zod, Drizzle/Prisma), derive DTO types and validators from it, and catch contract drift via CI schema diffs or contract tests.

---

## 2. Backend Pre-Flight Gate & Reference Library

Reference paths below are relative to this skill's directory (`.../skills/asc-backend/`); prepend its folder path when calling `read_file`.

Before modifying database schemas, designing new API contracts, or adding retry/resilience logic, read the matching domain reference:

| Domain | Scope & Trigger | Mandatory Reference Path |
|---|---|---|
| **System Design** | Modular monolith vs services, caching/stampede, outbox/durable execution, multi-tenancy, load shedding, 6-step ADR | `references/system-design.md` |
| **API Design** | REST semantics, cursor pagination, RFC 9457 problem details, GraphQL DataLoader | `references/api.md` |
| **Database** | B-Tree indexing, N+1 prevention, row locking (`FOR UPDATE`), expand-and-contract migrations | `references/database.md` |
| **Resilience** | Outbound timeouts, full jitter backoff, circuit breakers, hard vs soft dependencies | `references/resilience.md` |

Load the applicable reference before generating migrations, endpoint signatures, or network clients.

### Pre-Implementation Contract

Before writing code for any non-trivial endpoint, mutation, or data-access flow, lock this 5-point contract first:

1. **DTO & Schema Source:** Declare the authoritative schema/validator (OpenAPI, Zod, Prisma/Drizzle, Pydantic, Go struct) and separate request/response DTOs.
2. **Authz & Tenant Ownership:** Define the explicit principal-to-resource/tenant ownership check (never rely on authentication alone).
3. **Transaction & Query Boundary:** Specify explicit `BEGIN/COMMIT`, row locking (`FOR UPDATE`), bounded read limits/pagination, and N+1 prevention.
4. **Config, Error & Dependency Policy:** Name environment/config keys (zero hardcoded values or dummy IDs), hard vs. soft dependency handling, and RFC 9457 / brownfield error mapping.
5. **Failing Test First:** Define or write at least one failing happy-path and one failure-mode contract/integration test before implementation so hardcoded shortcuts fail immediately.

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
5. Confirm zero hardcoded dummy IDs, static mock arrays, or untagged fallback stubs remain in production route, controller, or service paths.
