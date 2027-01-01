import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { normalizeChatPortraitScale } from '../src/core/chats/chatPortraitPresentation.js';

const source = readFileSync(new URL('../src/features/chat/useChatPortraitScale.js', import.meta.url), 'utf8');

function harness(stream) {
  let config = { chatPortraitScale: 85 };
  let listener;
  let commit;
  let refIndex = 0;
  let notified = 0;
  const refs = [];
  const hook = vm.runInNewContext(`${source.slice(source.indexOf('function getPortraitScaleSnapshot')).replace('export function', 'function')}\nuseChatPortraitScale;`, {
    normalizeChatPortraitScale,
    getCustomizationRuntimeSnapshot: () => config,
    subscribeCustomizationRuntime: (callback) => { listener = callback; return () => {}; },
    useCallback: (callback) => callback,
    useRef: (initial) => { const index = refIndex++; return refs[index] ||= { current: initial }; },
    useSyncExternalStore: (subscribe, snapshot) => {
      if (!listener) subscribe(() => { notified += 1; });
      return snapshot();
    },
    useLayoutEffect: (callback) => { commit = callback; },
  });
  const streamRef = { current: stream };
  return {
    streamRef,
    render: () => { refIndex = 0; return hook(streamRef); },
    publish: (patch) => { config = { ...config, ...patch }; listener(); },
    commit: () => commit(),
    notifications: () => notified,
  };
}

test('saved size changes pin a bottom reader and ignore unrelated settings', () => {
  const stream = { scrollHeight: 1000, scrollTop: 600, clientHeight: 400,
    getBoundingClientRect: () => ({ top: 20 }),
    querySelectorAll() { assert.fail('Pinned readers do not scan messages'); } };
  const hook = harness(stream);
  assert.equal(hook.render(), 85);
  hook.commit();
  hook.publish({ chatAndAi: {} });
  assert.equal(hook.notifications(), 0);
  hook.publish({ chatPortraitScale: 60 });
  stream.scrollHeight = 1600;
  assert.equal(hook.render(), 60);
  hook.commit();
  assert.equal(stream.scrollTop, 1200);
  assert.equal(hook.notifications(), 1);
});

test('history readers retain the first visible message offset across batched size changes', () => {
  let messageTop = -10;
  const message = { isConnected: true, getBoundingClientRect: () => ({ top: messageTop, bottom: messageTop + 200 }) };
  const stream = { scrollHeight: 3000, scrollTop: 700, clientHeight: 400,
    getBoundingClientRect: () => ({ top: 20 }),
    querySelectorAll: () => [{ getBoundingClientRect: () => ({ top: -400, bottom: -100 }) }, message] };
  const hook = harness(stream);
  hook.render(); hook.commit();
  hook.publish({ chatPortraitScale: 60 });
  messageTop = 30;
  hook.publish({ chatPortraitScale: 65 });
  messageTop = 130;
  assert.equal(hook.render(), 65);
  hook.commit();
  assert.equal(stream.scrollTop, 840);
  hook.render(); hook.commit();
  assert.equal(stream.scrollTop, 840);
});

test('stale anchors never scroll replacement streams or removed messages', () => {
  for (const replace of [false, true]) {
    const message = { isConnected: true, getBoundingClientRect: () => ({ top: -10, bottom: 200 }) };
    const stream = { scrollHeight: 3000, scrollTop: 400, clientHeight: 400,
      getBoundingClientRect: () => ({ top: 0 }), querySelectorAll: () => [message] };
    const hook = harness(stream);
    hook.render(); hook.commit();
    hook.publish({ chatPortraitScale: 50 });
    if (replace) hook.streamRef.current = { ...stream, scrollTop: 100 };
    else message.isConnected = false;
    hook.render(); hook.commit();
    assert.equal(stream.scrollTop, 400);
    assert.equal(hook.streamRef.current.scrollTop, replace ? 100 : 400);
  }
});

test('portrait size works before a chat stream mounts and normalizes runtime values', () => {
  const hook = harness(null);
  assert.equal(hook.render(), 85); hook.commit();
  for (const [value, expected] of [[NaN, 85], [55.5, 55], [-10, 50], [200, 100]]) {
    hook.publish({ chatPortraitScale: value });
    assert.equal(hook.render(), expected); hook.commit();
  }
});