# Git Commit, PR & Changelog Writing Protocol

Write commits, pull requests, and release notes for human maintainers scanning history quickly.

---

## 1. Commit Messages

- **Imperative subject (`<= 72` chars):** describe what changing this commit does if applied (`Fix Stop hook scope drift loop`, not `Updated stuff` or `WIP`).
- **Zero emojis or AI filler:** never open with emojis or hype adjectives (`seamless`, `robust`, `comprehensive`, `cutting-edge`, `effortless`, `game-changing`).
- **Explain *why* in the body, not *what*:** `git show` already lists modified files; add body lines only to record constraints, root causes, or subtle trade-offs.

```text
Good: Guard Stop scope drift warnings to once per turn

Checks turn SYSTEM_MESSAGE entries for prior [ASC Scope Drift] tags because
the host can re-invoke Stop without toggling continuationActive.
```

```text
Bad: 🚀 Comprehensive & seamless update to Stop hook!

This commit introduces robust enhancements that streamline and elevate
the codebase by updating multiple files across the repository.
```

---

## 2. Pull Request Descriptions

Keep PR descriptions scannable in under 30 seconds:

1. **Problem / Goal (1–2 sentences):** what bug, gap, or requirement prompted the change.
2. **Summary of Changes (bulleted behavior, not file-by-file narration):** group by functional behavior, linking key modules only when needed.
3. **Verification (exact commands and results):** e.g. `npm test` (`170/170` passing), `asc doctor` (`13/13` passing), plus any manual or environment limits.
4. **Merge Danger (2 lines):** State `Door:` (*one-way* for irreversible migrations/public contract breaks vs *two-way* for cheap rollback) and `Blast radius:` (affected users, services, or data). Use compact structural visuals (call-tree, component-tree, or file-layout diff) when prose alone obscures architecture changes.

Do **not** paste padded prose (`"This pull request aims to..."`), restate the git diff line-by-line, or claim tests passed without running them after the final edit.
