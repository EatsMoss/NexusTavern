import assert from 'node:assert/strict';
import test from 'node:test';
import {
  maskUrlSecrets,
  sanitizePayloadForLog,
  recordConsoleLog,
  updateConsoleLog,
  clearConsoleLogs,
  getConsoleLogsSnapshot,
  subscribeConsoleLogs,
} from '../server/services/consoleLogger.js';
import { redactSecretsForLog } from '../src/core/security/logSecrets.js';
import { formatEntryForClipboard } from '../src/ui/organisms/ConsoleDrawer/consoleFormatters.js';
import { httpErrorHandler } from '../server/utils/httpErrorHandler.js';

const SECRET = 'synthetic-pairing-secret-0123456789';

function assertNoSecret(value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value);
  assert.ok(!text.includes(SECRET), 'The synthetic credential must not reach logs');
  assert.ok(!text.includes('0123456789'), 'Do not expose a credential suffix');
  assert.match(text, /\[REDACTED\]/);
}

test('URL log masking covers media auth, pairing fragments, duplicate and encoded names', () => {
  for (const name of ['auth', 'AUTH', '%61uth', 'bbkey', 'api_key', 'token', 'X-BB-Auth', 'masterKeyHex']) {
    const raw = `https://example.test/file?view=full&${name}=${SECRET}&${name}=${SECRET}#bbkey=${SECRET}`;
    const masked = maskUrlSecrets(raw);
    assertNoSecret(masked);
    assert.ok(masked.includes('view=full'));
    assert.equal(redactSecretsForLog(masked), masked, 'Masking must be idempotent');
  }
  assertNoSecret(maskUrlSecrets(`/user-data/file?auth=${SECRET}&broken=%ZZ&token=%E0%A4%A#bbkey=${SECRET}`));
  assertNoSecret(maskUrlSecrets(`<img src="/user-data/file?view=full&amp;auth=${SECRET}">`));
  assertNoSecret(maskUrlSecrets(`https://user:${SECRET}@example.test/path`));
});

test('log payloads mask nested headers, structured fields, arrays and labelled errors without mutation', () => {
  const payload = {
    headers: { 'X-BB-Auth': SECRET, Authorization: `Bearer ${SECRET}`, 'x-api-key': SECRET },
    masterKeyHex: SECRET,
    pairing_key: [SECRET, { nested: SECRET }],
    auth: { value: SECRET },
    cookie: SECRET,
    nested: [{ url: `/api/media?auth=${SECRET}`, message: `X-BB-Auth: ${SECRET}` }],
    error: new Error(`Failed to fetch /api/media?auth=${SECRET}`),
    errorBody: JSON.stringify({ bbkey: SECRET, headers: { 'X-BB-Auth': SECRET } }),
    ordinary: 'Hello roleplay',
    count: 7,
    media: `data:image/png;base64,${'A'.repeat(600)}`,
  };
  const clean = sanitizePayloadForLog(payload);
  assertNoSecret(clean);
  assert.equal(payload.headers['X-BB-Auth'], SECRET);
  assert.equal(payload.masterKeyHex, SECRET);
  assert.equal(clean.ordinary, payload.ordinary);
  assert.equal(clean.count, 7);
  assert.match(clean.media, /<base64 image\/png/);
  assert.equal(clean.error.name, 'Error');
  assert.ok(clean.error.stack.includes('Failed to fetch'));
  assert.equal(JSON.parse(clean.errorBody).bbkey, '[REDACTED]');
  assertNoSecret(redactSecretsForLog(`Authorization: Bearer ${SECRET}\nBasic ${SECRET}\npassword="${SECRET}"`));
});

test('record/update mask all displayed fields before terminal, snapshot, SSE and clipboard output', (t) => {
  clearConsoleLogs();
  t.after(clearConsoleLogs);
  const output = [];
  const events = [];
  t.mock.method(console, 'log', (...args) => output.push(args.join(' ')));
  t.mock.method(console, 'error', (...args) => output.push(args.join(' ')));
  const unsubscribe = subscribeConsoleLogs((event) => events.push(event));
  t.after(unsubscribe);
  for (const category of ['system', 'error', 'prompt', 'output']) {
    const label = `Open /user-data/file?auth=${SECRET}#bbkey=${SECRET}`;
    const entry = recordConsoleLog({
      category, scope: label, title: label, summary: label,
      badges: [{ label, tone: `auth=${SECRET}` }],
      details: { endpoint: label, response: label, messages: [{ content: label }], errorBody: { 'X-BB-Auth': SECRET } },
    });
    const updated = updateConsoleLog(entry.id, {
      title: `bbkey=${SECRET}`, summary: label,
      badges: [{ label }], detailsPatch: { masterKeyHex: SECRET, response: label },
    });
    assertNoSecret(entry);
    assertNoSecret(updated);
    assertNoSecret(formatEntryForClipboard(updated));
  }
  assertNoSecret(output.join('\n'));
  assertNoSecret(events);
  assert.equal(events.length, 8);
  assertNoSecret(getConsoleLogsSnapshot());
});

test('unhandled HTTP errors do not delegate raw URL credentials to Express terminal output', (t) => {
  clearConsoleLogs();
  t.after(clearConsoleLogs);
  const output = [];
  t.mock.method(console, 'error', (...args) => output.push(args.join(' ')));
  const err = Object.assign(new Error(`/api/file?auth=${SECRET}`), { status: 400 });
  let code;
  let body;
  httpErrorHandler(err, {}, {
    status(value) { code = value; return this; },
    json(value) { body = value; },
  }, () => assert.fail('Do not use the raw default error handler'));
  assert.equal(code, 400);
  assert.deepEqual(body, { ok: false, code: 'INVALID_REQUEST', error: 'Invalid request. Check the supplied fields.' });
  assertNoSecret(output.join('\n'));
  assertNoSecret(getConsoleLogsSnapshot());
  let destroyed = false;
  httpErrorHandler(err, {}, { headersSent: true, destroy() { destroyed = true; } }, () => assert.fail('Do not delegate to the HTML fallback'));
  assert.equal(destroyed, true);
  assert.equal(err.status, 400);
  assert.ok(err.message.includes(SECRET), 'The original error is not mutated');
});