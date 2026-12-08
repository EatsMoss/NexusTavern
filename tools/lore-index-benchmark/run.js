/**
 * Lore index benchmark: builds the real `.nexustavern/lore-index` cache for one
 * lorebook inside a process-owned temporary directory and reports build cost.
 *
 * Scope: production chunker, BM25 index, alias expansion and `loreIndexStore`
 * cache I/O. No HTTP, React, prompt compilation or browser measurement.
 * User lorebooks are only read; the cache is written to the temp directory.
 */

import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { performance } from 'node:perf_hooks';
import { createLoreIndexStore } from '../../server/services/loreIndexStore.js';
import { searchBm25 } from '../../src/core/lore/bm25.js';
import { tokenizeLoreText } from '../../src/core/lore/tokenizer.js';
import {
  DEFAULT_LORE_ALIASES,
  buildLoreAliasMap,
  expandLoreQueryTokens,
} from '../../src/core/lore/aliases.js';

const WORLDS_DIR = path.resolve(import.meta.dirname, '../../data/default-user/worlds');
const DEFAULT_BOOK = 'biguss_Deltarune_Mine';
const CONTROL_QUERIES = [
  'Noelle',
  'Ноэль',
  'ей было грустно, она вспомнила маму',
  'zzzzqwerty',
];

function listWorldBooks() {
  if (!fs.existsSync(WORLDS_DIR)) return [];
  return fs
    .readdirSync(WORLDS_DIR, { withFileTypes: true })
    .filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.json'))
    .map((entry) => entry.name);
}

function resolveBookPath(requested) {
  const books = listWorldBooks();
  if (books.length === 0) {
    throw new Error(`No lorebooks found in ${WORLDS_DIR}`);
  }
  const wanted = String(requested || '').trim() || DEFAULT_BOOK;
  const fileName = wanted.toLowerCase().endsWith('.json') ? wanted : `${wanted}.json`;
  const match = books.find((name) => name.toLowerCase() === fileName.toLowerCase());
  if (!match) {
    throw new Error(
      `Lorebook "${wanted}" not found. Available: ${books.map((n) => n.replace(/\.json$/i, '')).join(', ')}`,
    );
  }
  return { name: match.replace(/\.json$/i, ''), filePath: path.join(WORLDS_DIR, match) };
}

function summarizeChunks(chunks) {
  const tokens = chunks.map((chunk) => chunk.tokens);
  const total = tokens.reduce((sum, value) => sum + value, 0);
  return {
    chunks: chunks.length,
    totalTokens: total,
    avgTokens: chunks.length ? Math.round(total / chunks.length) : 0,
    maxTokens: chunks.length ? Math.max(...tokens) : 0,
    constantChunks: chunks.filter((chunk) => chunk.isConstant).length,
  };
}

function runQueries(entry, aliasMap) {
  return CONTROL_QUERIES.map((query) => {
    const terms = expandLoreQueryTokens(tokenizeLoreText(query), aliasMap).terms;
    const start = performance.now();
    const hits = searchBm25(entry.bm25, terms, { topK: 5 });
    const elapsedMs = Number((performance.now() - start).toFixed(2));
    return {
      query,
      terms: terms.slice(0, 8),
      hitCount: hits.length,
      elapsedMs,
      top: hits.map((hit) => ({
        title: entry.chunks[hit.index].title || '(untitled)',
        score: hit.score,
        tokens: entry.chunks[hit.index].tokens,
        matchedTerms: hit.matchedTerms.slice(0, 4),
      })),
    };
  });
}

function directorySize(directory) {
  let bytes = 0;
  for (const file of fs.readdirSync(directory)) {
    const fullPath = path.join(directory, file);
    const stat = fs.statSync(fullPath);
    bytes += stat.isFile() ? stat.size : directorySize(fullPath);
  }
  return bytes;
}

const requestedBook = process.argv[2] || DEFAULT_BOOK;
const book = resolveBookPath(requestedBook);
const aliasMap = buildLoreAliasMap(DEFAULT_LORE_ALIASES);
const temporaryRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-lore-index-benchmark-'));
const cacheDirectory = path.join(temporaryRoot, 'lore-index');

try {
  const sourceSize = fs.statSync(book.filePath).size;
  const store = createLoreIndexStore({ directory: cacheDirectory });

  const heapBefore = process.memoryUsage();
  const buildStart = performance.now();
  const entry = store.ensureIndex({ name: book.name, filePath: book.filePath });
  const buildMs = Number((performance.now() - buildStart).toFixed(1));
  const heapAfter = process.memoryUsage();
  const buildStats = store.getStats();
  await store.flush();
  const flushedStats = store.getStats();

  const repeatedStart = performance.now();
  const repeated = store.ensureIndex({ name: book.name, filePath: book.filePath });
  const repeatedMs = Number((performance.now() - repeatedStart).toFixed(2));
  const memoryHitStats = store.getStats();

  const coldStore = createLoreIndexStore({ directory: cacheDirectory });
  const coldStart = performance.now();
  const coldEntry = coldStore.ensureIndex({ name: book.name, filePath: book.filePath });
  const coldMs = Number((performance.now() - coldStart).toFixed(1));

  console.log(JSON.stringify({
    node: process.version,
    platform: process.platform,
    cpu: os.cpus()[0]?.model,
    scope: [
      'Production chunker, BM25 index, alias expansion and loreIndexStore cache I/O.',
      'Cache is written to a process-owned temp directory; the user lorebook is only read.',
      'No HTTP route, prompt compilation, React, DOM or browser timing is measured.',
      'Cold pass re-creates the store and rereads the cache file; the OS file cache is not flushed.',
    ].join(' '),
    lorebook: {
      name: book.name,
      sourceSizeBytes: sourceSize,
      sourceSizeMB: Number((sourceSize / 1048576).toFixed(2)),
    },
    build: {
      elapsedMs: buildMs,
      heapDeltaMB: Number(((heapAfter.heapUsed - heapBefore.heapUsed) / 1048576).toFixed(1)),
      rssDeltaMB: Number(((heapAfter.rss - heapBefore.rss) / 1048576).toFixed(1)),
      stats: buildStats,
      afterFlush: flushedStats,
    },
    chunks: summarizeChunks(entry.chunks),
    memoryHit: {
      elapsedMs: repeatedMs,
      sameInstance: repeated === entry,
      stats: memoryHitStats,
    },
    coldDiskHit: {
      elapsedMs: coldMs,
      stats: coldStore.getStats(),
      matchesBuild: JSON.stringify(coldEntry.chunks) === JSON.stringify(entry.chunks),
    },
    cacheOnDisk: {
      files: fs.readdirSync(cacheDirectory),
      sizeMB: Number((directorySize(cacheDirectory) / 1048576).toFixed(2)),
    },
    queries: runQueries(entry, aliasMap),
  }, null, 2));
} finally {
  // Only this process-owned mkdtemp directory is removed; user data is never touched.
  fs.rmSync(temporaryRoot, { recursive: true, force: true });
}