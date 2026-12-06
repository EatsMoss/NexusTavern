import fs from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { NEXUSTAVERN_DIR } from '../utils/paths.js';
import { safeWriteFileAtomic } from '../utils/safeWriteFile.js';

const REFERENCE_PATTERN = /^[a-f0-9]{64}$/;
export const MAX_CONTINUATION_CACHE_ENTRIES = 24;
export const MAX_CONTINUATION_CACHE_BYTES = 8 * 1024 * 1024;

function validateMessages(messages) {
  if (!Array.isArray(messages) || messages.some((message) =>
    !message || typeof message !== 'object' || Array.isArray(message))) {
    throw new Error('Swipe continuation must contain message objects');
  }
}

/**
 * Immutable, content-addressed tails. References belong to individual swipes;
 * the shared prefix and active chat are never copied into this store.
 * Constructing a store performs no disk reads or directory creation.
 */
export function createChatSwipeContinuationStore({
  directory = path.join(NEXUSTAVERN_DIR, 'chat-swipe-continuations'),
  maxEntries = MAX_CONTINUATION_CACHE_ENTRIES,
  maxBytes = MAX_CONTINUATION_CACHE_BYTES,
} = {}) {
  if (!Number.isInteger(maxEntries) || maxEntries < 0 ||
      !Number.isSafeInteger(maxBytes) || maxBytes < 0) {
    throw new Error('Invalid swipe continuation cache limits');
  }
  const cache = new Map();
  let cacheBytes = 0;

  function resolveReference(reference) {
    if (typeof reference !== 'string' || !REFERENCE_PATTERN.test(reference)) {
      throw new Error('Invalid swipe continuation reference');
    }
    return path.join(directory, `${reference}.json`);
  }

  function remember(reference, serialized) {
    const size = Buffer.byteLength(serialized, 'utf8');
    if (cache.has(reference)) {
      cacheBytes -= cache.get(reference).size;
      cache.delete(reference);
    }
    if (maxEntries === 0 || size > maxBytes) return;
    while (cache.size >= maxEntries || cacheBytes + size > maxBytes) {
      const oldest = cache.keys().next().value;
      cacheBytes -= cache.get(oldest).size;
      cache.delete(oldest);
    }
    cache.set(reference, { serialized, size });
    cacheBytes += size;
  }

  return {
    async save(messages) {
      validateMessages(messages);
      if (messages.length === 0) return null;
      const serialized = JSON.stringify({ version: 1, messages });
      const reference = crypto.createHash('sha256').update(serialized).digest('hex');
      const filePath = resolveReference(reference);
      await fs.mkdir(directory, { recursive: true });
      await safeWriteFileAtomic(filePath, serialized, 'utf8');
      remember(reference, serialized);
      return reference;
    },

    async load(reference) {
      if (reference === null) return [];
      const filePath = resolveReference(reference);
      let serialized;
      const cached = cache.get(reference);
      if (cached) {
        cache.delete(reference);
        cache.set(reference, cached);
        serialized = cached.serialized;
      } else {
        serialized = await fs.readFile(filePath, 'utf8');
        const actualHash = crypto.createHash('sha256').update(serialized).digest('hex');
        if (actualHash !== reference) {
          throw new Error('Swipe continuation integrity check failed');
        }
      }
      const document = JSON.parse(serialized);
      if (document.version !== 1) {
        throw new Error('Unsupported swipe continuation version');
      }
      validateMessages(document.messages);
      if (!cached) remember(reference, serialized);
      // Return independent objects so edits cannot mutate an inactive tail.
      return document.messages;
    },

    clearCache() {
      cache.clear();
      cacheBytes = 0;
    },

    getCacheStats() {
      return { entries: cache.size, bytes: cacheBytes };
    },
  };
}

export const chatSwipeContinuationStore = createChatSwipeContinuationStore();