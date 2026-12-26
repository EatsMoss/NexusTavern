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

test('animated bottom following runs before paint and respects reader detachment', async () => {
  const viewport = await fs.readFile(new URL('../src/features/chat/ChatViewport.jsx', import.meta.url), 'utf8');
  const start = viewport.indexOf('    const followAnimatedBottom = () => {');
  const end = viewport.indexOf('\n    const ro = new ResizeObserver', start);
  assert.ok(start >= 0 && end > start);
  const source = viewport.slice(start, end);
  const streamEl = { scrollHeight: 1000, scrollTop: 400, clientHeight: 500 };
  const pinned = { current: true };
  const stream = { current: streamEl };
  const preferences = { chatAndAi: { autoScrollOnStream: true } };
  const lastScrollTop = { current: 400 };
  let frame;
  let scrolls = 0;
  const context = {
    activeFollow: true, followRaf: 0, streamEl,
    resolvedStreamRef: stream, isPinnedToBottomRef: pinned,
    lastScrollTopRef: lastScrollTop,
    detachFromBottom() { pinned.current = false; },
    prependAnchorRef: { current: null }, branchSlidingRef: { current: false },
    getCustomizationRuntimeSnapshot: () => preferences,
    applyProgrammaticScrollToBottom(el) {
      scrolls += 1;
      el.scrollTop = el.scrollHeight - el.clientHeight;
      lastScrollTop.current = el.scrollTop;
    },
    requestAnimationFrame(callback) { frame = callback; return 1; },
  };
  vm.createContext(context);
  vm.runInContext(source, context);
  for (const height of [1000, 1002, 1010, 1025]) {
    streamEl.scrollHeight = height;
    frame();
    assert.equal(streamEl.scrollHeight - streamEl.scrollTop - streamEl.clientHeight, 0);
  }
  assert.equal(scrolls, 4);
  streamEl.scrollTop -= 20;
  frame();
  assert.equal(pinned.current, true, 'Layout-driven scroll clamping must not detach the reader');
  assert.equal(scrolls, 5);
  lastScrollTop.current = streamEl.scrollTop;
  pinned.current = false;
  streamEl.scrollHeight = 1100;
  frame();
  assert.equal(scrolls, 5, 'Manual scrolling must not be overridden');
  pinned.current = true;
  preferences.chatAndAi.autoScrollOnStream = false;
  frame();
  assert.equal(scrolls, 5, 'Disabled auto-scroll must be respected');
  preferences.chatAndAi.autoScrollOnStream = true;
  stream.current = {};
  frame();
  assert.equal(scrolls, 5, 'A stale frame must not scroll a different chat');
  context.activeFollow = false;
  frame = null;
  vm.runInContext('followAnimatedBottom();', context);
  assert.equal(frame, null, 'Following must stop after settling');
  assert.match(viewport, /if \(followRaf\) cancelAnimationFrame\(followRaf\)/);
  assert.match(viewport, /isPinnedToBottomRef\.current \|\| currentTop > prevTop \+ 1/);
  const pointerStart = viewport.indexOf('    const handleScrollbarPointerDown =');
  const pointerEnd = viewport.indexOf('\n    stageEl?.addEventListener', pointerStart);
  const detach = vm.runInNewContext(`${viewport.slice(pointerStart, pointerEnd)}\nhandleScrollbarPointerDown;`, {
    detachFromBottom() { pinned.current = false; },
  });
  pinned.current = true;
  detach({ target: { closest: () => null } });
  assert.equal(pinned.current, true, 'Clicking message content must preserve following');
  detach({ target: { closest: () => ({}) } });
  assert.equal(pinned.current, false, 'Grabbing the scrollbar must detach before its frame writes scrollTop');
  assert.match(viewport, /addEventListener\('pointerdown', handleScrollbarPointerDown, true\)/);
  assert.match(viewport, /removeEventListener\('pointerdown', handleScrollbarPointerDown, true\)/);
});

test('stream footer follows the animated body height instead of the natural text height', async () => {
  const css = await fs.readFile(new URL('../src/ui/organisms/ChatMessageCard/ChatMessageCard.css', import.meta.url), 'utf8');
  assert.match(css, /\.bb-chat-msg-card__stream-layout\s*\{[^}]*display: flex;[^}]*flex-direction: column;[^}]*gap: var\(--bb-space-3\);/s);
  const layout = card.slice(card.indexOf('<div ref={streamLayoutRef} className="bb-chat-msg-card__stream-layout">'), card.indexOf('</footer>'));
  assert.match(layout, /smoothResizeActive && sizerHeight !== null\s*\? \{ height: `\$\{sizerHeight\}px` \}/);
  assert.match(layout, /<\/div>\s*<\/div>\s*<\/div>\s*<\/div>\s*<\/div>\s*\)\}\s*\{!isEditing && \(\s*<footer/);
  assert.doesNotMatch(layout.slice(layout.indexOf('<footer')), /bb-chat-msg-card__metadata|<time\b/);
  assert.doesNotMatch(card, /useMessageControlsLayout|--bb-msg-controls-lift/);
  assert.match(css, /\.bb-chat-msg-card__stream-sizer\.is-animating\s*\{\s*transition: height 175ms/);
});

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