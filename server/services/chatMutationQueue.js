const pendingMutations = new Map();

/** Serialize read-modify-write operations for one chat without blocking other chats. */
export async function withChatMutation(filePath, mutate) {
  const key = filePath.toLowerCase();
  const previous = pendingMutations.get(key) || Promise.resolve();
  const current = previous.catch(() => {}).then(mutate);
  pendingMutations.set(key, current);
  try {
    return await current;
  } finally {
    if (pendingMutations.get(key) === current) pendingMutations.delete(key);
  }
}