import { it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createChatSwipeContinuationStore } from '../server/services/chatSwipeContinuationStore.js';
import {
  saveUserSwipeContinuation,
  loadUserSwipeContinuation,
  selectUserSwipeContinuation,
} from '../server/services/chatSwipeContinuations.js';

async function fixture(t) {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-user-swipes-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  return createChatSwipeContinuationStore({ directory });
}

it('switches three user variants repeatedly with independent complete continuations', async (t) => {
  const store = await fixture(t);
  const user = { is_user: true, mes: 'A', swipes: ['A', 'B', 'C'], swipe_id: 0 };
  const messages = [{ mes: 'Shared intro' }, user, { mes: 'Reply A' }];
  for (const swipeId of [1, 2]) {
    assert.equal(await selectUserSwipeContinuation(messages, 1, swipeId, store), true);
    user.swipe_id = swipeId;
    user.mes = user.swipes[swipeId];
    assert.equal(messages.length, 2);
    messages.push({ mes: `Reply ${user.mes}` });
  }
  for (const swipeId of [0, 1, 2, 0]) {
    await selectUserSwipeContinuation(messages, 1, swipeId, store);
    user.swipe_id = swipeId;
    user.mes = user.swipes[swipeId];
    assert.equal(messages[0].mes, 'Shared intro');
    assert.equal(messages[2].mes, `Reply ${user.mes}`);
  }
});

it('preserves the active history when selecting the same variant or a corrupt destination', async (t) => {
  const store = await fixture(t);
  const messages = [{ is_user: true, swipe_id: 0, swipes: ['A', 'B'] }, { mes: 'Reply A' }];
  const original = structuredClone(messages);
  assert.equal(await selectUserSwipeContinuation(messages, 0, 0, store), false);
  assert.deepEqual(messages, original);
  messages[0].swipe_info = [null, { extra: { nexustavern: { continuation: 'a'.repeat(64) } } }];
  const beforeFailure = structuredClone(messages);
  await assert.rejects(selectUserSwipeContinuation(messages, 0, 1, store), { code: 'ENOENT' });
  assert.deepEqual(messages, beforeFailure);
});

it('restores nested user swipes with all of their saved continuations', async (t) => {
  const store = await fixture(t);
  const parent = { is_user: true, swipes: ['A', 'B'], swipe_id: 0 };
  const nested = { is_user: true, swipes: ['X', 'Y'], swipe_id: 0 };
  const messages = [parent, { mes: 'Reply A' }, nested, { mes: 'Reply X' }];
  await selectUserSwipeContinuation(messages, 2, 1, store);
  nested.swipe_id = 1;
  messages.push({ mes: 'Reply Y' });
  await selectUserSwipeContinuation(messages, 0, 1, store);
  parent.swipe_id = 1;
  messages.push({ mes: 'Reply B' });
  await selectUserSwipeContinuation(messages, 0, 0, store);
  parent.swipe_id = 0;
  assert.equal(messages[3].mes, 'Reply Y');
  await selectUserSwipeContinuation(messages, 2, 0, store);
  assert.equal(messages[3].mes, 'Reply X');
});

it('saves outgoing tails without changing text, metadata or the active history', async (t) => {
  const store = await fixture(t);
  const message = { is_user: true, mes: 'Original', extra: { custom: 1 }, swipe_id: 0 };
  const messages = [message, { mes: 'Reply', extra: { reasoning: 'Thoughts' } }];
  await saveUserSwipeContinuation(messages, 0, store);
  assert.equal(message.mes, 'Original');
  assert.deepEqual(message.extra, { custom: 1 });
  assert.deepEqual(await loadUserSwipeContinuation(message, 0, store), messages.slice(1));
  assert.deepEqual(await loadUserSwipeContinuation(message, 1, store), []);
});

it('switches non-greeting AI message variants with independent continuations while keeping index 0 greeting excluded', async (t) => {
  const store = await fixture(t);
  const intro = { is_user: false, mes: 'Greeting 1', swipes: ['Greeting 1', 'Greeting 2'], swipe_id: 0 };
  const aiReply = { is_user: false, mes: 'AI Reply A', swipes: ['AI Reply A', 'AI Reply B'], swipe_id: 0 };
  const messages = [
    intro,
    { is_user: true, mes: 'User prompt' },
    aiReply,
    { is_user: true, mes: 'Follow-up after A' },
    { is_user: false, mes: 'Next AI after A' },
  ];

  // Greeting at index 0 does not trigger continuation branching
  assert.equal(await selectUserSwipeContinuation(messages, 0, 1, store), false);
  assert.equal(messages.length, 5);

  // Switching AI message at index 2 saves the tail for swipe 0 and truncates for unvisited swipe 1
  assert.equal(await selectUserSwipeContinuation(messages, 2, 1, store), true);
  aiReply.swipe_id = 1;
  aiReply.mes = aiReply.swipes[1];
  assert.equal(messages.length, 3);

  messages.push({ is_user: true, mes: 'Follow-up after B' });
  assert.equal(await selectUserSwipeContinuation(messages, 2, 0, store), true);
  aiReply.swipe_id = 0;
  aiReply.mes = aiReply.swipes[0];
  assert.equal(messages.length, 5);
  assert.equal(messages[3].mes, 'Follow-up after A');
  assert.equal(messages[4].mes, 'Next AI after A');

  assert.equal(await selectUserSwipeContinuation(messages, 2, 1, store), true);
  aiReply.swipe_id = 1;
  aiReply.mes = aiReply.swipes[1];
  assert.equal(messages.length, 4);
  assert.equal(messages[3].mes, 'Follow-up after B');
});