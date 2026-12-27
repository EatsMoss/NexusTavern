import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { intersectMessageViewport, reconcileDeletedMessages } from '../src/core/chats/messageDeletion.js';

const viewport = { left: 100, top: 100, right: 500, bottom: 600 };

test('offscreen messages above, below and beside the chat never qualify for deletion motion', () => {
  for (const rect of [
    { left: 100, top: -100, right: 500, bottom: 100 },
    { left: 100, top: 600, right: 500, bottom: 900 },
    { left: 0, top: 100, right: 100, bottom: 300 },
    { left: 500, top: 100, right: 700, bottom: 300 },
    { left: 100, top: 200, right: 100, bottom: 200 },
  ]) assert.equal(intersectMessageViewport(rect, viewport), null);
});

test('partially visible tall messages animate only their visible intersection', () => {
  assert.deepEqual(intersectMessageViewport({ left: 50, top: -1000, right: 700, bottom: 3000 }, viewport), {
    ...viewport, width: 400, height: 500,
  });
  assert.deepEqual(intersectMessageViewport({ left: 100, top: 550, right: 500, bottom: 900 }, viewport), {
    left: 100, top: 550, right: 500, bottom: 600, width: 400, height: 50,
  });
});

test('batch deletion preserves loaded history and survivor identities across shifted indices', () => {
  const previous = Array.from({ length: 140 }, (_, index) => ({ index, id: `old-${index}` }));
  const incoming = Array.from({ length: 20 }, (_, index) => ({ index, id: `server-${index}`, text: 'Updated' }));
  const next = reconcileDeletedMessages(previous, incoming, [10, 2, 10]);
  assert.equal(next.length, 138);
  assert.equal(next[2].id, 'old-3');
  assert.equal(next[9].id, 'old-11');
  assert.equal(next[9].text, 'Updated');
  assert.equal(next.at(-1).id, 'old-139');
  assert.equal(new Set(next.map(({ id }) => id)).size, next.length);
  assert.equal(previous[3].index, 3);
});

test('tail deletion removes every selected message without reviving old cards', () => {
  const previous = Array.from({ length: 10 }, (_, index) => ({ index, id: `old-${index}` }));
  assert.deepEqual(reconcileDeletedMessages(previous, [], [5, 6, 7, 8, 9]), previous.slice(0, 5));
  assert.deepEqual(reconcileDeletedMessages(previous, [], previous.map(({ index }) => index)), []);
});

test('visibility is checked before exit motion, and scope and scroll changes clean up', async () => {
  const hook = await fs.readFile(new URL('../src/features/chat/useMessageDeletionMotion.jsx', import.meta.url), 'utf8');
  assert.ok(hook.indexOf('if (!intersectMessageViewport(slot.getBoundingClientRect(), viewport)) continue') < hook.indexOf('visible.push'));
  assert.match(hook, /if \(!visible.length\)/);
  assert.match(hook, /document.hidden/);
  assert.match(hook, /scopeRef.current === scopeKey/);
  assert.match(hook, /animations.map\(\(animation\) => animation.finished/);
  assert.doesNotMatch(hook, /createPortal|canvas|cloneNode|requestAnimationFrame/);
  assert.match(hook, /removeEventListener\('scroll'/);
  assert.match(hook, /pendingRef.current\?\.finish\(false\)/);
  assert.match(hook, /useLayoutEffect/);
  assert.match(hook, /!animation.effect\?\.target\?\.isConnected/);
  assert.match(hook, /if \(!ok \|\| scopeRef.current !== scopeKey\)/);
  const workspace = await fs.readFile(new URL('../src/features/chat/useChatMessageMutations.js', import.meta.url), 'utf8');
  const deletion = workspace.slice(workspace.indexOf('const commitMessageDeletion'), workspace.indexOf('const handleSaveEditedMessage'));
  assert.doesNotMatch(deletion, /openChatFileWindow|setLoadingChat/);
  assert.match(deletion, /await options.onBeforeCommit\?\.\(indices\)/);
  assert.match(deletion, /chatWindowSeqRef.current !== reqSeq/);
});

test('deletion reflow uses screen positions to include scroll clamping and both old and new visibility', async () => {
  const source = await fs.readFile(new URL('../src/features/chat/useMessageStructureMotion.js', import.meta.url), 'utf8');
  assert.match(source, /screenPositions.set\(node.dataset.messageId, rect.top\)/);
  assert.match(source, /!pending.visibleIds.has\(node.dataset.messageId\)/);
  assert.match(source, /getMessageStructureKeyframes\(pending.screenPositions.get\(node.dataset.messageId\), node.getBoundingClientRect\(\).top\)/);
});