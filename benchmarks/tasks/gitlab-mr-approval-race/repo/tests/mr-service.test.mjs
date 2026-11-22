import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  approveMergeRequest,
  getMrHeadPipeline,
  listMergeRequestsWithReviewers,
} from '../src/mr-service.mjs';

describe('mr-service smoke', () => {
  it('exports service functions', () => {
    assert.equal(typeof approveMergeRequest, 'function');
    assert.equal(typeof getMrHeadPipeline, 'function');
    assert.equal(typeof listMergeRequestsWithReviewers, 'function');
  });
});
