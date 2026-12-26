import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import { getCompactTabsWidth } from '../src/ui/molecules/BookmarkRibbons/compactTabGeometry.js';

const tab = (overrides = {}) => ({
  padding: 16, iconWidth: 16, labelWidth: 35, countWidth: 0, contentGap: 4, actionWidth: 0, ...overrides,
});

test('compact tab geometry includes full labels, counts, spacing and optional trailing actions', () => {
  assert.equal(getCompactTabsWidth([tab()]), 71);
  assert.equal(getCompactTabsWidth([tab(), tab({ labelWidth: 45, countWidth: 22 })]), 178);
  assert.equal(getCompactTabsWidth([tab(), tab({ labelWidth: 45, countWidth: 22, actionWidth: 28 })], 8), 214);
  assert.equal(getCompactTabsWidth([]), 0);
  assert.equal(getCompactTabsWidth([tab({ iconWidth: 0, labelWidth: 40 })]), 56);
});

test('the compact label hook restores on widening and measures scaled fonts and changing counts without feedback', () => {
  const source = readFileSync(new URL('../src/ui/molecules/BookmarkRibbons/useCompactTabLabels.js', import.meta.url), 'utf8');
  const icon = { width: 16 };
  const label = { width: 35 };
  const count = { width: 22 };
  for (const element of [icon, label, count]) element.getBoundingClientRect = () => ({ width: element.width });
  const content = { styles: { columnGap: '4px' } };
  const button = {
    styles: { paddingLeft: '8px', paddingRight: '8px' },
    closest: () => null,
    querySelector: (selector) => ({
      '.bb-m3-tab__content': content, '.bb-m3-tab__icon': icon,
      '.bb-m3-tab__title': label, '.bb-m3-tab__count': count,
    })[selector],
  };
  const track = {
    clientWidth: 97,
    styles: { columnGap: '0', paddingLeft: '0', paddingRight: '0' },
    matches: () => true,
    querySelectorAll: (selector) => selector === '.bb-m3-tab' ? [button] : [icon, label, count],
  };
  let measure;
  let state;
  let cleanup;
  let disconnected = false;
  const observed = [];
  const listeners = new Map();
  const context = {
    getCompactTabsWidth,
    useRef: () => ({ current: track }),
    useState: () => [false, (next) => { state = next; }],
    useLayoutEffect: (effect) => { cleanup = effect(); },
    getComputedStyle: (element) => element.styles,
    ResizeObserver: class {
      constructor(callback) { measure = callback; }
      observe(element) { observed.push(element); }
      disconnect() { disconnected = true; }
    },
    window: {
      addEventListener: (type, callback) => listeners.set(type, callback),
      removeEventListener: (type) => listeners.delete(type),
    },
  };
  vm.runInNewContext(source.slice(source.indexOf('/**')).replace('export function', 'function'), context);
  context.useCompactTabLabels(true);
  assert.equal(state, false, 'exact fits retain full labels');
  track.clientWidth = 96;
  measure();
  assert.equal(state, true, 'narrower strips collapse labels');
  measure();
  assert.equal(state, true, 'retained label geometry prevents collapse/restore oscillation');
  track.clientWidth = 100;
  measure();
  assert.equal(state, false, 'widening restores labels');
  label.width = 70;
  measure();
  assert.equal(state, true, 'scaled fonts are measured without viewport breakpoints');
  label.width = 35;
  count.width = 50;
  measure();
  assert.equal(state, true, 'growing counters participate in the fit decision');
  assert.deepEqual(observed, [track, icon, label, count]);
  cleanup();
  assert.equal(disconnected, true);
  assert.equal(listeners.size, 0);
  measure = undefined;
  context.useCompactTabLabels(false);
  assert.equal(measure, undefined, 'default instances do not create observers');
});

test('compact label measurements observe their own strip, retain hidden geometry and clean up', () => {
  const source = readFileSync(new URL('../src/ui/molecules/BookmarkRibbons/useCompactTabLabels.js', import.meta.url), 'utf8');
  assert.match(source, /enabled && labelsHidden/);
  assert.match(source, /if \(!enabled \|\| !track\) return undefined/);
  assert.match(source, /naturalWidth > availableWidth \+ 0\.5/);
  assert.match(source, /observer\?\.observe\(track\)/);
  assert.match(source, /bb-m3-tab__title, \.bb-m3-tab__icon, \.bb-m3-tab__count/);
  assert.match(source, /observer\?\.disconnect\(\)/);
  assert.match(source, /window.removeEventListener\('resize', measure\)/);
  assert.doesNotMatch(source, /scrollWidth|window.innerWidth|setTimeout/);
});