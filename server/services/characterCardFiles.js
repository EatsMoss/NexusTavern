import fs from 'node:fs';
import path from 'node:path';
import { safeWriteFileAtomic as writeFileAtomic } from '../utils/safeWriteFile.js';
import { readStoredJson } from '../utils/storedJson.js';
import { withFileMutation } from '../utils/fileMutation.js';
import { isPngBuffer, normalizeCardData, readCardFromPngBuffer, writeCardToPngBuffer, serializeCardPayload } from './pngCardCodec.js';
import { ensureThumbnailFile } from './thumbnails.js';
import { readCharacterMeta, saveCharacterMeta } from './characterMetaStore.js';
import { readSession } from './sessionStore.js';
import { findCharacterLoreBinding } from './characterIdentity.js';
import { CHARACTERS_DIR, CHATS_DIR } from './cardPaths.js';
import { ensurePersistentIndexLoadedSync, getBoundedFullCardCache, setBoundedFullCardCache, cardSummaryIndexCache, schedulePersistentIndexSave, invalidateCardCacheEntry } from './cardIndexCache.js';
import { readUserSettings } from './userSettingsStore.js';
import { getCharacterChatStats } from './cardChatStats.js';
import { extractCardSummaryCore, resolveMergedTags, resolveMappedTagIds } from './cardSummaryModel.js';

/** Reads and atomically writes native PNG/JSON cards; owns the shared name-allocation chain. */
function withCardFileLock(avatarFilename, task) {
  return withFileMutation(path.join(CHARACTERS_DIR, path.basename(String(avatarFilename || ''))), task);
}

function loadCharacterCardByFilename(filename) {
  ensurePersistentIndexLoadedSync();
  const safeName = path.basename(filename);
  const fullPath = path.join(CHARACTERS_DIR, safeName);
  if (!fs.existsSync(fullPath)) {
    return null;
  }

  const stat = fs.statSync(fullPath);
  const cached = getBoundedFullCardCache(safeName);
  if (cached && cached.mtimeMs === stat.mtimeMs && cached.size === stat.size) {
    return structuredClone(cached.card);
  }

  const ext = path.extname(safeName).toLowerCase();
  const buf = fs.readFileSync(fullPath);
  let card;

  if (ext === '.png' && isPngBuffer(buf)) {
    card = readCardFromPngBuffer(buf, safeName);
  } else if (ext === '.json') {
    const raw = readStoredJson(fullPath);
    card = normalizeCardData(raw, safeName);
  } else {
    return null;
  }

  card.fileSize = stat.size;
  card.lastModified = new Date(stat.mtimeMs).toISOString();

  setBoundedFullCardCache(safeName, {
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    card,
  });

  const birthtimeMs = Number(stat.birthtimeMs || stat.mtimeMs || 0);
  cardSummaryIndexCache.set(safeName, {
    mtimeMs: stat.mtimeMs,
    size: stat.size,
    birthtimeMs,
    core: extractCardSummaryCore(card),
  });
  schedulePersistentIndexSave();

  return structuredClone(card);
}

function getFullCharacterCard(avatarFilename) {
  const safeName = path.basename(avatarFilename);
  const card = loadCharacterCardByFilename(safeName);
  if (!card) return null;

  const settings = readUserSettings();
  const session = readSession();
  const rememberedChatFile =
    session?.lastChats?.[card.avatar]?.file ||
    (session?.lastChat?.avatar === card.avatar ? session.lastChat.file : '') ||
    '';
  const chatStats = getCharacterChatStats(card, { rememberedChatFile });
  const mergedTags = resolveMergedTags(card, settings);
  const characterMeta = readCharacterMeta(safeName);
  const charLore = Array.isArray(settings?.world_info?.charLore)
    ? settings.world_info.charLore
    : [];
  const auxEntry = findCharacterLoreBinding(charLore, safeName);
  const auxWorlds = Array.isArray(auxEntry?.extraBooks)
    ? auxEntry.extraBooks.map((x) => String(x || '').trim()).filter(Boolean)
    : [];
  const loreEntriesCount = Array.isArray(card.character_book?.entries)
    ? card.character_book.entries.length
    : card.character_book?.entries && typeof card.character_book.entries === 'object'
      ? Object.keys(card.character_book.entries).length
      : 0;

  const hasPngPortrait = path.extname(card.avatar).toLowerCase() === '.png';

  return {
    ...card,
    embeddedTags: Array.isArray(card.tags) ? card.tags : [],
    tags: mergedTags,
    tagIds: resolveMappedTagIds(card, settings),
    auxWorlds,
    loreEntriesCount,
    chatStats,
    characterMeta,
    thumbnailUrl: hasPngPortrait
      ? `/api/thumbnails/avatar/${encodeURIComponent(card.avatar)}`
      : null,
    avatarUrl: hasPngPortrait
      ? `/user-data/characters/${encodeURIComponent(card.avatar)}`
      : null,
  };
}

async function saveCharacterCard(avatarFilename, updates = {}) {
  const safeName = path.basename(avatarFilename);
  return withCardFileLock(safeName, async () => {
    const fullPath = path.join(CHARACTERS_DIR, safeName);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`Character card not found: ${safeName}`);
    }

    const current = loadCharacterCardByFilename(safeName);
    if (!current) {
      throw new Error(`Failed to parse character card: ${safeName}`);
    }

    const {
      characterMeta: characterMetaPatch,
      embeddedTags: embeddedTagsPatch,
      ...cardUpdates
    } = updates || {};

    const merged = normalizeCardData(
      {
        ...current,
        ...cardUpdates,
        ...(Array.isArray(embeddedTagsPatch) ? { tags: embeddedTagsPatch } : {}),
        extensions: {
          ...(current.extensions || {}),
          ...(cardUpdates.extensions || {}),
        },
      },
      safeName,
    );
    const hasV3OnlyFields =
      (Array.isArray(merged.group_only_greetings) && merged.group_only_greetings.length > 0) ||
      Boolean(merged.nickname);
    merged.spec = hasV3OnlyFields ? 'chara_card_v3' : cardUpdates.spec || current.spec;
    merged.hasCcv3Chunk =
      current.hasCcv3Chunk || merged.spec === 'chara_card_v3' || hasV3OnlyFields;

    const ext = path.extname(safeName).toLowerCase();
    if (ext === '.png') {
      const srcBuf = fs.readFileSync(fullPath);
      const updatedPng = writeCardToPngBuffer(srcBuf, merged, {
        writeV3: merged.spec === 'chara_card_v3' || current.hasCcv3Chunk || hasV3OnlyFields,
      });
      await writeFileAtomic(fullPath, updatedPng);
      await ensureThumbnailFile('avatar', safeName);
    } else if (ext === '.json') {
      const payload = serializeCardPayload(
        merged,
        merged.spec === 'chara_card_v3' ? 'v3' : 'v2',
      );
      await writeFileAtomic(fullPath, JSON.stringify(payload, null, 2), 'utf8');
    }

    if (characterMetaPatch && typeof characterMetaPatch === 'object') {
      await saveCharacterMeta(safeName, characterMetaPatch);
    }

    invalidateCardCacheEntry(safeName);
    return getFullCharacterCard(safeName);
  });
}

function buildUniqueAvatarFilename(baseName, extension = '.png') {
  const safeBase = String(baseName || 'character')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .trim() || 'character';
  let candidate = `${safeBase}${extension}`;
  let counter = 1;
  while (
    fs.existsSync(path.join(CHARACTERS_DIR, candidate.replace(/\.(png|json)$/i, '.png'))) ||
    fs.existsSync(path.join(CHARACTERS_DIR, candidate.replace(/\.(png|json)$/i, '.json'))) ||
    fs.existsSync(path.join(CHATS_DIR, candidate.replace(/\.(png|json)$/i, '')))
  ) {
    candidate = `${safeBase}_${counter}${extension}`;
    counter += 1;
  }
  return candidate;
}

let newCardWriteChain = Promise.resolve();

function writeNewCharacterFile(baseName, extension, buffer) {
  const run = newCardWriteChain.then(async () => {
    const avatar = buildUniqueAvatarFilename(baseName, extension);
    await writeFileAtomic(path.join(CHARACTERS_DIR, avatar), buffer);
    invalidateCardCacheEntry(avatar);
    return avatar;
  });
  newCardWriteChain = run.then(() => undefined, () => undefined);
  return run;
}

export { withCardFileLock, loadCharacterCardByFilename, getFullCharacterCard, saveCharacterCard, writeNewCharacterFile };
