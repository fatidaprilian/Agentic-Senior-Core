import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';

const currentFilePath = fileURLToPath(import.meta.url);
const repositoryRoot = path.resolve(path.dirname(currentFilePath), '..');

describe('Polyglot Security Patterns', () => {
  it('loads known-security-patterns.json with valid schema and language tags', async () => {
    const filePath = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'hooks', 'lib', 'known-security-patterns.json');
    const raw = await fs.readFile(filePath, 'utf8');
    const data = JSON.parse(raw);

    assert.ok(Array.isArray(data.patterns), 'patterns must be an array');
    assert.ok(data.patterns.length >= 10, 'must have at least 10 security patterns');

    const expectedLangs = ['js', 'py', 'go', 'rs', 'universal', 'vue', 'svelte'];
    for (const p of data.patterns) {
      assert.ok(p.id, 'Pattern must have id');
      assert.ok(p.regex, 'Pattern must have regex');
      assert.ok(p.message, 'Pattern must have message');
      assert.ok(Array.isArray(p.languages), `Pattern ${p.id} must have languages array`);
      for (const lang of p.languages) {
        assert.ok(expectedLangs.includes(lang) || ['ts', 'jsx', 'tsx', 'mjs', 'cjs'].includes(lang), `Pattern ${p.id} has valid language: ${lang}`);
      }
    }

    const byId = Object.fromEntries(data.patterns.map((pattern) => [pattern.id, new RegExp(pattern.regex, 'i')]));
    assert.ok(byId['timing-unsafe-compare'].test('password === inputPassword'));
    assert.ok(byId['timing-unsafe-compare'].test('clientSecret !== expectedSecret'));
    assert.ok(byId['timing-unsafe-compare'].test('apiKey === headerKey'));
    assert.ok(byId['timing-unsafe-compare'].test('auth_token == reqToken'));
    assert.ok(byId['timing-unsafe-compare'].test('hmac === expectedHmac'));
    assert.equal(byId['timing-unsafe-compare'].test("e.key === 'Escape'"), false);
    assert.equal(byId['timing-unsafe-compare'].test('cacheKey === targetKey'), false);
    assert.equal(byId['timing-unsafe-compare'].test('pendingNudgeKey === targetKey'), false);
    assert.equal(byId['timing-unsafe-compare'].test('tokenCount === 0'), false);
    assert.ok(byId['potential-ssrf'], 'must detect user-controlled outbound requests');
    assert.ok(byId['potential-log-injection'], 'must detect direct user-controlled log values');
    assert.ok(byId['xss-dangerous-html'].test('<div dangerouslySetInnerHTML={{ __html: html }} />'));
    assert.equal(byId['xss-dangerous-html'].test('<div>{safeText}</div>'), false);
    assert.ok(byId['js-eval-dynamic-code'].test('eval(userInput);'));
    assert.ok(byId['js-sql-template-interpolation'].test('db.query(`SELECT * FROM users WHERE id = ${id}`);'));
    assert.equal(byId['js-sql-template-interpolation'].test('db.query("SELECT * FROM users WHERE id = $1", [id]);'), false);
    assert.ok(byId['js-exec-template-interpolation'].test('execSync(`rm ${target}`);'));
    assert.ok(byId['py-sql-fstring-interpolation'].test('cursor.execute(f"SELECT * FROM users WHERE id = {uid}")'));
    assert.equal(byId['py-sql-fstring-interpolation'].test('cursor.execute("SELECT * FROM users WHERE id = %s", (uid,))'), false);
  });

  it('loads known-stub-patterns.json with valid schema and regexes', async () => {
    const filePath = path.join(repositoryRoot, '.agents', 'plugins', 'agentic-senior-core', 'hooks', 'lib', 'known-stub-patterns.json');
    const raw = await fs.readFile(filePath, 'utf8');
    const data = JSON.parse(raw);

    assert.ok(Array.isArray(data.patterns), 'patterns must be an array');
    assert.ok(data.patterns.length >= 3, 'must have at least 3 stub patterns');

    for (const p of data.patterns) {
      assert.ok(p.id, 'Pattern must have id');
      assert.ok(p.regex, 'Pattern must have regex');
      assert.ok(p.message, 'Pattern must have message');
      assert.ok(Array.isArray(p.languages), `Pattern ${p.id} must have languages array`);
      // Test regex validity
      assert.doesNotThrow(() => new RegExp(p.regex, 'im'), `Pattern ${p.id} has valid regex`);
    }

    const stubPattern = new RegExp(data.patterns.find(p => p.id === 'asc-stub-untracked').regex, 'im');
    assert.ok(stubPattern.test('// ASC-' + 'STUB: incomplete code'));
    assert.strictEqual(stubPattern.test('// ASC-STUB: incomplete code [ASC-DEBT-001]'), false);
  });
});
