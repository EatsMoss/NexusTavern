import test from 'node:test';
import assert from 'node:assert/strict';
import { execFileSync } from 'node:child_process';
import { formatMessageTimestamp, formatMessageDay, buildMessageDaySeparators } from '../src/core/messages/messageTimestamp.js';
import { getLocalDaySnapshot, subscribeLocalDay } from '../src/core/hooks/useLocalDay.js';

const now = new Date(2026, 11, 26, 14, 0);
const format = (value) => formatMessageTimestamp(value);

test('today shows only padded 24-hour time, retaining a full accessible timestamp', () => {
  const date = new Date(2026, 11, 26, 9, 7, 12);
  const metadata = format(date.toISOString());
  assert.equal(metadata.label, '09:07');
  assert.equal(metadata.dateTime, date.toISOString());
  assert.match(metadata.fullLabel, /December 26, 2026/);
  assert.match(metadata.fullLabel, /09:07:12/);
  assert.equal(format(new Date(2026, 11, 26, 0, 0)).label, '00:00');
  assert.equal(format(new Date(2026, 11, 26, 23, 59)).label, '23:59');
});

test('yesterday and older messages show only time in the footer, retaining the full tooltip date', () => {
  assert.equal(format(new Date(2026, 11, 25, 23, 59)).label, '23:59');
  for (const date of [new Date(2026, 10, 30, 12, 5), new Date(2025, 11, 31, 12, 5)]) {
    assert.equal(format(date).label, '12:05');
    assert.ok(format(date).fullLabel.includes(String(date.getFullYear())));
  }
});

test('calendar separators use Today, Yesterday and dates with a year only outside the current year', () => {
  for (const [date, label, dateTime] of [
    [new Date(2026, 11, 26, 14), 'Today', '2026-12-26'],
    [new Date(2026, 11, 25, 23, 59), 'Yesterday', '2026-12-25'],
    [new Date(2026, 11, 24, 16, 40), 'Dec 24', '2026-12-24'],
    [new Date(2026, 4, 1, 9, 30), 'May 1', '2026-05-01'],
    [new Date(2025, 11, 24, 16, 40), 'Dec 24, 2025', '2025-12-24'],
    [new Date(2027, 0, 1, 16, 40), 'Jan 1, 2027', '2027-01-01'],
  ]) assert.deepEqual(formatMessageDay(date, now), { label, dateTime });
  assert.equal(formatMessageDay(new Date(2026, 10, 30), new Date(2026, 11, 1)).label, 'Yesterday');
  assert.equal(formatMessageDay(new Date(2025, 11, 31), new Date(2026, 0, 1)).label, 'Yesterday');
});

test('SillyTavern, embedded and epoch dates receive the same format without mutating data', () => {
  const date = new Date(2026, 11, 26, 21, 42, 0, 123);
  for (const value of [
    'December 26, 2026 9:42pm', 'December 26, 2026 9:42PM',
    '2026-12-26 @21h 42m 0s 123ms', date.toISOString(),
    date.getTime(), String(date.getTime()), Math.floor(date.getTime() / 1000),
  ]) {
    assert.equal(format(value).label, '21:42', String(value));
  }
  assert.equal(format('December 26, 2026 12:05am').label, '00:05');
  assert.equal(format('December 26, 2026 12:05pm').label, '12:05');
  assert.equal(format('2026-12-26 @9h 7m 0s').label, '09:07');
  const original = date.getTime();
  format(date);
  assert.equal(date.getTime(), original);
});

test('invalid or missing dates never fabricate send times or calendar separators', () => {
  for (const value of [undefined, null, '', 'Saved', 'Intro', 'Now', 'not a date', new Date(NaN), '25:00', '21:60',
    '2026-02-30 @9h 7m 0s', '2026-12-26 @25h 7m 0s']) {
    assert.deepEqual(format(value), { label: '', fullLabel: '', dateTime: '' });
    assert.equal(formatMessageDay(value, now), null);
  }
  for (const [value, label] of [['21:42', '21:42'], ['9:07', '09:07']]) {
    assert.deepEqual(format(value), { label, fullLabel: '', dateTime: '' });
    assert.equal(formatMessageDay(value, now), null);
  }
});

test('offset timestamps and DST transitions use the viewer calendar, not a 24-hour cutoff', () => {
  const moduleUrl = new URL('../src/core/messages/messageTimestamp.js', import.meta.url).href;
  execFileSync(process.execPath, ['--input-type=module', '-e', `
    import assert from 'node:assert/strict';
    import { formatMessageTimestamp as format, formatMessageDay as day } from ${JSON.stringify(moduleUrl)};
    assert.equal(format('2026-12-27T02:15:00+02:00', new Date(2026, 11, 26, 22)).label, '19:15');
    assert.equal(day('2026-12-27T02:15:00+02:00', new Date(2026, 11, 26, 22)).dateTime, '2026-12-26');
    assert.equal(day(new Date(2026, 2, 8, 0, 30), new Date(2026, 2, 9, 0, 15)).label, 'Yesterday');
    assert.equal(day(new Date(2026, 9, 31, 23, 30), new Date(2026, 10, 2, 0, 15)).label, 'Oct 31');
    assert.equal(day(new Date(2026, 10, 1, 0, 30), new Date(2026, 10, 2, 0, 15)).label, 'Yesterday');
  `], { env: { ...process.env, TZ: 'America/New_York' }, encoding: 'utf8' });
});

test('separators mark consecutive local-day groups without changing message data or order', () => {
  const messages = [
    { id: 'old', time: new Date(2025, 11, 1).toISOString() },
    { id: 'old-2', time: new Date(2025, 11, 1, 16).toISOString(), isUser: true },
    { id: 'yesterday', time: new Date(2026, 11, 25).toISOString() },
    { id: 'unknown', time: 'Saved' },
    { id: 'yesterday-2', time: new Date(2026, 11, 25, 23).toISOString() },
    { id: 'today', time: new Date(2026, 11, 26, 9).toISOString(), attachments: [] },
    { id: 'today-2', time: new Date(2026, 11, 26, 10).toISOString(), plugin: {} },
    { id: 'earlier-day', time: new Date(2026, 11, 25, 20).toISOString() },
  ];
  const original = structuredClone(messages);
  assert.deepEqual(buildMessageDaySeparators(messages, now).map((day) => day?.label || null),
    ['Dec 1, 2025', null, 'Yesterday', null, null, 'Today', null, 'Yesterday']);
  assert.deepEqual(messages, original);
  assert.deepEqual(buildMessageDaySeparators([], now), []);
});

test('pagination repositions the leading day marker and never duplicates it within a loaded day', () => {
  const messages = Array.from({ length: 5 }, (_, index) => ({ id: index,
    time: new Date(2026, 11, index < 3 ? 25 : 26, index + 9).toISOString() }));
  assert.deepEqual(buildMessageDaySeparators(messages.slice(2), now).map((day) => day?.label || null),
    ['Yesterday', 'Today', null]);
  assert.deepEqual(buildMessageDaySeparators(messages, now).map((day) => day?.label || null),
    ['Yesterday', null, null, 'Today', null]);
  assert.deepEqual(buildMessageDaySeparators(messages.slice(0, 2), now).map((day) => day?.label || null),
    ['Yesterday', null]);
});

test('live tails with no persisted date use Today without reclassifying undated history', () => {
  const messages = [{ time: 'Intro' }, { time: 'Now', isStreaming: true }, { time: 'Now', isStreaming: true }];
  assert.deepEqual(buildMessageDaySeparators(messages, now),
    [null, { label: 'Today', dateTime: '2026-12-26' }, null]);
  const saved = [{ time: new Date(2026, 11, 26, 23, 59).toISOString() }];
  assert.equal(buildMessageDaySeparators(saved, new Date(2026, 11, 27))[0].label, 'Yesterday');
});

test('local-day subscriptions are safe without a browser', () => {
  assert.doesNotThrow(() => subscribeLocalDay(() => {})());
  const day = new Date(getLocalDaySnapshot());
  assert.equal(day.getHours(), 0);
  assert.equal(day.getMinutes(), 0);
});

test('one shared midnight timer refreshes all messages and cleans up after unmount', (t) => {
  const previousWindow = globalThis.window;
  const previousDocument = globalThis.document;
  const window = new EventTarget();
  const document = new EventTarget();
  globalThis.window = window;
  globalThis.document = document;
  t.mock.timers.enable({ apis: ['Date', 'setTimeout'], now: new Date(2026, 11, 26, 23, 59, 59).getTime() });
  const unsubscribers = [];
  try {
    let scheduled = 0;
    const nativeTimeout = globalThis.setTimeout;
    t.mock.method(globalThis, 'setTimeout', (...args) => { scheduled++; return nativeTimeout(...args); });
    const updates = [0, 0];
    const initialDay = getLocalDaySnapshot();
    unsubscribers.push(subscribeLocalDay(() => updates[0]++));
    unsubscribers.push(subscribeLocalDay(() => updates[1]++));
    assert.equal(scheduled, 1, 'All messages share a single timer');
    t.mock.timers.tick(1000);
    assert.deepEqual(updates, [1, 1]);
    assert.notEqual(getLocalDaySnapshot(), initialDay);
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
    assert.deepEqual(updates, [1, 1], 'Same-day focus does not rerender the feed');
    t.mock.timers.setTime(new Date(2026, 11, 29, 10).getTime());
    document.dispatchEvent(new Event('visibilitychange'));
    assert.deepEqual(updates, [2, 2], 'Returning from sleep refreshes the day immediately');
    unsubscribers.shift()();
    t.mock.timers.setTime(new Date(2026, 11, 30, 10).getTime());
    window.dispatchEvent(new Event('focus'));
    assert.deepEqual(updates, [2, 3]);
    unsubscribers.shift()();
    const schedulesAtUnmount = scheduled;
    t.mock.timers.tick(86400000);
    window.dispatchEvent(new Event('focus'));
    document.dispatchEvent(new Event('visibilitychange'));
    assert.deepEqual(updates, [2, 3]);
    assert.equal(scheduled, schedulesAtUnmount, 'The timer and browser listeners are removed');
  } finally {
    unsubscribers.forEach((unsubscribe) => unsubscribe());
    t.mock.restoreAll();
    t.mock.timers.reset();
    if (previousWindow === undefined) delete globalThis.window;
    else globalThis.window = previousWindow;
    if (previousDocument === undefined) delete globalThis.document;
    else globalThis.document = previousDocument;
  }
});