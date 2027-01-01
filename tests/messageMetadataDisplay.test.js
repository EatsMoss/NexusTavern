import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { transformWithEsbuild } from 'vite';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const storeSource = read('core/messages/messageMetadataDisplayStore.js');

function createStoreHarness({ saved, blocked = false, storage = new Map(), browser = true } = {}) {
  const key = 'nexustavern_last_commit_message_metadata_v1';
  if (saved !== undefined) storage.set(key, saved);
  const handlers = new Set();
  const writes = [];
  let adds = 0;
  let removes = 0;
  const localStorage = {
    getItem(name) {
      if (blocked) throw new Error('Storage unavailable');
      return storage.get(name) ?? null;
    },
    setItem(name, value) {
      if (blocked) throw new Error('Storage unavailable');
      writes.push([name, value]);
      storage.set(name, value);
    },
  };
  const window = {
    localStorage,
    addEventListener(event, handler) {
      assert.equal(event, 'storage');
      adds += 1;
      handlers.add(handler);
    },
    removeEventListener(event, handler) {
      assert.equal(event, 'storage');
      removes += 1;
      handlers.delete(handler);
    },
  };
  const store = vm.runInNewContext(`${storeSource.replace(/export /g, '')}\n({
    key: MESSAGE_METADATA_DISPLAY_STORAGE_KEY,
    snapshot: getMessageMetadataDisplaySnapshot,
    serverSnapshot: getMessageMetadataDisplayServerSnapshot,
    subscribe: subscribeMessageMetadataDisplay,
    cycle: cycleMessageMetadataDisplay,
  });`, browser ? { window } : {});
  return {
    ...store, storage, writes,
    get adds() { return adds; },
    get removes() { return removes; },
    emit(eventKey = key, storageArea = localStorage) {
      handlers.forEach((handler) => handler({ key: eventKey, storageArea }));
    },
  };
}

test('metadata display cycles all three modes, notifies every message and persists each choice', () => {
  const store = createStoreHarness();
  const updates = [[], []];
  const unsubscribe = updates.map((list) => store.subscribe(() => list.push(store.snapshot())));
  assert.equal(store.snapshot(), 'time');
  assert.equal(store.adds, 1, 'All mounted messages share one storage listener');
  for (const expected of ['time-tokens', 'time-tokens-duration', 'time']) {
    store.cycle();
    assert.equal(store.snapshot(), expected);
    assert.equal(store.storage.get(store.key), expected);
    assert.equal(updates[0].at(-1), expected);
    assert.equal(updates[1].at(-1), expected);
  }
  assert.equal(store.writes.length, 3);
  unsubscribe[0]();
  assert.equal(store.removes, 0);
  store.cycle();
  assert.equal(updates[0].length, 3);
  assert.equal(updates[1].length, 4);
  unsubscribe[1]();
  assert.equal(store.removes, 1);
});

test('metadata choice restores after reload, remount and cross-tab changes without touching customization', () => {
  const store = createStoreHarness({ saved: 'time-tokens-duration' });
  assert.equal(store.snapshot(), 'time-tokens-duration');
  assert.equal(store.serverSnapshot(), 'time');
  const updates = [];
  const unsubscribe = store.subscribe(() => updates.push(store.snapshot()));
  store.cycle();
  store.cycle();
  const reloaded = createStoreHarness({ storage: store.storage });
  assert.equal(reloaded.snapshot(), 'time-tokens');
  store.storage.set(store.key, 'time-tokens-duration');
  store.emit('unrelated-key');
  store.emit(store.key, {});
  assert.equal(store.snapshot(), 'time-tokens');
  store.emit();
  assert.equal(store.snapshot(), 'time-tokens-duration');
  const count = updates.length;
  store.emit();
  assert.equal(updates.length, count, 'A redundant storage event never rerenders messages');
  store.storage.clear();
  store.emit(null);
  assert.equal(store.snapshot(), 'time');
  unsubscribe();
  store.storage.set(store.key, 'time-tokens');
  const unsubscribeRemount = store.subscribe(() => {});
  assert.equal(store.snapshot(), 'time-tokens');
  unsubscribeRemount();
  assert.equal(store.adds, 2);
  assert.equal(store.removes, 2);
  assert.doesNotMatch(storeSource, /publishCustomization|setAttribute|fetch\(|sessionStorage/);
});

test('invalid or blocked storage and server rendering keep metadata usable without losing in-memory cycling', () => {
  for (const saved of ['', 'invalid', '2', null]) {
    assert.equal(createStoreHarness({ saved }).snapshot(), 'time');
  }
  for (const options of [{ blocked: true }, { browser: false }]) {
    const store = createStoreHarness(options);
    assert.equal(store.snapshot(), 'time');
    const unsubscribe = store.subscribe(() => {});
    store.cycle();
    assert.equal(store.snapshot(), 'time-tokens');
    unsubscribe();
    const unsubscribeRemount = store.subscribe(() => {});
    assert.equal(store.snapshot(), 'time-tokens');
    store.cycle();
    assert.equal(store.snapshot(), 'time-tokens-duration');
    unsubscribeRemount();
  }
});

test('the actual metadata button renders all display modes and cycles clicks without triggering message actions', async () => {
  const source = read('ui/molecules/MessageMetadataButton/MessageMetadataButton.jsx');
  const { code } = await transformWithEsbuild(source.slice(source.indexOf('const subscribeStaticDisplay')).replace('export function', 'function'), 'metadata.jsx', {
    loader: 'jsx', format: 'cjs', jsx: 'transform',
  });
  let display = 'time';
  let clicks = 0;
  const Component = vm.runInNewContext(`${code}\nMessageMetadataButton;`, {
    React,
    Tooltip: ({ children }) => children,
    useSyncExternalStore: (_subscribe, getSnapshot) => getSnapshot(),
    subscribeMessageMetadataDisplay: () => () => {},
    getMessageMetadataDisplaySnapshot: () => display,
    getMessageMetadataDisplayServerSnapshot: () => 'time',
    cycleMessageMetadataDisplay: () => { clicks += 1; },
  });
  const props = {
    timestamp: { label: '21:42', fullLabel: 'December 26, 2026 at 21:42', dateTime: '2026-12-26T21:42:00Z' },
    messageNumber: 3, tokens: 184, durationLabel: '3.8s • 48 t/s', cycleDisplay: true,
  };
  const markup = (overrides = {}) => renderToStaticMarkup(React.createElement(Component, { ...props, ...overrides }));
  assert.match(markup(), /data-metadata-display="time"/);
  assert.doesNotMatch(markup(), /184 tok|3\.8s/);
  assert.doesNotMatch(markup(), /bb-message-metadata__separator/);
  display = 'time-tokens';
  assert.match(markup(), /184 tok/);
  assert.equal((markup().match(/bb-message-metadata__separator" aria-hidden="true">·/g) || []).length, 1);
  assert.doesNotMatch(markup(), /3\.8s/);
  display = 'time-tokens-duration';
  assert.match(markup(), /184 tok<\/span><span class="bb-message-metadata__detail"><span class="bb-message-metadata__separator" aria-hidden="true">·<\/span>3\.8s/);
  assert.match(markup(), /3\.8s • 48 t\/s/);
  assert.equal((markup().match(/bb-message-metadata__separator" aria-hidden="true">·/g) || []).length, 2);
  assert.equal((markup({ durationLabel: null }).match(/bb-message-metadata__separator/g) || []).length, 1);
  assert.doesNotMatch(markup({ durationLabel: null }), /null|undefined<|3\.8s/);
  assert.match(markup({ tokens: NaN }), /0 tok/);
  assert.doesNotMatch(markup({ cycleDisplay: false }), /184 tok|3\.8s|data-metadata-display/);
  assert.match(markup(), /<time[^>]*dateTime="2026-12-26T21:42:00Z"/);

  let stopped = 0;
  const event = { stopPropagation: () => { stopped += 1; } };
  for (const cycleDisplay of [true, false]) {
    const tooltip = Component({ ...props, cycleDisplay });
    const button = tooltip.props.children;
    assert.equal(tooltip.props.toggleOnTap, !cycleDisplay, 'Touch must cycle instead of also opening a tooltip');
    button.props.onClick(event);
    button.props.onDoubleClick(event);
  }
  assert.equal(clicks, 1);
  assert.equal(stopped, 4);
  assert.doesNotMatch(source, /onKeyDown|localStorage|publishCustomization/);
  assert.match(read('ui/index.js'), /export \{ MessageMetadataButton \} from '\.\/molecules\/MessageMetadataButton\/MessageMetadataButton.jsx'/);
  const css = read('ui/molecules/MessageMetadataButton/MessageMetadataButton.css');
  assert.match(css, /gap: var\(--bb-space-1\) var\(--bb-space-2\)/);
  assert.match(css, /font-variant-numeric: tabular-nums/);
  assert.match(css, /\.bb-message-metadata__detail\s*\{\s*display: inline-flex;\s*align-items: center;\s*gap: var\(--bb-space-2\);\s*white-space: nowrap/);
  assert.doesNotMatch(css, /position: absolute|overflow: hidden|flex-wrap: nowrap/);
});