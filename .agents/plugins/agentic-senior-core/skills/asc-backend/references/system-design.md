# System Design & Distributed Architecture

Operational architecture baseline grounded in empirical production studies (`Prime Video 2023`, `Google The Tail at Scale & SRE`, `AWS Builders' Library`, `Meta Memcache`, `Kleppmann DDIA`, `PostgreSQL 17/18 + PgBouncer`, `Kafka KRaft`, and `OpenTelemetry W3C Trace Context`).

---

## 1. Modular Monolith Default & Service-Extraction Criteria

Default to a **Modular Monolith** with strict internal package boundaries (modules communicate through explicit service contracts, never direct cross-module table queries).

- **Empirical Basis:** Amazon Prime Video's VQA service (2023) cut infrastructure cost by **90%** and removed Step Functions transition bottlenecks by moving a distributed serverless pipeline (`Lambda` + `Step Functions` + `S3` hops) back into a unified single-process deployment.
- **Extraction Gate:** Split a service out of the monolith only when at least one concrete pressure holds:
  1. **Extreme Resource Divergence:** Heavy GPU/video/ML batch workers starving low-latency CRUD request pools.
  2. **Blast-Radius / Compliance Isolation:** Regulated workloads (PCI/PII vaults) requiring separate network and IAM boundaries.
  3. **Organizational Scaling:** Independent deployment cadences needed by distinct teams owning clear bounded contexts.

---

## 2. Tail Latency, Fan-Out & Bounded Work

In distributed fan-out, tail spikes dominate user-perceived latency ($1 - 0.99^{1000} \approx 99.99\%$ chance of hitting a $p_{99}$ slow node across 1,000 sub-requests; Dean & Barroso, *CACM* 2013).

- **Bounded Queues Only:** Unbounded in-memory queues hide overload until OOM crashes and force workers to process requests users already abandoned. Reject excess work early.
- **Deadline Propagation:** Forward remaining time budgets across HTTP/RPC hops (`AbortSignal`, `context.Context`). Cancel downstream work immediately once upstream deadlines expire.
- **Hedged Reads (High Fan-Out Only):** For read-only idempotent fan-out across replicas, dispatch a lower-priority secondary hedged request after a $p_{95}$ delay threshold (Google Bigtable benchmark cut $p_{99.9}$ from `1,800 ms` to `74 ms` at `+2%` request volume). Never hedge mutating writes.

---

## 3. Overload Defense, Avoiding Fallback & Constant Work

1. **SLI, SLO & Error Budgets (Google SRE):** Define measurable SLIs (success ratio, $p_{95}$/$p_{99}$ latency) and SLOs (e.g., `99.9%` over 30 days). Freeze risky releases when error budgets exhaust.
2. **Edge Load Shedding & Retry Budgets:** Shed excess requests early at the gateway (`429 Too Many Requests` / `503 Service Unavailable`) based on concurrency, queue depth, or DB pool saturation. Drop low-priority work (telemetry, exports, analytics) before core user flows, and cap client retries via retry budgets.
3. **Avoid Unexercised Backend Fallbacks (*AWS Builders' Library — Gabrielson*):** Rarely tested fallback code paths often break under live failover load and cause secondary outages. Invest in primary-path reliability, identical-replica failover, or dropping non-critical UI widgets instead of running unexercised alternate backend query engines.
4. **Constant Work & Cell Isolation (*AWS Builders' Library — MacCárthaigh*):** Keep control-plane health/config processing constant regardless of failure counts so error storms do not overload coordination planes. At multi-region or high tenant scale, partition traffic into independent fixed-size **cells** to cap blast radius.

---

## 4. Data Consistency, Dual-Write Safety, Durable Execution & Fencing

### 4.1 Concurrency Ladder (Lowest Mechanism First)
1. **Unique Constraints & Optimistic Concurrency Control (OCC):** Use `UNIQUE` constraints or `UPDATE ... SET version = version + 1 WHERE id = ? AND version = ?` before reaching for locks.
2. **Database Pessimistic Row Locking:** Use `SELECT ... FOR UPDATE` inside short ACID transactions when row contention on a single primary DB causes frequent OCC retries.
3. **Distributed Locks Only With Fencing Tokens (Kleppmann):** Lease-based locks alone fail under GC pauses or OS stalls. Whenever distributed mutual exclusion is mandatory (singleton schedulers, leader locks), issue a strictly increasing monotonic **fencing token** and reject writes at the storage layer whose token is `<=` the highest applied token.

### 4.2 Dual-Write Safety & Durable Execution
- **Never Dual-Write Unatomically:** Never update a database and publish to a broker (`Kafka`, `RabbitMQ`) in separate uncoordinated calls; crashes in between drop events or emit phantom events.
- **Transactional Outbox + Kafka KRaft:** Write business state and an `outbox_events` row in the **same local DB transaction**, relay via CDC (e.g., Debezium) or a bounded poller into a KRaft-mode broker (ZooKeeper-free since Kafka 4.0), and enforce **idempotent consumers** (dedup key / version check) plus a **Dead-Letter Queue (DLQ)** for poison messages.
- **Durable Execution:** For multi-day or multi-step external workflows (payments, provisioning, AI tool pipelines), prefer durable execution engines (`Temporal`, `Restate`, or Postgres-backed durable job queues) over hand-rolled state tables and brittle distributed Sagas.

---

## 5. Caching & Stampede Prevention

- **Cache-Aside Default:** Read cache (`Valkey` or Redis) first, compute from DB on miss, write back with an explicit **staleness budget** and jittered TTL (`baseTtl + randomJitter`). Treat cache strictly as an optimization; the DB remains the system of record.
- **Stop Thundering Herds (*Meta Memcache NSDI 2013*):** Prevent simultaneous hot-key misses from overwhelming the DB using **singleflight** (in-process promise/flight coalescing), cache **lease tokens**, or **probabilistic early expiration (XFetch)** on expensive hot keys.
- **Coordinated Invalidation:** Invalidate via CDC/outbox streams or short bounded TTLs rather than fire-and-forget delete calls scattered across handlers.

---

## 6. Multi-Tenancy, Pooling & Adaptive Rate Limiting

| Trade-Off Vector | Shared Schema + RLS (Default SaaS) | Schema-per-Tenant | Database-per-Tenant |
|---|---|---|---|
| **Catalog Scaling** | Stable to millions of tenants | Degrades above `~1,000–2,000` schemas (`pg_class` bloat) | Bounded by connection/memory quota |
| **Connection Pooling** | High efficiency with PgBouncer | Complex (`search_path` switching) | Separate pools per DB |
| **Schema Migrations** | Single atomic DDL execution | Sequential across `N` schemas | Orchestrated across `N` DBs |
| **Noisy-Neighbor Isolation** | Requires app rate limits + DB timeouts | Index-level separation, shared compute | Strong compute/storage isolation |

- **PostgreSQL 17/18 + PgBouncer Transaction Pooling:** Configure `pool_mode = transaction` with `max_prepared_statements > 0` so pooled clients keep query-plan caching without cross-session state leaks.
- **RLS Session Hygiene Trap:** When using PostgreSQL Row-Level Security (`RLS`) behind transaction-mode pooling, **always** bind tenant context with **`SET LOCAL app.tenant_id = ...`** inside an explicit transaction block plus `SET LOCAL statement_timeout = ...`. Session-wide `SET` leaks tenant context across pooled requests.
- **Adaptive Rate Limiting:** Enforce **token bucket** limits (`Valkey`/Redis) ahead of the database so runaway tenant workloads shed with `429` before exhausting DB connection pools.

---

## 7. Observability, AI Workload Bounds & Scale Tiers

- **W3C Trace Context (OpenTelemetry):** Propagate `traceparent` and `tracestate` headers across HTTP, gRPC, and async queue/Kafka message headers so producer-to-consumer traces remain connected. Include `request_id` and `tenant_id` in structured logs without PII/secrets.
- **AI / LLM System Boundaries:** Enforce **per-tenant token-rate budgets** (tokens/min + concurrency caps) alongside request-rate limits, explicit streaming idle timeouts, prompt-cache-friendly stable prefixes, and bounded fallback routing.

| Scale Tier | Typical Profile | Default Stack Choices | Defer (`YAGNI System Design`) |
|---|---|---|---|
| **Tier 1: Solo / MVP** | `< 100 RPS`, 1 DB | Modular Monolith, 1 PostgreSQL, in-process cache / single Valkey, DB-backed worker queue | Microservices, Kafka cluster, Kubernetes multi-region, sharding, cell architecture |
| **Tier 2: Growth** | `100–5,000 RPS` | Modular Monolith + PgBouncer, read replica, Valkey rate limiter + singleflight, Transactional Outbox, SLO + load shedding | Full service mesh, manual DB sharding, active-active multi-region writes |
| **Tier 3: High-Scale** | `> 5,000 RPS` / strict SLA | Extracted bottleneck services, DB partitioning/sharding, Cell-Based Architecture, Kafka KRaft + CDC, fencing tokens, hedged reads | — |

### 6-Step Lightweight ADR (Required Before Non-Trivial Architecture Changes)
1. **Requirements & Non-Goals:** Core capabilities and explicit exclusions.
2. **Scale & SLA Envelope:** Estimated read:write RPS, data growth rate, latency ($p_{95}$/$p_{99}$), and SLO target.
3. **Data Ownership & Consistency:** System of record, sync vs Outbox/async boundaries, concurrency/idempotency strategy.
4. **Failure Modes, SPOF & Blast Radius:** Impact when DB/cache/vendor slows or stops; hard vs soft classification; load shedding.
5. **Rejected Alternatives & Trade-offs:** Why heavier topologies (microservices, Kafka, sharding) were deferred.
6. **Upgrade Trigger:** Concrete measurable metric that triggers moving to the next scale tier.
