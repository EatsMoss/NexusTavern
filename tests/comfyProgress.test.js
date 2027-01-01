import { test } from 'node:test';
import assert from 'node:assert/strict';
import { observeComfyProgress } from '../server/services/comfyProgress.js';

class FakeSocket extends EventTarget {
  static latest;
  constructor(url) {
    super();
    this.url = url;
    FakeSocket.latest = this;
    queueMicrotask(() => this.dispatchEvent(new Event('open')));
  }
  close() { this.closed = true; this.dispatchEvent(new Event('close')); }
  message(type, data) { this.dispatchEvent(new MessageEvent('message', { data: JSON.stringify({ type, data }) })); }
}

test('ComfyUI progress uses only validated values of our prompt and closes on abort', async () => {
  const values = [];
  const controller = new AbortController();
  let promptId = null;
  const stop = await observeComfyProgress({ address: 'https://comfy.test', clientId: 'client', signal: controller.signal,
    getPromptId: () => promptId, onProgress: (value) => values.push(value), WebSocketImpl: FakeSocket });
  const socket = FakeSocket.latest;
  assert.equal(socket.url.protocol, 'wss:');
  assert.equal(socket.url.searchParams.get('clientId'), 'client');
  socket.message('progress', { prompt_id: 'ours', value: 2, max: 4 });
  promptId = 'ours';
  socket.message('progress', { prompt_id: 'other', value: 2, max: 4 });
  for (const data of [{ value: 2, max: 0 }, { value: -1, max: 4 }, { value: 5, max: 4 }, { value: '2', max: 4 }]) {
    socket.message('progress', { prompt_id: 'ours', ...data });
  }
  assert.deepEqual(values, []);
  socket.message('progress', { prompt_id: 'ours', value: 2, max: 4 });
  socket.message('executing', { prompt_id: 'ours', node: 'next' });
  assert.deepEqual(values, [50, null]);
  controller.abort();
  assert.equal(socket.closed, true);
  stop();
});

test('unavailable progress never blocks HTTP generation', async () => {
  const stop = await observeComfyProgress({ address: 'http://comfy.test', WebSocketImpl: null });
  assert.equal(typeof stop, 'function');
  stop();
  class FailedSocket { constructor() { throw new Error('Unavailable'); } }
  assert.equal(typeof await observeComfyProgress({ address: 'http://comfy.test', WebSocketImpl: FailedSocket }), 'function');
});

test('progress connection timeout is bounded and a disconnect removes the percentage', async () => {
  class NeverOpens extends FakeSocket {
    constructor(url) { super(url); }
    dispatchEvent(event) { return event.type === 'open' ? true : super.dispatchEvent(event); }
  }
  const stop = await observeComfyProgress({ address: 'http://comfy.test', WebSocketImpl: NeverOpens,
    connectTimeoutMs: 5, getPromptId: () => 'ours', onProgress: () => {} });
  assert.equal(FakeSocket.latest.closed, true);
  stop();
  const values = [];
  await observeComfyProgress({ address: 'http://comfy.test', WebSocketImpl: FakeSocket,
    getPromptId: () => 'ours', onProgress: (value) => values.push(value) });
  FakeSocket.latest.dispatchEvent(new Event('close'));
  assert.deepEqual(values, [null]);
});