import { chatSwipeContinuationStore } from './chatSwipeContinuationStore.js';

export function getActiveSwipeId(message) {
  const count = Math.max(1, message.swipes?.length || 1);
  return Math.max(0, Math.min(Number(message.swipe_id) || 0, count - 1));
}

export function canPersistSwipeContinuation(message, index) {
  return Boolean(message && (message.is_user || index > 0));
}

function ensureSwipeInfo(message, swipeId) {
  if (!Array.isArray(message.swipe_info)) message.swipe_info = [];
  message.swipe_info[swipeId] ||= { send_date: message.send_date, extra: {} };
  message.swipe_info[swipeId].extra ||= {};
  return message.swipe_info[swipeId];
}

/** Save only the outgoing tail before changing the active swipe variant. */
export async function saveUserSwipeContinuation(messages, index, store = chatSwipeContinuationStore) {
  const message = messages[index];
  if (!canPersistSwipeContinuation(message, index)) return;
  const reference = await store.save(messages.slice(index + 1));
  const info = ensureSwipeInfo(message, getActiveSwipeId(message));
  info.extra.nexustavern = { ...info.extra.nexustavern, continuation: reference };
}

/** Missing references in older chats mean an unvisited, empty continuation. */
export async function loadUserSwipeContinuation(message, swipeId, store = chatSwipeContinuationStore) {
  const reference = message.swipe_info?.[swipeId]?.extra?.nexustavern?.continuation ?? null;
  return store.load(reference);
}

export async function selectUserSwipeContinuation(messages, index, swipeId, store = chatSwipeContinuationStore) {
  const message = messages[index];
  if (!canPersistSwipeContinuation(message, index) || getActiveSwipeId(message) === swipeId) return false;
  // Read first: a missing or corrupt destination must not alter the active chat.
  const tail = await loadUserSwipeContinuation(message, swipeId, store);
  await saveUserSwipeContinuation(messages, index, store);
  messages.length = index + 1;
  for (const item of tail) messages.push(item);
  return true;
}