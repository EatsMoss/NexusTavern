import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import { safeWriteFileAtomic } from '../utils/safeWriteFile.js';
import { NEXUSTAVERN_LORE_INDEX_DIR } from '../utils/paths.js';
import { parseWorldBookDocument } from '../../src/core/worlds/worldInfoSerializer.js';
import {
  DEFAULT_CHUNKER_CONFIG,
  buildChunkIndexText,
  chunkWorldBook,
  normalizeChunkerConfig,
} from '../../src/core/lore/chunker.js';
import { buildBm25Index, summarizeBm25Index } from '../../src/core/lore/bm25.js';
import { createLoreVectorStore } from './loreVectorStore.js';

export const LORE_INDEX_VERSION = 3;
export const MAX_LORE_INDEX_CACHE_ENTRIES = 6;

function hashName(value) {
  return crypto.createHash('sha1').update(String(value)).digest('hex').slice(0, 12);
}

/**
 * Canonical `.nexustavern/lore-index/<name>~<hash>.json` path.
 * The hash suffix keeps two lorebooks with the same sanitized title apart.
 */
export function resolveLoreIndexFilePath(rawName = '', directory = NEXUSTAVERN_LORE_INDEX_DIR) {
  const name = String(rawName || '').trim();
  if (!name) throw new Error('Lorebook name is required');
  const safe =
    name
      .replace(/[<>:"/\\|?*\u0000-\u001f]/g, '_')
      .slice(0, 80)
      .trim() || 'lorebook';
  return path.join(directory, `${safe}~${hashName(name)}.json`);
}

export function resolveLoreEmbeddingIndexFilePath(name, directory = NEXUSTAVERN_LORE_INDEX_DIR) {
  return resolveLoreIndexFilePath(name, directory).replace(/\.json$/, '.emb.json');
}

function sameChunker(a, b) {
  return a.targetTokens === b.targetTokens && a.maxTokens === b.maxTokens
    && Boolean(a.respectStructuralBreaks) === Boolean(b.respectStructuralBreaks);
}

/**
 * Lore index cache: passage slicing + BM25 postings for one lorebook.
 *
 * Reads are synchronous because prompt scanning is synchronous; the cache document is
 * written with `safeWriteFileAtomic` in the background so a large first build never
 * blocks the request that triggered it.
 */
export function createLoreIndexStore({
  directory = NEXUSTAVERN_LORE_INDEX_DIR,
  maxEntries = MAX_LORE_INDEX_CACHE_ENTRIES,
  writeFile = safeWriteFileAtomic,
  appendEmbeddingFile = fs.promises.appendFile,
} = {}) {
  if (!Number.isInteger(maxEntries) || maxEntries < 1) {
    throw new Error('Invalid lore index cache size');
  }

  const cache = new Map();
  let vectors = null;
  const vectorStore = () => (vectors ||= createLoreVectorStore({ directory, maxEntries, writeFile, appendFile: appendEmbeddingFile,
    resolvePath: (name) => resolveLoreEmbeddingIndexFilePath(name, directory) }));
  const pending = new Map();
  const stats = { hits: 0, misses: 0, builds: 0, diskHits: 0, writes: 0, writeErrors: 0 };

  function remember(sourcePath, entry) {
    cache.delete(sourcePath);
    cache.set(sourcePath, entry);
    while (cache.size > maxEntries) {
      cache.delete(cache.keys().next().value);
    }
  }

  function statSource(sourcePath) {
    try {
      const stat = fs.statSync(sourcePath);
      return { mtimeMs: stat.mtimeMs, size: stat.size };
    } catch (err) {
      if (err && err.code === 'ENOENT') return null;
      throw err;
    }
  }

  function readEntriesFromFile(sourcePath) {
    const raw = JSON.parse(fs.readFileSync(sourcePath, 'utf8'));
    return parseWorldBookDocument(raw).entries;
  }

  function readDiskDocument(cachePath) {
    try {
      return JSON.parse(fs.readFileSync(cachePath, 'utf8'));
    } catch {
      return null;
    }
  }

  function isDocumentValid(doc, chunker, source) {
    if (!doc || doc.version !== LORE_INDEX_VERSION) return false;
    // Earlier v3 documents predate structural slicing. Never label their legacy
    // passages as structurally split by filling in the new default during reads.
    if (typeof doc.chunker?.respectStructuralBreaks !== 'boolean') return false;
    if (!Array.isArray(doc.chunks) || doc.chunks.length === 0) return false;
    if (Number(doc.sourceMtimeMs) !== Number(source.mtimeMs)) return false;
    if (Number(doc.sourceSize) !== Number(source.size)) return false;
    return sameChunker(normalizeChunkerConfig(doc.chunker || {}), chunker);
  }

  function buildIndexEntry({ name, entries, chunker, source }) {
    const chunks = chunkWorldBook({ name, entries }, chunker);
    return {
      name,
      chunker,
      sourceMtimeMs: source.mtimeMs,
      sourceSize: source.size,
      chunks,
      bm25: buildBm25Index(chunks.map(buildChunkIndexText)),
    };
  }

  function toDocument(entry) {
    return {
      version: LORE_INDEX_VERSION,
      sourceName: entry.name,
      sourceMtimeMs: entry.sourceMtimeMs,
      sourceSize: entry.sourceSize,
      chunker: { ...entry.chunker },
      chunks: entry.chunks,
      bm25: summarizeBm25Index(entry.bm25),
    };
  }

  function schedulePersist(cachePath, document) {
    const existing = pending.get(cachePath);
    if (existing) return existing;
    const run = (async () => {
      await fs.promises.mkdir(directory, { recursive: true });
      await writeFile(cachePath, JSON.stringify(document), 'utf8');
      stats.writes += 1;
    })();
    const tracked = run
      .catch(() => {
        stats.writeErrors += 1;
      })
      .finally(() => {
        pending.delete(cachePath);
      });
    pending.set(cachePath, tracked);
    return tracked;
  }

  function invalidateByName(name) {
    const clean = String(name || '').trim();
    if (!clean) return;
    for (const [sourcePath, entry] of Array.from(cache)) {
      if (sourcePath === clean || entry.name === clean) cache.delete(sourcePath);
    }
  }

  return {
    /**
     * Returns `{ name, chunker, sourceMtimeMs, sourceSize, chunks, bm25 }`, where `bm25`
     * is the in-memory index consumed by `searchBm25`.
     */
    ensureIndex({ name, filePath, entries = null, chunker = DEFAULT_CHUNKER_CONFIG, force = false } = {}) {
      const cleanName = String(name || '').trim();
      if (!cleanName) throw new Error('Lorebook name is required');
      const sourcePath = String(filePath || '').trim();
      if (!sourcePath) throw new Error('Lorebook file path is required');

      const cfg = normalizeChunkerConfig(chunker);
      const source = statSource(sourcePath);
      if (!source) throw new Error(`Lorebook not found: ${cleanName}`);
      const cachePath = resolveLoreIndexFilePath(cleanName, directory);

      const cached = force ? null : cache.get(sourcePath);
      if (
        cached &&
        cached.sourceMtimeMs === source.mtimeMs &&
        cached.sourceSize === source.size &&
        sameChunker(cached.chunker, cfg)
      ) {
        stats.hits += 1;
        remember(sourcePath, cached);
        return cached;
      }

      stats.misses += 1;
      const diskDocument = readDiskDocument(cachePath);
      let entry;
      if (isDocumentValid(diskDocument, cfg, source)) {
        stats.diskHits += 1;
        entry = {
          name: cleanName,
          chunker: cfg,
          sourceMtimeMs: source.mtimeMs,
          sourceSize: source.size,
          chunks: diskDocument.chunks,
          bm25: buildBm25Index(diskDocument.chunks.map(buildChunkIndexText)),
        };
      } else {
        stats.builds += 1;
        entry = buildIndexEntry({
          name: cleanName,
          entries: Array.isArray(entries) ? entries : readEntriesFromFile(sourcePath),
          chunker: cfg,
          source,
        });
        schedulePersist(cachePath, toDocument(entry));
      }

      remember(sourcePath, entry);
      return entry;
    },

    invalidate(name) {
      invalidateByName(name);
      vectors?.invalidate(String(name || '').trim());
    },

    prepareEmbeddingIndex(options) { return vectorStore().prepare(options); },
    inspectEmbeddingIndex(options) { return vectorStore().inspect(options); },
    commitEmbeddingVectors(options) { return vectorStore().commit(options); },
    isEmbeddingPlanCurrent(token) { return vectors?.isCurrent(token) || false; },
    getEmbeddingStats() {
      return vectors?.getStats() || { diskReads: 0, writes: 0, writeErrors: 0, entries: 0, pendingOperations: 0 };
    },

    async removeIndex(name) {
      name = String(name || '').trim();
      const cachePath = resolveLoreIndexFilePath(name, directory);
      invalidateByName(name);
      const removeVectors = vectors ? vectors.remove(name)
        : Promise.all([fs.promises.rm(resolveLoreEmbeddingIndexFilePath(name, directory), { force: true }),
          fs.promises.rm(`${resolveLoreEmbeddingIndexFilePath(name, directory)}.journal`, { force: true })]);
      // Drain this index's writer before removing it, so deletion cannot resurrect it.
      await Promise.all([removeVectors, (async () => {
        await pending.get(cachePath);
        await fs.promises.rm(cachePath, { force: true });
      })()]);
    },

    clearMemoryCache() {
      cache.clear();
      vectors?.clearMemoryCache();
    },

    async flush() {
      await Promise.all(Array.from(pending.values()));
      await vectors?.flush();
    },

    getStats() {
      return { ...stats, entries: cache.size, pendingWrites: pending.size };
    },
  };
}

export const loreIndexStore = createLoreIndexStore();
