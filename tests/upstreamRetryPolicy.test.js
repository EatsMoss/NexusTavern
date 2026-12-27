import test from 'node:test';
import assert from 'node:assert/strict';
import { isUpstreamRequestBusy, parseRetryAfterSeconds, annotateUpstreamRequestBusy } from '../server/services/upstreamRetryPolicy.js';

test('active-request conflicts recognize explicit messages and structured codes', () => {
  for (const message of ['You already have a request in progress.', 'Another request is active.',
    'Previous generation is still running.', 'You have an active request.',
    'Only one concurrent request is allowed at a time.', 'You are currently processing a request.',
    'This token is already being used for another request.', 'Запрос уже выполняется.',
    'У вас уже есть запрос в процессе.']) {
    assert.equal(isUpstreamRequestBusy(new Error(message)), true, message);
  }
  assert.equal(isUpstreamRequestBusy({ bodyJson: { error: { code: 'request_already_in_progress' } } }), true);
  assert.equal(isUpstreamRequestBusy({ upstreamRequestBusy: true }), true);
});

test('ordinary authentication, quota, refusal and provider failures are not active-request conflicts', () => {
  for (const message of ['Invalid API key', 'Quota exceeded', 'Rate limit exceeded', 'Too many requests',
    'Service unavailable', 'Request failed', 'The request was already completed', 'Model refused the request']) {
    assert.equal(isUpstreamRequestBusy(new Error(message)), false, message);
  }
  assert.equal(isUpstreamRequestBusy({ httpStatus: 429 }), false);
  assert.equal(isUpstreamRequestBusy(null), false);
});

test('Retry-After supports seconds and HTTP dates without accepting invalid or past delays', () => {
  const now = Date.parse('2026-12-27T12:00:00Z');
  assert.equal(parseRetryAfterSeconds('45'), 45);
  assert.equal(parseRetryAfterSeconds('1.5'), 2);
  assert.equal(parseRetryAfterSeconds('Sun, 27 Dec 2026 12:00:45 GMT', now), 45);
  assert.equal(parseRetryAfterSeconds('Sun, 27 Dec 2026 11:00:00 GMT', now), 0);
  for (const value of ['', null, 'invalid']) assert.equal(parseRetryAfterSeconds(value), 0);
  const error = new Error('You already have a request in progress');
  assert.equal(annotateUpstreamRequestBusy(error, '45'), error);
  assert.equal(error.upstreamRequestBusy, true);
  assert.equal(error.retryAfterSeconds, 45);
  const ordinary = new Error('Quota exceeded');
  annotateUpstreamRequestBusy(ordinary, '45');
  assert.equal(ordinary.upstreamRequestBusy, undefined);
});