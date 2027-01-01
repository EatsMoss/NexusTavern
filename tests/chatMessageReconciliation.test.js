import { it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import vm from 'node:vm';
import { reconcileChatMessages } from '../src/core/chats/messageReconciliation.js';

const workspace = ['useChatMessageMutations.js', 'useChatAttachments.js', 'useChatWindow.js'].map((file) => fs.readFileSync(new URL(`../src/features/chat/${file}`, import.meta.url), 'utf8')).join('\n');
const card = fs.readFileSync(new URL('../src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx', import.meta.url), 'utf8');

it('reuses unchanged API message objects but never changed content, metadata or identity', () => {
  const previous = [{ id: 'msg-1', index: 1, text: 'Hello', swipeId: 0, reasoning: 'Thought',
    attachments: [{ url: '/a.png', metadata: { width: 10 } }], tokenUsage: { total: 12 } }];
  assert.equal(reconcileChatMessages(previous, structuredClone(previous))[0], previous[0]);
  for (const mutate of [
    (m) => { m.text = 'Other'; },
    (m) => { m.reasoning = 'Other'; },
    (m) => { m.swipeId = 1; },
    (m) => { m.attachments[0].metadata.width = 20; },
    (m) => { m.tokenUsage.total = 13; },
    (m) => { m.id = 'other-chat'; },
    (m) => { m.isStreaming = true; },
    (m) => { delete m.reasoning; },
  ]) {
    const incoming = structuredClone(previous);
    mutate(incoming[0]);
    assert.equal(reconcileChatMessages(previous, incoming)[0], incoming[0]);
  }
  const next = { id: 'msg-2', index: 2, text: 'New tail' };
  assert.deepEqual(reconcileChatMessages(previous, [next]), [next]);
  assert.deepEqual(reconcileChatMessages(previous, []), []);
});

it('memoizes mutation callbacks with explicit dependencies and reconciles continuation responses', () => {
  for (const name of ['handleSwipeMessage', 'handleSaveEditedMessage', 'handleDeleteMessage', 'handleRemoveMessageAttachment']) {
    assert.match(workspace, new RegExp(`const ${name} = useCallback\\(async`));
  }
  assert.match(workspace, /reconcileChatMessages\(prev, mapped\)/);
});

it('uses ResizeObserver border-box height without another geometry read and preserves fallback', () => {
  const start = card.indexOf('const measurePane = (entries = []) => {');
  const source = card.slice(start, card.indexOf('measurePane();', start));
  let reads = 0;
  const height = { current: 0 };
  const measure = vm.runInNewContext(`${source}\nmeasurePane;`, {
    paneEl: { getBoundingClientRect: () => { reads += 1; return { height: 120.2 }; } },
    liveSwipeHeightRef: height,
  });
  measure([{ borderBoxSize: [{ blockSize: 200.3 }] }]);
  assert.equal(height.current, 201);
  assert.equal(reads, 0);
  measure([{ borderBoxSize: { blockSize: 180 } }]);
  assert.equal(height.current, 180);
  measure();
  assert.equal(height.current, 121);
  assert.equal(reads, 1);
  measure([{ borderBoxSize: [{ blockSize: 0 }] }]);
  assert.equal(height.current, 121, 'An offscreen zero must not erase the last measured height');
});

it('retains memo invalidation for depth, editor shortcuts, controls and streaming', () => {
  const source = card.slice(card.indexOf('function areMessagesEquivalent('), card.indexOf('export const ChatMessageCard = memo('));
  const equal = vm.runInNewContext(`${source}\nareChatMessageCardPropsEqual;`);
  const props = { message: { id: 'msg-1', index: 1, text: 'Hi' }, depth: 1, actionsDisabled: false };
  assert.equal(equal(props, { ...props }), true);
  for (const changed of [{ depth: 2 }, { actionsDisabled: true }, { submitShortcutMode: 'ctrl-enter' },
    { isLast: true }, { renderMessageSurface: (content) => content },
    { portraitScale: 50 }, { portraitScale: 85 },
    { renderContentSurface: (content) => content }, { charAvatarUrl: '/updated.png' },
    { message: { ...props.message, isStreaming: true } }, { onSaveEdit: () => {} }]) {
    assert.equal(equal(props, { ...props, ...changed }), false);
  }
});