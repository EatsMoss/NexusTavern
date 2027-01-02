import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = readFileSync(new URL('../src/features/chat/useChatStreaming.js', import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const stopStart = source.indexOf('const stopGeneration = useCallback(');
const stopEnd = source.indexOf('\n\n  const respondImageReview', stopStart);
assert.ok(stopStart >= 0 && stopEnd > stopStart);
const stopSource = source.slice(stopStart, stopEnd);

function createStop(requestId, stopApiHubGeneration) {
  const controller = new AbortController();
  const refs = {
    reviewRef: { current: {} },
    lastStoppedAtMsRef: { current: 0 },
    genStallTimerRef: { current: null },
    genRequestIdRef: { current: requestId },
    genAbortRef: { current: controller },
  };
  const notices = [];
  const create = new Function(...Object.keys(refs), 'stopApiHubGeneration', 'setGenerationNotice', `
    const useCallback = (callback) => callback;
    const setImageReview = () => {};
    ${stopSource}
    return stopGeneration;
  `);
  return {
    stop: create(...Object.values(refs), stopApiHubGeneration, (notice) => notices.push(notice)),
    controller,
    refs,
    notices,
  };
}

test('Stop keeps SSE and the request ID alive until delayed persistence delivers done', async () => {
  let acknowledgeStop;
  const acknowledgement = new Promise((resolve) => { acknowledgeStop = resolve; });
  const requests = [];
  const fixture = createStop('partial-reply', (id) => {
    requests.push(id);
    return acknowledgement;
  });
  fixture.stop();
  assert.deepEqual(requests, ['partial-reply']);
  assert.equal(fixture.controller.signal.aborted, false);
  assert.equal(fixture.refs.genRequestIdRef.current, 'partial-reply');
  acknowledgeStop({ ok: true, stoppedCount: 1 });
  await acknowledgement;
  assert.equal(fixture.controller.signal.aborted, false, 'Stop acknowledgement is not a persistence acknowledgement');

  const doneStart = source.indexOf('function applyStreamDonePayload(');
  const doneEnd = source.indexOf('\n/**', doneStart);
  assert.ok(doneStart >= 0 && doneEnd > doneStart);
  const applyDone = new Function(`${source.slice(doneStart, doneEnd)}; return applyStreamDonePayload;`)();
  for (const mode of ['reply', 'swipe', 'continue']) {
    let messages = [{ id: 'temp', index: 2, text: 'Visible fragment', isStreaming: true }];
    let stats = {};
    const saved = { index: 2, text: 'Saved partial response', reasoning: 'Partial reasoning', isStreaming: false };
    applyDone({
      evt: { stopped: true, message: saved, totalMessages: 3 },
      mode, tempStreamId: 'temp', targetMessageIndex: 2,
      mapServerMsgToUi: (message) => message,
      setMessages: (update) => { messages = update(messages); },
      setChatMetaStats: (update) => { stats = update(stats); },
      openChatFileWindow: () => { throw new Error('Saved done must not reload stale history'); },
    });
    assert.equal(messages[0].text, saved.text);
    assert.equal(messages[0].reasoning, saved.reasoning);
    assert.equal(messages[0].isStreaming, false);
    assert.match(stats.syncStatus, /Stopped & saved/);
  }
});

test('a failed Stop request keeps the stream recoverable and reports a retry notice', async () => {
  const fixture = createStop('retry-stop', async () => { throw new Error('Network unavailable'); });
  fixture.stop();
  await Promise.resolve();
  assert.equal(fixture.controller.signal.aborted, false);
  assert.equal(fixture.refs.genRequestIdRef.current, 'retry-stop');
  assert.deepEqual(fixture.notices, ['Could not stop generation: Network unavailable. Please try again.']);
});

test('a late Stop failure cannot report a notice for another generation', async () => {
  let rejectStop;
  const fixture = createStop('old-request', () => new Promise((resolve, reject) => { rejectStop = reject; }));
  fixture.stop();
  fixture.refs.genRequestIdRef.current = 'new-request';
  rejectStop(new Error('Late failure'));
  await Promise.resolve();
  assert.deepEqual(fixture.notices, []);
  assert.equal(fixture.controller.signal.aborted, false);
});

test('Stop can still cancel a local stream when no server request remains', () => {
  const fixture = createStop('', () => { throw new Error('No request should be sent'); });
  fixture.stop();
  assert.equal(fixture.controller.signal.aborted, true);
});

test('Stop aborts the local SSE stream when the server reports stoppedCount 0 (restarted, expired, or repeated Stop)', async () => {
  const fixture = createStop('stale-request', async () => ({ ok: true, stoppedCount: 0 }));
  fixture.stop();
  await Promise.resolve();
  assert.equal(fixture.controller.signal.aborted, true);
  assert.deepEqual(fixture.notices, []);
});

test('a late stoppedCount 0 response cannot abort a newer generation', async () => {
  let resolveStop;
  const fixture = createStop('old-request', () => new Promise((resolve) => { resolveStop = resolve; }));
  fixture.stop();
  fixture.refs.genRequestIdRef.current = 'new-request';
  resolveStop({ ok: true, stoppedCount: 0 });
  await Promise.resolve();
  assert.equal(fixture.controller.signal.aborted, false);
});