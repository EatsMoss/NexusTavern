import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { transformWithEsbuild } from 'vite';
import { getMessageDay } from '../src/core/messages/messageTimestamp.js';
import { findTopVisibleMessageSlot, shouldRevealChatScrollDate } from '../src/core/chats/chatScrollDate.js';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const source = read('features/chat/ChatScrollDate.jsx');
const { code } = await transformWithEsbuild(source, 'ChatScrollDate.jsx', {
  loader: 'jsx', format: 'cjs', jsx: 'transform',
});
const now = new Date(2026, 11, 26);
const message = (id, day = 26) => ({ id, time: new Date(2026, 11, day, 10).toISOString() });
const bounds = { top: 100, bottom: 600 };
const slotAt = (top, bottom) => ({ getBoundingClientRect: () => ({ top, bottom }) });

test('top date follows the first intersecting slot, including a partly visible long message', () => {
  const slots = [slotAt(-800, 100), slotAt(-50, 180), slotAt(204, 700)];
  assert.equal(findTopVisibleMessageSlot(slots, bounds), slots[1]);
  assert.equal(findTopVisibleMessageSlot([slotAt(-800, 100)], bounds), null);
  assert.equal(findTopVisibleMessageSlot([slotAt(600, 900)], bounds), null);
  assert.equal(findTopVisibleMessageSlot([], bounds), null);
  assert.equal(findTopVisibleMessageSlot(slots, { top: 100, bottom: 100 }), null);
});

test('gaps and the pagination banner select the next actual visible message', () => {
  const slots = [slotAt(-300, 90), slotAt(150, 380), slotAt(404, 800)];
  assert.equal(findTopVisibleMessageSlot(slots, bounds), slots[1]);
  assert.equal(findTopVisibleMessageSlot([slotAt(200, 420)], bounds).getBoundingClientRect().top, 200);
});

test('date lookup measures logarithmically and never forces offscreen card contents', () => {
  let reads = 0;
  const slots = Array.from({ length: 4096 }, (_, index) => ({
    getBoundingClientRect() { reads++; return { top: index * 200, bottom: index * 200 + 180 }; },
    querySelector() { assert.fail('Virtualized descendants must not be measured'); },
  }));
  assert.equal(findTopVisibleMessageSlot(slots, { top: 400010, bottom: 400510 }), slots[2000]);
  assert.ok(reads <= 14, `Only ${reads} slot reads for 4096 messages`);
});

test('manual scroll in either direction reveals history dates but automatic or bottom scrolls do not', () => {
  const input = { scrollTop: 400, previousScrollTop: 450, scrollHeight: 2000, clientHeight: 500 };
  assert.equal(shouldRevealChatScrollDate(input), true);
  assert.equal(shouldRevealChatScrollDate({ ...input, previousScrollTop: 350 }), true);
  assert.equal(shouldRevealChatScrollDate({ ...input, previousScrollTop: 400.5 }), false);
  assert.equal(shouldRevealChatScrollDate({ ...input, programmatic: true }), false);
  assert.equal(shouldRevealChatScrollDate({ ...input, scrollTop: 1500 }), false);
  assert.equal(shouldRevealChatScrollDate({ ...input, scrollTop: 1500, hasMoreNewer: true }), true);
  assert.equal(shouldRevealChatScrollDate({ ...input, scrollHeight: 500 }), false);
  assert.equal(shouldRevealChatScrollDate({ ...input, clientHeight: 0 }), false);
  assert.equal(shouldRevealChatScrollDate({ ...input, scrollTop: -20, previousScrollTop: 0 }), false);
});

function mountOverlay(initialMessages = [message('a', 25), message('b')], initialProps = {}) {
  const refs = [];
  const effects = [];
  let cursor = 0;
  let props;
  let queryCount = 0;
  let renders = 0;
  let nextId = 0;
  let clock = 0;
  let rects = initialMessages.map((_, index) => ({ top: 50 + index * 300, bottom: 326 + index * 300 }));
  const frames = new Map();
  const timers = new Map();
  const handlers = new Map();
  const observers = [];
  const classes = new Set();
  const rootAttributes = new Map([['aria-hidden', 'true']]);
  const timeAttributes = new Map();
  const root = {
    classList: { add: (value) => classes.add(value), remove: (value) => classes.delete(value) },
    setAttribute: (name, value) => rootAttributes.set(name, value),
  };
  const time = { textContent: '', setAttribute: (name, value) => timeAttributes.set(name, value) };
  const stream = {
    scrollTop: 500, scrollHeight: 2000, clientHeight: 500,
    getBoundingClientRect: () => bounds,
    addEventListener(name, handler, options) { handlers.set(name, { handler, options }); },
    removeEventListener(name, handler) {
      if (handlers.get(name)?.handler === handler) handlers.delete(name);
    },
  };
  const track = {
    querySelectorAll(selector) {
      assert.equal(selector, ':scope > [data-message-id]');
      queryCount++;
      return props.messages.map((item) => ({
        dataset: { messageId: String(item.id) },
        getBoundingClientRect: () => rects[props.messages.findIndex((current) => current.id === item.id)],
      }));
    },
  };
  const React = {
    createElement(type, attributes, ...children) {
      if (attributes?.ref) attributes.ref.current = type === 'time' ? time : root;
      return { type, attributes, children };
    },
    useRef(initial) {
      const index = cursor++;
      if (!refs[index]) refs[index] = { current: initial };
      return refs[index];
    },
    useCallback: (callback) => callback,
    useLayoutEffect(callback, dependencies) {
      const index = cursor++;
      effects[index] = { callback, dependencies, previous: effects[index] };
    },
  };
  const exported = { exports: {} };
  vm.runInNewContext(code, {
    module: exported,
    require(id) {
      if (id === 'react') return React;
      if (id.endsWith('messageTimestamp.js')) return { getMessageDay };
      if (id.endsWith('chatScrollDate.js')) return { findTopVisibleMessageSlot, shouldRevealChatScrollDate };
      if (id.endsWith('.css')) return {};
      assert.fail(`Unexpected import: ${id}`);
    },
    requestAnimationFrame(callback) { frames.set(++nextId, callback); return nextId; },
    cancelAnimationFrame(id) { frames.delete(id); },
    setTimeout(callback, delay) { timers.set(++nextId, { callback, at: clock + delay }); return nextId; },
    clearTimeout(id) { timers.delete(id); },
    ResizeObserver: class {
      constructor(callback) { this.callback = callback; this.targets = []; observers.push(this); }
      observe(target) { this.targets.push(target); }
      disconnect() { this.disconnected = true; }
    },
  });
  const { ChatScrollDate } = exported.exports;
  const render = (patch = {}) => {
    props = { ...props, ...patch };
    cursor = 0;
    renders++;
    const markup = ChatScrollDate(props);
    const changed = effects.filter((effect) => !effect.previous
      || effect.dependencies.some((value, index) => value !== effect.previous.dependencies[index]));
    for (const effect of changed) effect.previous?.cleanup?.();
    for (const effect of changed) effect.cleanup = effect.callback();
    for (const effect of effects) {
      if (effect && !changed.includes(effect)) effect.cleanup = effect.previous.cleanup;
      if (effect) delete effect.previous;
    }
    return markup;
  };
  // Real useCallback retains callback identity when its dependencies are unchanged.
  const callbacks = [];
  React.useCallback = (callback, dependencies) => {
    const index = cursor++;
    const previous = callbacks[index];
    if (!previous || dependencies.some((value, i) => value !== previous.dependencies[i])) {
      callbacks[index] = { callback, dependencies };
    }
    return callbacks[index].callback;
  };
  props = {
    scrollRef: { current: stream }, trackRef: { current: track }, messages: initialMessages,
    localDay: now.getTime(), scopeKey: 'character:chat', enabled: true,
    programmaticScrollRef: { current: false }, branchSlidingRef: { current: false },
    smoothJumpActiveRef: { current: false }, ...initialProps,
  };
  const markup = render();
  return {
    stream, time, markup, classes, rootAttributes, timeAttributes, frames, timers, handlers, observers,
    get props() { return props; },
    get queryCount() { return queryCount; }, get renders() { return renders; },
    get visible() { return classes.has('is-visible'); },
    scroll(top) { stream.scrollTop = top; handlers.get('scroll')?.handler(); },
    frame() {
      const pending = [...frames.values()];
      frames.clear();
      pending.forEach((callback) => callback());
    },
    tick(milliseconds) {
      clock += milliseconds;
      for (const [id, timer] of timers) {
        if (timer.at <= clock) { timers.delete(id); timer.callback(); }
      }
    },
    update(patch, nextRects = rects) { rects = nextRects; return render(patch); },
    resize() { observers.filter((observer) => !observer.disconnected).forEach((observer) => observer.callback()); },
    unmount() { effects.forEach((effect) => effect?.cleanup?.()); },
  };
}

test('capsule mounts hidden and coalesces scrolling without React rerenders or scroll-position writes', () => {
  const overlay = mountOverlay();
  assert.equal(overlay.visible, false);
  assert.equal(overlay.markup.type, 'div');
  assert.equal(overlay.markup.attributes['aria-hidden'], 'true');
  assert.deepEqual(overlay.handlers.get('scroll').options.passive, true);
  overlay.scroll(440);
  overlay.scroll(430);
  overlay.scroll(420);
  assert.equal(overlay.frames.size, 1);
  overlay.frame();
  assert.equal(overlay.time.textContent, 'Yesterday');
  assert.equal(overlay.timeAttributes.get('datetime'), '2026-12-25');
  assert.equal(overlay.rootAttributes.get('aria-hidden'), 'false');
  assert.equal(overlay.visible, true);
  assert.equal(overlay.renders, 1);
  assert.equal(overlay.queryCount, 1);
  assert.equal(overlay.stream.scrollTop, 420);
  overlay.tick(1199);
  assert.equal(overlay.visible, true);
  overlay.tick(1);
  assert.equal(overlay.visible, false);
  assert.equal(overlay.rootAttributes.get('aria-hidden'), 'true');
  overlay.unmount();
});

test('crossing a day boundary updates the label in both scroll directions and renews its timeout', () => {
  const overlay = mountOverlay();
  overlay.scroll(440);
  overlay.frame();
  overlay.tick(1000);
  overlay.update({}, [{ top: -300, bottom: 80 }, { top: 104, bottom: 380 }]);
  overlay.scroll(600);
  overlay.frame();
  assert.equal(overlay.time.textContent, 'Today');
  overlay.tick(200);
  assert.equal(overlay.visible, true);
  overlay.update({}, [{ top: 50, bottom: 326 }, { top: 350, bottom: 626 }]);
  overlay.scroll(430);
  overlay.frame();
  assert.equal(overlay.time.textContent, 'Yesterday');
  assert.equal(overlay.queryCount, 1);
  overlay.unmount();
});

test('programmatic scrolls, branch transitions, opening a chat and smooth bottom jumps never reveal a capsule', () => {
  for (const flag of ['programmaticScrollRef', 'branchSlidingRef', 'smoothJumpActiveRef']) {
    const overlay = mountOverlay();
    overlay.props[flag].current = true;
    overlay.scroll(400);
    overlay.frame();
    assert.equal(overlay.visible, false, flag);
    assert.equal(overlay.frames.size, 0);
    overlay.unmount();
  }
  const overlay = mountOverlay();
  overlay.stream.scrollHeight = 1800;
  overlay.scroll(400);
  overlay.frame();
  assert.equal(overlay.visible, false, 'Height clamping is not a manual scroll');
  overlay.unmount();
});

test('returning to the latest messages hides the capsule, but a history window with newer messages still shows dates', () => {
  const overlay = mountOverlay();
  overlay.scroll(440);
  overlay.frame();
  overlay.scroll(1500);
  overlay.frame();
  assert.equal(overlay.visible, false);
  assert.equal(overlay.timers.size, 0);
  overlay.update({ hasMoreNewer: true });
  overlay.scroll(1400);
  overlay.frame();
  assert.equal(overlay.visible, true);
  overlay.unmount();
});

test('prepend anchoring and token updates retain the visible date and do not extend the idle timer', () => {
  const overlay = mountOverlay();
  overlay.scroll(440);
  overlay.frame();
  overlay.tick(600);
  overlay.update({ messages: [message('older', 24), ...overlay.props.messages] }, [
    { top: -900, bottom: 90 }, { top: 114, bottom: 390 }, { top: 414, bottom: 700 },
  ]);
  overlay.props.programmaticScrollRef.current = true;
  overlay.stream.scrollHeight = 3000;
  overlay.scroll(1440);
  overlay.frame();
  assert.equal(overlay.time.textContent, 'Yesterday');
  assert.equal(overlay.queryCount, 2);
  overlay.update({ messages: overlay.props.messages.map((item) => ({ ...item, text: 'new stream delta' })) });
  overlay.frame();
  assert.equal(overlay.queryCount, 2, 'Streaming text does not requery slots');
  assert.equal(overlay.stream.scrollTop, 1440, 'The existing reading anchor owns scrollTop');
  overlay.tick(600);
  assert.equal(overlay.visible, false, 'Only a manual scroll extends the timeout');
  overlay.unmount();
});

test('midnight refresh and resize update a visible date without revealing a hidden capsule', () => {
  const overlay = mountOverlay([message('a')]);
  overlay.resize();
  assert.equal(overlay.frames.size, 0);
  overlay.scroll(440);
  overlay.frame();
  assert.equal(overlay.time.textContent, 'Today');
  overlay.update({ localDay: new Date(2026, 11, 27).getTime() });
  overlay.frame();
  assert.equal(overlay.time.textContent, 'Yesterday');
  overlay.update({ messages: [message('a', 24)] });
  overlay.resize();
  overlay.frame();
  assert.equal(overlay.time.textContent, 'Dec 24');
  overlay.unmount();
});

test('unknown history never inherits a neighbouring day, while an undated live reply may use Today', () => {
  const overlay = mountOverlay([{ id: 'unknown', time: 'Intro' }, message('b')]);
  overlay.scroll(440);
  overlay.frame();
  assert.equal(overlay.visible, false);
  overlay.update({ messages: [{ id: 'unknown', time: 'Now', isStreaming: true }, message('b')] });
  overlay.scroll(400);
  overlay.frame();
  assert.equal(overlay.time.textContent, 'Today');
  assert.equal(overlay.visible, true);
  overlay.update({ messages: [{ id: 'unknown', time: 'Intro' }, message('b')] });
  overlay.frame();
  assert.equal(overlay.visible, false, 'Entering undated history hides the previous date');
  assert.equal(overlay.timers.size, 0);
  overlay.unmount();
});

test('chat changes, disabled overlays and unmount remove listeners, resize observers, timers and pending frames', () => {
  const overlay = mountOverlay();
  overlay.scroll(440);
  overlay.frame();
  overlay.scroll(430);
  overlay.update({ scopeKey: 'character:other-chat' });
  assert.equal(overlay.visible, false);
  assert.equal(overlay.frames.size, 0);
  assert.equal(overlay.timers.size, 0);
  overlay.scroll(400);
  overlay.frame();
  assert.equal(overlay.visible, true);
  overlay.update({ enabled: false });
  assert.equal(overlay.visible, false);
  assert.equal(overlay.handlers.size, 0);
  assert.ok(overlay.observers.every((observer) => observer.disconnected));
  overlay.update({ enabled: true });
  overlay.scroll(300);
  overlay.frame();
  overlay.scroll(250);
  overlay.unmount();
  assert.equal(overlay.handlers.size, 0);
  assert.equal(overlay.frames.size, 0);
  assert.equal(overlay.timers.size, 0);
  assert.ok(overlay.observers.every((observer) => observer.disconnected));
});

test('capsule stays outside the keyed message track, uses theme tokens, never blocks touch and respects reduced motion', () => {
  const viewport = read('features/chat/ChatViewport.jsx');
  const location = viewport.indexOf('<ChatScrollDate');
  const slotEnd = viewport.indexOf('{cardElement}');
  assert.ok(location > slotEnd);
  assert.match(viewport.slice(slotEnd, location), /<\/div>\s*<\/div>\s*$/);
  assert.match(viewport, /enabled=\{!loadingChat && !switchingCharacter && !timelinesOpen && !isEnterStageConcealingStream\}/);
  assert.match(viewport, /scopeKey=\{`\$\{timelineAvatar\}:\$\{activeChatFile\}`\}/);
  assert.doesNotMatch(source, /useState|scrollTop\s*=|scrollTo\(/);
  assert.match(source, /querySelectorAll\(':scope > \[data-message-id\]'\)/);
  const css = read('features/chat/ChatScrollDate.css');
  assert.match(css, /position: absolute/);
  assert.match(css, /pointer-events: none/);
  assert.match(css, /--bb-chat-inset-left/);
  assert.match(css, /--bb-chat-inset-right/);
  assert.match(css, /border-radius: var\(--md-sys-shape-corner-full, 9999px\)/);
  assert.match(css, /font-size: var\(--bb-label-size\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*transition: none/);
  assert.match(read('features/chat/ChatViewport.css'), /is-enter-stage-concealed > \.bb-chat-viewport__scroll-date/);
});

test('remounting the same message IDs after an overlay or chat switch refreshes DOM slots', () => {
  const overlay = mountOverlay();
  assert.equal(overlay.queryCount, 1);
  overlay.update({ enabled: false });
  overlay.update({ enabled: true });
  assert.equal(overlay.queryCount, 3);
  overlay.update({ scopeKey: 'other:chat' });
  assert.equal(overlay.queryCount, 4);
  overlay.scroll(440);
  overlay.frame();
  assert.equal(overlay.time.textContent, 'Yesterday');
  overlay.unmount();
});