import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import vm from 'node:vm';

const card = (await fs.readFile(new URL('../src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx', import.meta.url), 'utf8')).replace(/\r\n/g, '\n');
const start = card.indexOf('  useLayoutEffect(() => {\n    if (!smoothResizeActive)');
assert.ok(start >= 0, 'The streaming resize effect must exist.');
const end = card.indexOf('\n\n  useLayoutEffect', start + 1);
assert.ok(end > start, 'The streaming resize effect must have a boundary.');
const effect = card.slice(start, end);

function mountResizeEffect(active = true) {
  let measure;
  let cleanup;
  let dependencies;
  let geometryReads = 0;
  let height = null;
  let heightChanges = 0;
  let disconnected = false;
  let observed = null;
  const node = { getBoundingClientRect() { geometryReads += 1; return { height: 100.2 }; } };
  vm.runInNewContext(effect, {
    smoothResizeActive: active,
    streamInnerRef: { current: node },
    setSizerHeight(update) {
      const next = update(height);
      if (next !== height) heightChanges += 1;
      height = next;
    },
    useLayoutEffect(callback, deps) { dependencies = Array.from(deps); cleanup = callback(); },
    ResizeObserver: class {
      constructor(callback) { measure = callback; }
      observe(target, options) { observed = { target, box: options.box }; }
      disconnect() { disconnected = true; }
    },
  });
  return {
    notify: (entries) => measure(entries),
    cleanup: () => cleanup?.(),
    snapshot: () => ({ dependencies, geometryReads, height, heightChanges, disconnected, observed }),
  };
}

test('stream resize subscription depends only on sizing activation, not streamed content', () => {
  assert.match(effect, /\}, \[smoothResizeActive\]\);$/);
  assert.doesNotMatch(effect, /message\?\.|isStreamingProp/);
  const mounted = mountResizeEffect();
  assert.deepEqual(mounted.snapshot().dependencies, [true]);
  assert.equal(mounted.snapshot().geometryReads, 1);
  assert.equal(mounted.snapshot().height, 101);
  assert.equal(mounted.snapshot().observed.box, 'border-box');
  mounted.cleanup();
  assert.equal(mounted.snapshot().disconnected, true);
});

test('stream resize uses delivered border-box geometry without synchronous layout reads', () => {
  const mounted = mountResizeEffect();
  for (let index = 0; index < 120; index += 1) {
    mounted.notify([{ borderBoxSize: [{ blockSize: 120.2 }] }]);
  }
  mounted.notify([{ borderBoxSize: { blockSize: 140.4 } }]);
  assert.equal(mounted.snapshot().geometryReads, 1);
  assert.equal(mounted.snapshot().height, 141);
  assert.equal(mounted.snapshot().heightChanges, 3);
  mounted.cleanup();
});

test('stream resize retains geometry fallback and does not observe inactive cards', () => {
  const mounted = mountResizeEffect();
  mounted.notify([{}]);
  assert.equal(mounted.snapshot().geometryReads, 2);
  assert.equal(mounted.snapshot().height, 101);
  mounted.cleanup();
  const inactive = mountResizeEffect(false);
  assert.equal(inactive.snapshot().geometryReads, 0);
  assert.equal(inactive.snapshot().observed, null);
  inactive.cleanup();
});