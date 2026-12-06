/** Bounded LRU for numeric estimates; UTF-16 key storage is conservatively budgeted. */
export function createTokenEstimateCache({ maxEntries = 2048, maxBytes = 2 * 1024 * 1024 } = {}) {
  if (!Number.isSafeInteger(maxEntries) || maxEntries < 0 ||
      !Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new Error('Invalid token estimate cache limits');
  }
  const entries = new Map();
  let bytes = 0;
  let hits = 0;
  let misses = 0;
  return {
    get(key) {
      const entry = entries.get(key);
      if (!entry) {
        misses += 1;
        return undefined;
      }
      hits += 1;
      entries.delete(key);
      entries.set(key, entry);
      return entry.value;
    },
    set(key, value) {
      const size = key.length * 2 + 128;
      if (maxEntries === 0 || size > maxBytes) return;
      const previous = entries.get(key);
      if (previous) {
        bytes -= previous.size;
        entries.delete(key);
      }
      while (entries.size >= maxEntries || bytes + size > maxBytes) {
        const oldest = entries.keys().next().value;
        bytes -= entries.get(oldest).size;
        entries.delete(oldest);
      }
      entries.set(key, { value, size });
      bytes += size;
    },
    clear() {
      entries.clear();
      bytes = 0;
      hits = 0;
      misses = 0;
    },
    getStats() {
      return { entries: entries.size, bytes, hits, misses };
    },
  };
}