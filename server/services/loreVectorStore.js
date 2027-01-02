import fs from 'node:fs/promises';
import crypto from 'node:crypto';
import { normalizeVector } from '../../src/core/lore/embeddings.js';

export const LORE_VECTOR_INDEX_VERSION = 2;

export function hashLoreEmbeddingChunk(chunk) {
  return crypto.createHash('sha1').update(`${chunk?.title ?? ''}\n${chunk?.text ?? ''}`).digest('hex');
}

function validVector(vector, dimensions) {
  if (!(Array.isArray(vector) || vector instanceof Float32Array || vector instanceof Float64Array)
    || vector.length !== dimensions) return false;
  let nonzero = false;
  for (const value of vector) {
    if (typeof value !== 'number' || !Number.isFinite(value)) return false;
    nonzero ||= value !== 0;
  }
  return nonzero;
}

// Explicit little-endian float32 encoding, independent of host byte order.
function encodeVector(vector) {
  const bytes = Buffer.allocUnsafe(vector.length * 4);
  for (let index = 0; index < vector.length; index += 1) bytes.writeFloatLE(vector[index], index * 4);
  return bytes.toString('base64');
}

function decodeVector(value, dimensions) {
  if (typeof value !== 'string' || value.length !== 4 * Math.ceil(dimensions * 4 / 3)
    || !/^(?:[A-Za-z0-9+/]{4})*(?:[A-Za-z0-9+/]{2}==|[A-Za-z0-9+/]{3}=)?$/.test(value)) return null;
  const bytes = Buffer.from(value, 'base64');
  if (bytes.length !== dimensions * 4) return null;
  const vector = new Float32Array(dimensions);
  for (let index = 0; index < dimensions; index += 1) vector[index] = bytes.readFloatLE(index * 4);
  return validVector(vector, dimensions) ? normalizeVector(vector) : null;
}

/** Explicitly accessed, asynchronous cache; BM25 never reads these documents. */
export function createLoreVectorStore({ directory, resolvePath, writeFile, maxEntries, appendFile = fs.appendFile }) {
  const cache = new Map();
  const inspectCache = new Map();
  const queues = new Map();
  const plans = new Map();
  const revisions = new Map();
  const stats = { diskReads: 0, writes: 0, writeErrors: 0 };
  const journalPath = (name) => `${resolvePath(name)}.journal`;
  const revision = (name) => revisions.get(name) || 0;
  async function statFile(filePath) {
    try {
      const info = await fs.stat(filePath);
      return { mtimeMs: info.mtimeMs, size: info.size };
    } catch (error) {
      if (error.code === 'ENOENT') return null;
      throw error;
    }
  }
  function sameStat(a, b) {
    if (!a && !b) return true;
    if (!a || !b) return false;
    return a.mtimeMs === b.mtimeMs && a.size === b.size;
  }
  function rememberInspect(name, entry) {
    inspectCache.delete(name); inspectCache.set(name, entry);
    while (inspectCache.size > maxEntries) inspectCache.delete(inspectCache.keys().next().value);
  }
  function invalidate(name) {
    revisions.set(name, revision(name) + 1);
    plans.delete(name);
    inspectCache.delete(name);
  }
  function enqueue(name, operation) {
    const run = (queues.get(name) || Promise.resolve()).catch(() => {}).then(operation);
    queues.set(name, run);
    run.finally(() => { if (queues.get(name) === run) queues.delete(name); }).catch(() => {});
    return run;
  }
  function remember(name, document) {
    cache.delete(name); cache.set(name, document);
    while (cache.size > maxEntries) cache.delete(cache.keys().next().value);
  }
  async function read(name, config, readOnly = false) {
    let doc = cache.get(name);
    if (doc && doc.model === config.model && doc.dimensions === config.dimensions && doc.scope === config.scope) {
      remember(name, doc);
      return doc;
    }
    if (!doc) {
      stats.diskReads += 1;
      try { doc = JSON.parse(await fs.readFile(resolvePath(name), 'utf8')); } catch { doc = null; }
    }
    const vectors = Object.create(null);
    const encoded = Object.create(null);
    if ([1, LORE_VECTOR_INDEX_VERSION].includes(doc?.version) && doc.model === config.model
      && doc.dimensions === config.dimensions && doc.scope === config.scope
      && doc.vectors && typeof doc.vectors === 'object' && !Array.isArray(doc.vectors)) {
      for (const [hash, vector] of Object.entries(doc.vectors)) {
        if (!/^[a-f0-9]{40}$/.test(hash)) continue;
        const normalized = doc.version === 1
          ? validVector(vector, config.dimensions) ? normalizeVector(vector) : null
          : decodeVector(vector, config.dimensions);
        if (!normalized) continue;
        vectors[hash] = normalized;
        if (!readOnly) encoded[hash] = encodeVector(normalized);
      }
    }
    const generation = doc?.version === LORE_VECTOR_INDEX_VERSION && doc.model === config.model
      && doc.dimensions === config.dimensions && doc.scope === config.scope
      && typeof doc.generation === 'string' ? doc.generation : '';
    let journalBytes = 0;
    if (generation && doc.model === config.model && doc.dimensions === config.dimensions && doc.scope === config.scope) {
      let journal = '';
      try { journal = await fs.readFile(journalPath(name), 'utf8'); } catch (error) { if (error.code !== 'ENOENT') throw error; }
      // A killed append may leave an incomplete last record. Never let a future
      // append join onto that tail. Complete corrupt records are independently skipped.
      const end = journal.lastIndexOf('\n') + 1;
      journalBytes = Buffer.byteLength(journal.slice(0, end));
      if (!readOnly && end !== journal.length) await fs.truncate(journalPath(name), journalBytes);
      for (const line of journal.slice(0, end).split('\n')) {
        if (!line) continue;
        let record; try { record = JSON.parse(line); } catch { continue; }
        if (record?.generation !== generation || !record.vectors || typeof record.vectors !== 'object'
          || Array.isArray(record.vectors)) continue;
        for (const [hash, value] of Object.entries(record.vectors)) {
          if (!/^[a-f0-9]{40}$/.test(hash)) continue;
          const vector = decodeVector(value, config.dimensions);
          if (vector) {
            vectors[hash] = vector;
            if (!readOnly) encoded[hash] = encodeVector(vector);
          }
        }
      }
    }
    const document = { version: LORE_VECTOR_INDEX_VERSION, ...config, vectors, encoded, generation, journalBytes };
    if (!readOnly) remember(name, document);
    return document;
  }
  return {
    inspect({ name, chunks = [], model, dimensions, scope = '' }) {
      return enqueue(name, async () => {
        const cachedDoc = cache.get(name);
        if (cachedDoc && cachedDoc.model === model && cachedDoc.dimensions === dimensions && cachedDoc.scope === scope) {
          remember(name, cachedDoc);
          return { totalChunks: chunks.length,
            indexedChunks: chunks.filter((chunk) => cachedDoc.vectors[hashLoreEmbeddingChunk(chunk)]).length };
        }
        const [mainStat, journalStat] = await Promise.all([
          statFile(resolvePath(name)),
          statFile(journalPath(name)),
        ]);
        const cachedInspect = inspectCache.get(name);
        if (cachedInspect && cachedInspect.model === model && cachedInspect.dimensions === dimensions
          && cachedInspect.scope === scope && sameStat(cachedInspect.mainStat, mainStat)
          && sameStat(cachedInspect.journalStat, journalStat)) {
          rememberInspect(name, cachedInspect);
          return { totalChunks: chunks.length,
            indexedChunks: chunks.filter((chunk) => cachedInspect.hashes.has(hashLoreEmbeddingChunk(chunk))).length };
        }
        const doc = await read(name, { model, dimensions, scope }, true);
        const hashes = new Set(Object.keys(doc.vectors));
        rememberInspect(name, { model, dimensions, scope, mainStat, journalStat, hashes });
        return { totalChunks: chunks.length,
          indexedChunks: chunks.filter((chunk) => hashes.has(hashLoreEmbeddingChunk(chunk))).length };
      });
    },
    prepare({ name, chunks = [], model, dimensions, scope = '' } = {}) {
      name = String(name || '').trim(); model = String(model || '').trim();
      if (!name || !model || !Number.isSafeInteger(dimensions) || dimensions < 1
        || typeof scope !== 'string' || !Array.isArray(chunks)
        || chunks.some((chunk) => !chunk || typeof chunk.text !== 'string'
          || chunk.title != null && typeof chunk.title !== 'string')) throw new Error('Invalid embedding index configuration');
      const config = { model, dimensions, scope };
      const hashes = new Map(chunks.map((chunk) => [hashLoreEmbeddingChunk(chunk), chunk]));
      const signature = JSON.stringify([config, [...hashes.keys()].sort()]);
      if (plans.get(name)?.signature !== signature) invalidate(name);
      const token = Object.freeze({ name, revision: revision(name), signature });
      plans.delete(name);
      plans.set(name, { signature, hashes, config });
      // Cached vector documents may be evicted; live plan tokens must remain valid.
      return enqueue(name, async () => {
        if (token.revision !== revision(name)) return { token, stale: true, missingChunks: [], chunkVectors: [] };
        const doc = await read(name, config);
        if (token.revision !== revision(name)) return { token, stale: true, missingChunks: [], chunkVectors: [] };
        return { token, stale: false,
          missingChunks: [...hashes].filter(([hash]) => !doc.vectors[hash]).map(([chunkHash, chunk]) => ({ chunkHash, chunk })),
          chunkVectors: chunks.flatMap((chunk) => {
            const vector = doc.vectors[hashLoreEmbeddingChunk(chunk)];
            return vector ? [{ chunk, bookName: name, vector: vector.slice() }] : [];
          }) };
      });
    },
    commit({ token, vectors = [] } = {}) {
      const name = token?.name;
      if (!name) return Promise.resolve(false);
      return enqueue(name, async () => {
        const plan = plans.get(name);
        if (!plan || token.revision !== revision(name) || token.signature !== plan.signature) return false;
        if (!Array.isArray(vectors) || vectors.some((row) => !plan.hashes.has(row?.chunkHash)
          || !validVector(row?.vector, plan.config.dimensions))) throw new Error('Invalid embedding vector update');
        const previous = await read(name, plan.config);
        if (token.revision !== revision(name)) return false;
        const merged = Object.create(null);
        const encoded = Object.create(null);
        for (const hash of plan.hashes.keys()) if (previous.vectors[hash]) {
          merged[hash] = previous.vectors[hash]; encoded[hash] = previous.encoded[hash];
        }
        const additions = Object.create(null);
        for (const row of vectors) {
          const vector = normalizeVector(row.vector);
          merged[row.chunkHash] = vector; encoded[row.chunkHash] = encodeVector(vector);
          additions[row.chunkHash] = encoded[row.chunkHash];
        }
        const pruned = Object.keys(previous.vectors).some((hash) => !plan.hashes.has(hash));
        // Bound replay cost by checkpointing when the journal grows to roughly a
        // snapshot. No cap on books/passages; each successful append persists its batch.
        const checkpoint = !previous.generation || pruned
          || previous.journalBytes > Math.max(65536, Object.keys(encoded).length * (plan.config.dimensions * 16 / 3 + 48));
        const generation = checkpoint ? crypto.randomUUID() : previous.generation;
        const document = { version: LORE_VECTOR_INDEX_VERSION, ...plan.config, vectors: merged, encoded,
          generation, journalBytes: checkpoint ? 0 : previous.journalBytes };
        try {
          await fs.mkdir(directory, { recursive: true });
          if (checkpoint) {
            await writeFile(resolvePath(name), JSON.stringify({ version: LORE_VECTOR_INDEX_VERSION,
              ...plan.config, generation, vectors: encoded }), 'utf8');
            // A crash before cleanup is safe: old-generation records are ignored.
            await fs.rm(journalPath(name), { force: true });
          } else if (Object.keys(additions).length) {
            const record = `${JSON.stringify({ generation, vectors: additions })}\n`;
            try { await appendFile(journalPath(name), record, 'utf8'); }
            catch (error) {
              // A failed write must not publish a partial record in memory/disk.
              await fs.truncate(journalPath(name), previous.journalBytes).catch(() => {});
              cache.delete(name);
              throw error;
            }
            document.journalBytes += Buffer.byteLength(record);
          }
          stats.writes += 1;
        } catch (error) {
          // Snapshot replacement can succeed before journal cleanup fails. Force
          // reread of the actual generation before retrying any subsequent batch.
          if (checkpoint) cache.delete(name);
          stats.writeErrors += 1; throw error;
        }
        // Invalidation during the atomic writer still forbids publishing stale memory.
        if (token.revision !== revision(name)) { cache.delete(name); inspectCache.delete(name); return false; }
        inspectCache.delete(name);
        remember(name, document);
        return true;
      });
    },
    invalidate,
    isCurrent(token) {
      const plan = plans.get(token?.name);
      return Boolean(plan && token.revision === revision(token.name) && token.signature === plan.signature);
    },
    remove(name) {
      invalidate(name); cache.delete(name); inspectCache.delete(name);
      return enqueue(name, async () => {
        await Promise.all([fs.rm(resolvePath(name), { force: true }), fs.rm(journalPath(name), { force: true })]);
        cache.delete(name);
        inspectCache.delete(name);
      });
    },
    clearMemoryCache() { cache.clear(); inspectCache.clear(); },
    async flush() { await Promise.all([...queues.values()].map((run) => run.catch(() => {}))); },
    getStats() { return { ...stats, entries: cache.size, pendingOperations: queues.size }; },
  };
}