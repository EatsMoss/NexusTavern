import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import { NEXUSTAVERN_CHARACTERS_DIR } from '../utils/paths.js';
import { isPngBuffer, normalizeCardData, readCardFromPngBuffer } from './pngCardCodec.js';
import { readSession } from './sessionStore.js';
import { CHARACTERS_DIR, CHATS_DIR } from './cardPaths.js';
import { ensurePersistentIndexLoadedSync, cardSummaryIndexCache, getBoundedFullCardCache, schedulePersistentIndexSave, ensurePersistentIndexLoadedAsync } from './cardIndexCache.js';
import { readUserSettings } from './userSettingsStore.js';
import { statOrNullAsync, getCharacterChatStatsAsync } from './cardChatStats.js';
import { extractCardSummaryCore, resolveMergedTags, resolveMappedTagIds } from './cardSummaryModel.js';
import { loadCharacterCardByFilename } from './characterCardFiles.js';

/** Builds lightweight library and world-binding indexes from the shared cache. */
function listCharacterWorldRefsSync() {
  ensurePersistentIndexLoadedSync();
  if (!fs.existsSync(CHARACTERS_DIR)) return [];
  const entries = fs
    .readdirSync(CHARACTERS_DIR, { withFileTypes: true })
    .filter((e) => e.isFile() && /\.(png|json)$/i.test(e.name));

  const out = [];
  for (const entry of entries) {
    const safeName = entry.name;
    const cached = cardSummaryIndexCache.get(safeName);
    if (cached?.core && cached.core.primaryWorld !== undefined) {
      out.push({
        avatar: safeName,
        name: cached.core.name || safeName.replace(/\.(png|json)$/i, ''),
        primaryWorld: cached.core.primaryWorld || '',
      });
      continue;
    }
    try {
      const card = loadCharacterCardByFilename(safeName);
      if (card) {
        out.push({
          avatar: card.avatar || safeName,
          name: card.name || safeName.replace(/\.(png|json)$/i, ''),
          primaryWorld: String(card.extensions?.world || '').trim(),
        });
      }
    } catch {
      // ignore unreadable card file
    }
  }
  return out;
}

async function loadCardSummaryRecordAsync(safeName) {
  const fullPath = path.join(CHARACTERS_DIR, safeName);
  const stat = await statOrNullAsync(fullPath);
  if (!stat || !stat.isFile()) return null;

  const birthtimeMs = Number(stat.birthtimeMs || stat.mtimeMs || 0);
  const cachedSummary = cardSummaryIndexCache.get(safeName);
  if (
    cachedSummary &&
    cachedSummary.mtimeMs === stat.mtimeMs &&
    cachedSummary.size === stat.size &&
    cachedSummary.core
  ) {
    return {
      birthtimeMs: Number(cachedSummary.birthtimeMs || birthtimeMs),
      core: cachedSummary.core,
    };
  }

  const cachedFull = getBoundedFullCardCache(safeName);
  if (
    cachedFull &&
    cachedFull.mtimeMs === stat.mtimeMs &&
    cachedFull.size === stat.size
  ) {
    const core = extractCardSummaryCore(cachedFull.card);
    cardSummaryIndexCache.set(safeName, {
      mtimeMs: stat.mtimeMs,
      size: stat.size,
      birthtimeMs,
      core,
    });
    schedulePersistentIndexSave();
    return { birthtimeMs, core };
  }

  const ext = path.extname(safeName).toLowerCase();
  const buf = await fsp.readFile(fullPath);
  let card;
  if (ext === '.png' && isPngBuffer(buf)) {
    card = readCardFromPngBuffer(buf, safeName);
  } else if (ext === '.json') {
    const raw = JSON.parse(buf.toString('utf8'));
    card = normalizeCardData(raw, safeName);
  } else {
    return null;
  }

  card.fileSize = stat.size;
  card.lastModified = new Date(stat.mtimeMs).toISOString();
  const core = extractCardSummaryCore(card);

  cardSummaryIndexCache.set(safeName, {
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    birthtimeMs,
    core,
  });
  schedulePersistentIndexSave();
  return { birthtimeMs, core };
}

async function readCharacterSubtitleIfPresentAsync(avatarFilename, metaFilesLowerSet) {
  const safeBase = path.basename(String(avatarFilename || ''));
  if (!safeBase) return '';
  const metaName = `${safeBase}.json`;
  const lookupKey =
    process.platform === 'win32' ? metaName.toLowerCase() : metaName;
  if (metaFilesLowerSet && !metaFilesLowerSet.has(lookupKey)) {
    return '';
  }
  try {
    const raw = JSON.parse(
      await fsp.readFile(path.join(NEXUSTAVERN_CHARACTERS_DIR, metaName), 'utf8'),
    );
    return typeof raw?.subtitle === 'string' ? raw.subtitle.trim().slice(0, 120) : '';
  } catch {
    return '';
  }
}

async function listCharacterCards() {
  await ensurePersistentIndexLoadedAsync();

  let entries;
  try {
    entries = await fsp.readdir(CHARACTERS_DIR, { withFileTypes: true });
  } catch {
    return [];
  }

  const [chatDirEntries, metaDirEntries] = await Promise.all([
    fsp.readdir(CHATS_DIR, { withFileTypes: true }).catch(() => []),
    fsp.readdir(NEXUSTAVERN_CHARACTERS_DIR, { withFileTypes: true }).catch(() => []),
  ]);

  const chatDirsMap = new Map();
  for (const d of chatDirEntries) {
    if (!d.isDirectory()) continue;
    const k = process.platform === 'win32' ? d.name.toLowerCase() : d.name;
    chatDirsMap.set(k, d.name);
  }

  const metaFilesSet = new Set();
  for (const f of metaDirEntries) {
    if (!f.isFile()) continue;
    metaFilesSet.add(process.platform === 'win32' ? f.name.toLowerCase() : f.name);
  }

  const validCardNames = [];
  const seenCardNames = new Set();

  for (const entry of entries) {
    if (!entry.isFile() || entry.name === '.gitkeep') continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (ext !== '.png' && ext !== '.json') continue;
    validCardNames.push(entry.name);
    seenCardNames.add(entry.name);
  }

  for (const cachedKey of cardSummaryIndexCache.keys()) {
    if (!seenCardNames.has(cachedKey)) {
      cardSummaryIndexCache.delete(cachedKey);
      schedulePersistentIndexSave();
    }
  }

  const settings = readUserSettings();
  const session = readSession();
  const lastChatsMap = session?.lastChats || {};
  const tagDefs = Array.isArray(settings?.tags) ? settings.tags : [];
  const prebuiltTagById = new Map(tagDefs.map((t) => [t.id, t.name]));

  const summaries = [];
  const CONCURRENCY = 24;
  let cursor = 0;

  const worker = async () => {
    while (cursor < validCardNames.length) {
      const idx = cursor++;
      const fileName = validCardNames[idx];
      const ext = path.extname(fileName).toLowerCase();

      try {
        const record = await loadCardSummaryRecordAsync(fileName);
        if (!record) continue;

        const { birthtimeMs, core } = record;
        const rememberedChatFile =
          lastChatsMap[core.avatar]?.file ||
          (session?.lastChat?.avatar === core.avatar ? session.lastChat.file : '') ||
          '';

        const [chatStats, subtitle] = await Promise.all([
          getCharacterChatStatsAsync(core, {
            rememberedChatFile,
            chatDirsMap,
          }),
          readCharacterSubtitleIfPresentAsync(core.avatar, metaFilesSet),
        ]);

        const mergedTags = resolveMergedTags(core, settings, prebuiltTagById);
        const mappedTagIds = resolveMappedTagIds(core, settings);

        summaries.push({
          avatar: core.avatar,
          name: core.name,
          subtitle,
          creator: core.creator,
          character_version: core.character_version,
          spec: core.spec,
          spec_version: core.spec_version,
          hasCcv3Chunk: Boolean(core.hasCcv3Chunk),
          hasCharaChunk: Boolean(core.hasCharaChunk),
          fav: Boolean(core.fav),
          tags: mergedTags,
          tagIds: mappedTagIds,
          dateAdded: Number(birthtimeMs || 0),
          descriptionPreview: core.descriptionPreview,
          firstMesPreview: core.firstMesPreview,
          creatorNotesPreview: core.creatorNotesPreview,
          greetingsCount: core.greetingsCount,
          hasLorebook: core.hasLorebook,
          loreEntriesCount: core.loreEntriesCount,
          chatFolder: chatStats.chatFolder,
          chatsCount: chatStats.chatsCount,
          latestChatFile: chatStats.latestChatFile,
          latestChatMtime: chatStats.latestChatMtime,
          latestChatLastMessageAt: chatStats.latestChatLastMessageAt,
          latestChatMessageCount: chatStats.latestChatMessageCount,
          latestChatPreview: chatStats.latestChatPreview,
          latestChatSender: chatStats.latestChatSender,
          latestChatIsUser: chatStats.latestChatIsUser,
          totalChatBytes: chatStats.totalChatBytes,
          fileSize: core.fileSize,
          lastModified: core.lastModified,
          thumbnailUrl:
            ext === '.png'
              ? `/api/thumbnails/avatar/${encodeURIComponent(core.avatar)}`
              : null,
          avatarUrl:
            ext === '.png'
              ? `/user-data/characters/${encodeURIComponent(core.avatar)}`
              : null,
        });
      } catch {
        // skip corrupted file
      }
    }
  };

  const workerCount = Math.min(CONCURRENCY, validCardNames.length);
  if (workerCount > 0) {
    await Promise.all(Array.from({ length: workerCount }, () => worker()));
  }

  summaries.sort((a, b) => {
    if (a.fav !== b.fav) return a.fav ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return summaries;
}

export { listCharacterWorldRefsSync, listCharacterCards };
