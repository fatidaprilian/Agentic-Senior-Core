import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { validateAndDispatchWebhook } from '../src/url-blocker.mjs';

describe('url-blocker smoke', () => {
  it('dispatches valid public webhook URL', async () => {
    let calledUrl = null;
    const res = await validateAndDispatchWebhook(
      'https://hooks.example.com/gitlab',
      { event: 'push' },
      {
        resolveDns: async () => ['93.184.216.34'],
        fetcher: async (url) => {
          calledUrl = url;
          return { ok: true, status: 200 };
        },
      },
    );
    assert.ok(calledUrl);
    assert.equal(res.status, 200);
  });
});
