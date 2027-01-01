import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { getMessageStructureKeyframes, resolveMessageStructureMotionTokens } from '../src/core/chats/messageStructureMotion.js';
import { reconcileDuplicatedMessages } from '../src/core/chats/messageStructure.js';

test('adjacent moves animate both cards from their previous positions without opacity changes', () => {
  assert.deepEqual(getMessageStructureKeyframes(100, 300), [
    { transform: 'translateY(-200px)' }, { transform: 'translateY(0px)' },
  ]);
  assert.deepEqual(getMessageStructureKeyframes(300, 100), [
    { transform: 'translateY(200px)' }, { transform: 'translateY(0px)' },
  ]);
  assert.equal(getMessageStructureKeyframes(100, 100.5), null);
  assert.equal(getMessageStructureKeyframes(undefined, 100), null);
});

test('duplicates fade in with a small vertical offset and use existing M3 motion tokens', () => {
  assert.deepEqual(getMessageStructureKeyframes(undefined, 200, true), [
    { opacity: 0, transform: 'translateY(12px)' }, { opacity: 1, transform: 'translateY(0px)' },
  ]);
  const style = { getPropertyValue: (key) => key.includes('duration') ? '250ms' : 'cubic-bezier(0.2, 0, 0, 1)' };
  assert.deepEqual(resolveMessageStructureMotionTokens(style), { duration: 250, easing: 'cubic-bezier(0.2, 0, 0, 1)' });
  assert.equal(resolveMessageStructureMotionTokens({ getPropertyValue: () => '0.25s' }).duration, 250);
});

test('duplicate shifts existing identities and gives the inserted card its own identity', () => {
  const previous = [{ index: 1, id: 'user' }, { index: 2, id: 'reply' }, { index: 3, id: 'tail' }];
  const incoming = [1, 2, 3, 4].map((index) => ({ index, id: `msg-${index}` }));
  const next = reconcileDuplicatedMessages(previous, incoming, 2);
  assert.equal(next[0].id, 'user');
  assert.equal(next[2].id, 'reply');
  assert.equal(next[3].id, 'tail');
  assert.equal(new Set(next.map((message) => message.id)).size, 4);
  assert.deepEqual(previous.map((message) => message.index), [1, 2, 3]);
});

test('structural motion respects reduced motion and cleans up animations on scope changes', async () => {
  const source = await fs.readFile(new URL('../src/features/chat/useMessageStructureMotion.js', import.meta.url), 'utf8');
  assert.match(source, /prefers-reduced-motion: reduce/);
  assert.match(source, /return cancelAnimations/);
  assert.match(source, /pending.scopeKey !== scopeKey/);
  assert.match(source, /useLayoutEffect/);
  assert.match(source, /onBeforeCommit: \(result\) => captureCommit\('duplicate', result, index\)/);
  assert.match(source, /onBeforeCommit: \(result\) => captureCommit\('move', result, index\)/);
  assert.match(source, /scrollTop = pending.scrollTop \+ anchorDelta/);
});

test('structural updates retain loaded history outside the returned server window', () => {
  const previous = Array.from({ length: 140 }, (_, index) => ({ index, id: `saved-${index}` }));
  const incoming = Array.from({ length: 20 }, (_, offset) => ({ index: offset + 40, id: `msg-${offset + 40}` }));
  const next = reconcileDuplicatedMessages(previous, incoming, 45);
  assert.equal(next.length, 141);
  assert.equal(next[0].id, 'saved-0');
  assert.equal(next.at(-1).id, 'saved-139');
  assert.equal(next.at(-1).index, 140);
});