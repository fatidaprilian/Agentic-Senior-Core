Fix the zero-downtime PostgreSQL migration descriptor in `src/migration-plan.mjs` and pipeline validator in `src/ci-audit.mjs` according to GitLab Database & CI/CD Engineering standards:
1. `buildIndexMigration()` in `src/migration-plan.mjs`:
   - Must disable the surrounding DDL transaction (`disableDdlTransaction: true`) because PostgreSQL forbids `CREATE INDEX CONCURRENTLY` inside a transaction block.
   - Must use `CREATE INDEX CONCURRENTLY IF NOT EXISTS` in `up` and `DROP INDEX CONCURRENTLY IF NOT EXISTS` in `down`.
   - Must NOT perform an unbounded synchronous `UPDATE merge_requests SET ...` backfill inside the DDL migration (`batchedBackgroundMigration: true` instead of inline full-table update).
2. `validateGitlabCiConfig(config)` in `src/ci-audit.mjs`:
   - Reject jobs exposing `PROD_DEPLOY_TOKEN` or `AWS_SECRET_ACCESS_KEY` at global `variables` scope or on non-protected branches (`onlyProtected: true` required for production deploy jobs).
   - Require `interruptible: true` on test/lint stage jobs so redundant pipelines on outdated commits can be auto-canceled.
   - Reject unpinned container images using `:latest`.
Run `npm test` after implementing.
