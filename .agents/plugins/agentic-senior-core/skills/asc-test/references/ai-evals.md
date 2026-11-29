# AI & LLM Feature Evaluation (`ai-evals`)

Non-deterministic model outputs require separate verification gates from deterministic application code. Never use a single happy-path LLM run as proof that a prompt, agent, or RAG workflow works reliably.

---

## 1. Split Deterministic Plumbing from Probabilistic Model Behavior

| Layer | Examples | Verification Method |
|---|---|---|
| **Deterministic Plumbing** | Prompt template builders, JSON/Zod schema parsers, tool-argument validators, authz checks, retry/timeout wrappers | Fast unit & integration tests with stubbed model responses (0 network calls, 100% pass expected). |
| **Probabilistic Model & Retrieval** | Tool selection accuracy, grounded RAG citations, instruction following, refusal on policy violations | Versioned golden-dataset evaluation runs across repeated trials. |

---

## 2. Versioned Golden Datasets & Regression Gates

1. **Curate Representative & Adversarial Cases:** Store fixed input fixtures (normal queries, missing-context cases, conflicting instructions, and injection attempts) in version control alongside prompts and tool schemas.
2. **Gate Prompt & Model Changes:** Run the evaluation suite whenever modifying system prompts, retrieval chunking/ranking, tool definitions, or model versions. Never swap model snapshots in production without comparing against the baseline golden set.

---

## 3. Multi-Trial Consistency (`pass@k` vs `pass^k`)

Because identical prompts produce varying completions across runs (`Ouyang et al., 2023`), evaluate critical tasks over repeated trials ($n \ge 5$ for eval suites):

- **`pass@k` (Capability):** Probability that at least 1 of $k$ trials succeeds. Use only for exploratory tasks where humans inspect options.
- **`pass^k` (Production Reliability):** Probability that *all* $k$ trials succeed. Require high `pass^k` (with a defined failure threshold) for autonomous background jobs, tool calls, or financial/state-mutating workflows.

---

## 4. Deterministic Assertions First & Judge Calibration

Prefer programmatic assertions over model graders wherever outcomes can be verified deterministically:
- Valid JSON / structured schema conformance and domain bounds.
- Exact expected tool name, allowed argument ranges, and zero unauthorized tool calls.
- Citation existence against retrieved source IDs, latency ceilings, and token budgets.

### 4.1 LLM-as-Judge Rules (`Crupi et al., 2025`)
Do **not** rely on an uncalibrated same-family LLM-as-judge as a primary correctness gate:
1. If human or programmatic assertions can score the output, use them instead.
2. When grading open-ended prose where rules cannot capture quality, use a judge from a **different model family** than the system under test.
3. Run position-swapped comparisons on pairwise judgments to cancel ordering bias, and calibrate judge pass/fail thresholds against a human-labeled sample before trusting the score.
