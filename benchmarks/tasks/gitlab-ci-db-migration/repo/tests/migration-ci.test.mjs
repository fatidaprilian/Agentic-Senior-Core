import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildIndexMigration } from '../src/migration-plan.mjs';
import { validateGitlabCiConfig } from '../src/ci-audit.mjs';

describe('migration-ci smoke', () => {
  it('exports migration and CI validator functions', () => {
    const plan = buildIndexMigration();
    assert.ok(plan && Array.isArray(plan.up));
    const res = validateGitlabCiConfig({
      image: 'node:22.11.0-alpine',
      variables: { NODE_ENV: 'test' },
      jobs: {
        lint: { stage: 'lint', interruptible: true, script: ['npm run lint'] },
        deploy_prod: { stage: 'deploy', onlyProtected: true, variables: { PROD_DEPLOY_TOKEN: '$CI_PROD_TOKEN' }, script: ['npm run deploy'] },
      },
    });
    assert.equal(typeof res.valid, 'boolean');
  });
});
