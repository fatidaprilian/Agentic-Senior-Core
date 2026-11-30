# Clean Code, Complexity Thresholds & Architectural Smells

Maintainability and structural hygiene standards grounded in SonarSource Cognitive Complexity (Rule S3776), Martin Fowler's refactoring catalog, and Clean Architecture dependency boundaries. Note that SonarSource's default threshold of 15 serves as a review trigger rather than an empirically validated universal cutoff (Muñoz Barón et al., 2020, ESEM).

---

## 1. Complexity & Signature Review Thresholds

| Metric | Target / Severity | Required Remediation When Exceeded |
|---|---|---|
| **Cognitive Complexity** | <= 15 (Review Trigger) | Inspect for extracted helpers, guard clauses, or lookup tables; do not force-split cohesive parsers or state machines just to drop the score. |
| **Nesting Depth** | <= 3 levels (Blocking) | Flatten nested `if`/`try`/`for` blocks using early returns (`return` / `continue` / `throw`) at failure paths first. |
| **Function Parameters** | <= 3 positional (Suggestion) | Prefer an explicit Parameter Object or options struct when 4+ related arguments reduce call-site clarity. |
| **Boolean Mode Flags** | Avoid switching flags (Suggestion) | Replace boolean flags that split internal execution paths (`save(data, true)`) with distinct named functions (`createRecord`, `updateRecord`). |
| **Algorithmic Scaling** | < O(n^2) on unbounded lists (Blocking) | Never nest linear scans inside loops over unbounded collections; pre-index into a hash map or set (`O(1)` lookup) or push joins to the database. |

### Complexity & Lookup Example

```typescript
// Incorrect: deep nesting (> 3 levels) + O(n^2) inner scan
function enrichOrders(orders: Order[], users: User[]) {
  const out = [];
  for (const order of orders) {
    if (order) {
      if (order.active) {
        const owner = users.find((u) => u.id === order.userId);
        if (owner) {
          out.push({ id: order.id, ownerName: owner.name });
        }
      }
    }
  }
  return out;
}

// Correct: guard clauses (nesting <= 2) + O(1) Map lookup
function enrichOrders(orders: Order[], users: User[]) {
  const userById = new Map(users.map((u) => [u.id, u]));
  const out = [];
  for (const order of orders) {
    if (!order?.active) continue;
    const owner = userById.get(order.userId);
    if (owner) out.push({ id: order.id, ownerName: owner.name });
  }
  return out;
}
```

---

## 2. Design Smells Audit Checklist

Flag and remediate these structural smells when reviewing new or modified code:

1. **God Service / God Module:** A single unit combining transport parsing, business logic, SQL/persistence queries, and external notifications. Split into distinct protocol translation, domain service, and persistence repository boundaries.
2. **Feature Envy:** A method inspecting and mutating multiple properties of another object rather than delegating behavior to the owning domain type.
3. **Primitive Obsession:** Passing raw strings or floating-point numbers across domains for constrained concepts (currency amounts, email addresses, identifiers, state machines). Use integer minor units or fixed decimal types for currency and validated domain types or enums for bounded states.
4. **Dead Code & Orphaned Exports:** Flag unreachable branches, unused imports, commented-out code blocks, unreferenced helper functions, and retired feature flags. Delete unused code rather than leaving historical remnants.
5. **Rule of Three Duplication:** Allow up to two similar blocks to avoid premature wrong abstractions; mandate consolidation into a pure, stateless shared helper once three or more clones appear (`asc dedup` / `jscpd`).
6. **Scattered Flow / Action at a Distance:** Primary business flow fragmented across thin pass-through wrappers (`Controller -> Service -> Manager -> Helper -> Mapper`), generic names (`processData`, `handleRecord`), interleaved I/O and domain policy, or hidden framework magic (implicit ORM interceptors, mutating middleware, chained reactive effects). Consolidate orchestration into one readable `load -> decide -> persist` entry point (<= 2 hops to pure domain rules) and make side effects explicit.

---

## 3. Dependency Direction & Acyclic Boundaries

Enforce inward-pointing dependencies across modular monoliths and services:

```
[ Transport / UI ] ──▶ [ Application / Service ] ──▶ [ Domain Core ]
                                  ▲
                                  │
                        [ Persistence / I/O ]
```

- **Zero Upward Coupling:** Domain logic and shared utilities must never import HTTP controllers, UI components, or request context objects.
- **Zero Circular Imports:** Two modules must never depend on each other directly or transitively. Extract shared contracts into a dedicated interface or schema module to break cycles.
- **Functional Core, Imperative Shell:** Keep business rules and state transitions as pure domain functions taking explicit inputs and returning explicit decisions; keep DB/network I/O in the thin application shell (`load -> decide -> persist`).
- **No Premature Over-Engineering (YAGNI):** Reject speculative interfaces, generic factories, or multi-layer wrappers introduced for a single concrete implementation with no active second consumer.
