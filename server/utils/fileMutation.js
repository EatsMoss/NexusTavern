import path from 'node:path';
import { AsyncLocalStorage } from 'node:async_hooks';

const pending = new Map();
const heldLocks = new AsyncLocalStorage();
export async function drainFileMutations() {
  while (pending.size) await Promise.allSettled([...pending.values()]);
}
export function normalizeFileResource(filename) {
  const resolved = path.resolve(filename);
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved;
}

/** Serialize the entire transaction, recover after rejection, and allow nested calls on its resource. */
export function withFileMutation(filename, mutate) {
  const key = normalizeFileResource(filename);
  const held = heldLocks.getStore();
  if (held?.get(key)?.active) return Promise.resolve().then(mutate);
  const previous = pending.get(key) || Promise.resolve();
  const current = previous.catch(() => {}).then(() => {
    const token = { active: true };
    const context = new Map(held || []); context.set(key, token);
    return heldLocks.run(context, async () => {
      try { return await mutate(); } finally { token.active = false; }
    });
  });
  pending.set(key, current);
  current.then(() => cleanup(), () => cleanup());
  function cleanup() { if (pending.get(key) === current) pending.delete(key); }
  return current;
}

/** Acquire several resources in deterministic order for rename/restore operations. */
export function withFileMutations(filenames, mutate) {
  const keys = [...new Set(filenames.map(normalizeFileResource))].sort();
  const acquire = (index) => index === keys.length ? mutate() : withFileMutation(keys[index], () => acquire(index + 1));
  return acquire(0);
}