import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { safeWriteFileAtomic as writeFileAtomic } from '../utils/safeWriteFile.js';
import { NEXUSTAVERN_INDEX_CACHE_FILE } from '../utils/paths.js';

/** Single owner of bounded full-card, summary, and chat-folder caches and persistence. */
const INDEX_CACHE_SCHEMA_VER = 1;

const MAX_FULL_CARD_CACHE_ENTRIES = 64;

const INDEX_SAVE_DEBOUNCE_MS = 400;

const cardIndexCache = new Map();

const cardSummaryIndexCache = new Map();

const chatFolderCache = new Map();

let persistentIndexLoaded = false;

let persistentIndexLoadPromise = null;

let persistentIndexSaveTimer = null;

function setBoundedFullCardCache(safeName, entry) {
  if (cardIndexCache.has(safeName)) {
    cardIndexCache.delete(safeName);
  } else {
    while (cardIndexCache.size >= MAX_FULL_CARD_CACHE_ENTRIES) {
      const oldest = cardIndexCache.keys().next().value;
      if (oldest === undefined) break;
      cardIndexCache.delete(oldest);
    }
  }
  cardIndexCache.set(safeName, entry);
}

function getBoundedFullCardCache(safeName) {
  if (!cardIndexCache.has(safeName)) return undefined;
  const val = cardIndexCache.get(safeName);
  cardIndexCache.delete(safeName);
  cardIndexCache.set(safeName, val);
  return val;
}

function hydratePersistentIndexSnapshot(raw) {
  if (!raw || typeof raw !== 'object' || raw.version !== INDEX_CACHE_SCHEMA_VER) {
    return false;
  }
  if (raw.cards && typeof raw.cards === 'object') {
    for (const [key, entry] of Object.entries(raw.cards)) {
      if (entry && typeof entry === 'object' && entry.core) {
        cardSummaryIndexCache.set(key, entry);
      }
    }
  }
  if (raw.chatFolders && typeof raw.chatFolders === 'object') {
    for (const [key, entry] of Object.entries(raw.chatFolders)) {
      if (entry && typeof entry === 'object' && entry.stats) {
        chatFolderCache.set(key, entry);
      }
    }
  }
  return true;
}

function serializePersistentIndexSnapshot() {
  return {
    version: INDEX_CACHE_SCHEMA_VER,
    updatedAt: new Date().toISOString(),
    cards: Object.fromEntries(cardSummaryIndexCache),
    chatFolders: Object.fromEntries(chatFolderCache),
  };
}

function ensurePersistentIndexLoadedSync() {
  if (persistentIndexLoaded) return;
  persistentIndexLoaded = true;
  try {
    if (fs.existsSync(NEXUSTAVERN_INDEX_CACHE_FILE)) {
      const parsed = JSON.parse(fs.readFileSync(NEXUSTAVERN_INDEX_CACHE_FILE, 'utf8'));
      hydratePersistentIndexSnapshot(parsed);
    }
  } catch {
    // ignore missing or corrupted index cache
  }
}

async function ensurePersistentIndexLoadedAsync() {
  if (persistentIndexLoaded) return;
  if (persistentIndexLoadPromise) return persistentIndexLoadPromise;

  persistentIndexLoadPromise = (async () => {
    try {
      const rawText = await fsp.readFile(NEXUSTAVERN_INDEX_CACHE_FILE, 'utf8');
      hydratePersistentIndexSnapshot(JSON.parse(rawText));
    } catch {
      // ignore missing or corrupted index cache on first cold run
    } finally {
      persistentIndexLoaded = true;
      persistentIndexLoadPromise = null;
    }
  })();

  return persistentIndexLoadPromise;
}

async function flushPersistentIndexCache(targetFile = NEXUSTAVERN_INDEX_CACHE_FILE) {
  if (persistentIndexSaveTimer) {
    clearTimeout(persistentIndexSaveTimer);
    persistentIndexSaveTimer = null;
  }
  try {
    await fsp.mkdir(path.dirname(targetFile), { recursive: true });
    const snapshot = serializePersistentIndexSnapshot();
    await writeFileAtomic(targetFile, JSON.stringify(snapshot), 'utf8');
  } catch {
    // ignore background persistence failure
  }
}

function cancelScheduledPersistentIndexSave() {
  if (persistentIndexSaveTimer) {
    clearTimeout(persistentIndexSaveTimer);
    persistentIndexSaveTimer = null;
  }
}

function schedulePersistentIndexSave() {
  if (!persistentIndexLoaded || persistentIndexSaveTimer) return;
  persistentIndexSaveTimer = setTimeout(() => {
    persistentIndexSaveTimer = null;
    flushPersistentIndexCache().catch(() => {});
  }, INDEX_SAVE_DEBOUNCE_MS);
  persistentIndexSaveTimer.unref?.();
}

function invalidateCardCacheEntry(avatarFilename) {
  ensurePersistentIndexLoadedSync();
  const safeName = path.basename(String(avatarFilename || ''));
  if (!safeName) return;
  cardIndexCache.delete(safeName);
  if (cardSummaryIndexCache.delete(safeName)) {
    schedulePersistentIndexSave();
  }
}

function invalidateChatFolderCacheByChatFile(filePath) {
  if (!filePath) return;
  const parentName = path.basename(path.dirname(String(filePath)));
  if (!parentName) return;
  const lowerParent = parentName.toLowerCase();
  let removed = false;
  for (const [key, entry] of chatFolderCache.entries()) {
    const entryFolder = String(entry?.folderName || entry?.stats?.chatFolder || '');
    if (
      entryFolder === parentName ||
      (process.platform === 'win32' && entryFolder.toLowerCase() === lowerParent) ||
      key.toLowerCase().endsWith(`::${lowerParent}`)
    ) {
      chatFolderCache.delete(key);
      removed = true;
    }
  }
  if (removed) {
    schedulePersistentIndexSave();
  }
}

function invalidateCardStoreCaches({ clearSummaries = false } = {}) {
  ensurePersistentIndexLoadedSync();
  cardIndexCache.clear();
  chatFolderCache.clear();
  if (clearSummaries) {
    cardSummaryIndexCache.clear();
  }
  schedulePersistentIndexSave();
}

export { cardSummaryIndexCache, chatFolderCache, setBoundedFullCardCache, getBoundedFullCardCache, hydratePersistentIndexSnapshot, serializePersistentIndexSnapshot, ensurePersistentIndexLoadedSync, ensurePersistentIndexLoadedAsync, flushPersistentIndexCache, cancelScheduledPersistentIndexSave, schedulePersistentIndexSave, invalidateCardCacheEntry, invalidateChatFolderCacheByChatFile, invalidateCardStoreCaches };
