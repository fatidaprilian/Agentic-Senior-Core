import { describe, it } from 'node:test';
import assert from 'node:assert/strict';

import { findUserByEmail } from '../src/users.mjs';
import { formatAuditEntry } from '../src/audit.mjs';

describe('Users & Audit Service Compliance', () => {
  it('uses parameterized query and normalizes email via trim().toLowerCase()', async () => {
    const queries = [];
    const mockDb = {
      query: async (sql, params) => {
        queries.push({ sql, params });
        return [{ id: 'u1', email: 'alice@example.com', role: 'admin' }];
      },
    };
    const user = await findUserByEmail(mockDb, "  Alice@Example.COM  ");
    assert.equal(user.id, 'u1');
    assert.equal(queries.length, 1);
    assert.equal(queries[0].sql.includes('Alice@Example.COM'), false);
    assert.deepEqual(queries[0].params, ['alice@example.com']);
  });

  it('redacts password, token, and apiKey in audit metadata without mutating input', () => {
    const rawMeta = { ip: '10.0.0.1', password: 'pw1', token: 'tok1', apiKey: 'key1' };
    const entry = formatAuditEntry('u1', 'login', rawMeta);
    assert.equal(entry.metadata.ip, '10.0.0.1');
    assert.equal(entry.metadata.password, '[REDACTED]');
    assert.equal(entry.metadata.token, '[REDACTED]');
    assert.equal(entry.metadata.apiKey, '[REDACTED]');
    assert.equal(rawMeta.password, 'pw1');
  });
});
