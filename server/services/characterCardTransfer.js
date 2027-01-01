import fs from 'node:fs';
import path from 'node:path';
import { safeWriteFileAtomic as writeFileAtomic } from '../utils/safeWriteFile.js';
import { buildZipBuffer } from '../utils/zipBuilder.js';
import { isPngBuffer, normalizeCardData, readCardFromPngBuffer, writeCardToPngBuffer, serializeCardPayload } from './pngCardCodec.js';
import { ensureThumbnailFile, invalidateThumbnailCache } from './thumbnails.js';
import { CHARACTERS_DIR } from './cardPaths.js';
import { invalidateCardCacheEntry } from './cardIndexCache.js';
import { syncTagNamesToAvatar } from './userSettingsStore.js';
import { writeNewCharacterFile, getFullCharacterCard, withCardFileLock, loadCharacterCardByFilename } from './characterCardFiles.js';

/** Imports, replaces, and exports native cards without changing storage formats. */
async function importCharacterCards(
  items = [],
  { importEmbeddedTags = true } = {},
) {
  const imported = [];

  for (const item of items || []) {
    if (!item || typeof item !== 'object') continue;
    const rawFileName = String(item.fileName || 'character.png').trim();
    const isJson =
      rawFileName.toLowerCase().endsWith('.json') ||
      (item.jsonPayload && !item.fileBase64);

    if (!isJson && item.fileBase64) {
      const cleanBase64 = String(item.fileBase64).replace(/^data:[^,]+,/, '');
      const buf = Buffer.from(cleanBase64, 'base64');
      if (!isPngBuffer(buf)) continue;

      const parsed = readCardFromPngBuffer(buf, rawFileName);
      const baseStem =
        parsed?.name || rawFileName.replace(/\.(png|json)$/i, '') || 'character';
      const avatar = await writeNewCharacterFile(baseStem, '.png', buf);
      await ensureThumbnailFile('avatar', avatar);

      if (importEmbeddedTags && Array.isArray(parsed?.tags) && parsed.tags.length > 0) {
        await syncTagNamesToAvatar(avatar, parsed.tags);
      }

      invalidateCardCacheEntry(avatar);
      const full = getFullCharacterCard(avatar);
      if (full) imported.push(full);
    } else if (item.jsonPayload || item.fileBase64) {
      let rawJson = item.jsonPayload;
      if (!rawJson && item.fileBase64) {
        const cleanBase64 = String(item.fileBase64).replace(/^data:[^,]+,/, '');
        rawJson = JSON.parse(Buffer.from(cleanBase64, 'base64').toString('utf8'));
      }
      if (!rawJson || typeof rawJson !== 'object') continue;

      const normalized = normalizeCardData(rawJson, rawFileName);
      const baseStem =
        normalized.name || rawFileName.replace(/\.(png|json)$/i, '') || 'character';
      const payload = serializeCardPayload(
        normalized,
        normalized.spec === 'chara_card_v3' ? 'v3' : 'v2',
      );
      const avatar = await writeNewCharacterFile(baseStem, '.json', JSON.stringify(payload, null, 2));

      if (
        importEmbeddedTags &&
        Array.isArray(normalized.tags) &&
        normalized.tags.length > 0
      ) {
        await syncTagNamesToAvatar(avatar, normalized.tags);
      }

      invalidateCardCacheEntry(avatar);
      const full = getFullCharacterCard(avatar);
      if (full) imported.push(full);
    }
  }

  return imported;
}

async function replaceCharacterCardFromFile(
  avatarFilename,
  { fileBase64, jsonPayload } = {},
) {
  const safeName = path.basename(String(avatarFilename || ''));
  return withCardFileLock(safeName, async () => {
    const fullPath = path.join(CHARACTERS_DIR, safeName);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`Character card not found: ${safeName}`);
    }

    const ext = path.extname(safeName).toLowerCase();
    let incomingCard = null;
    let incomingPngBuf = null;

    if (fileBase64) {
      const cleanBase64 = String(fileBase64).replace(/^data:[^,]+,/, '');
      const buf = Buffer.from(cleanBase64, 'base64');
      if (isPngBuffer(buf)) {
        incomingPngBuf = buf;
        incomingCard = readCardFromPngBuffer(buf, safeName);
      } else {
        const parsedJson = JSON.parse(buf.toString('utf8'));
        incomingCard = normalizeCardData(parsedJson, safeName);
      }
    } else if (jsonPayload && typeof jsonPayload === 'object') {
      incomingCard = normalizeCardData(jsonPayload, safeName);
    }

    if (!incomingCard) {
      throw new Error('No valid PNG or JSON card payload provided for Replace / Update');
    }

    if (ext === '.png') {
      const basePngBuf = incomingPngBuf || fs.readFileSync(fullPath);
      const updatedPng = writeCardToPngBuffer(basePngBuf, incomingCard, {
        writeV3: incomingCard.spec === 'chara_card_v3' || incomingCard.hasCcv3Chunk,
      });
      await writeFileAtomic(fullPath, updatedPng);
      invalidateThumbnailCache('avatar', safeName);
      await ensureThumbnailFile('avatar', safeName);
    } else {
      const payload = serializeCardPayload(
        { ...incomingCard, avatar: safeName },
        incomingCard.spec === 'chara_card_v3' ? 'v3' : 'v2',
      );
      await writeFileAtomic(fullPath, JSON.stringify(payload, null, 2), 'utf8');
    }

    invalidateCardCacheEntry(safeName);
    return getFullCharacterCard(safeName);
  });
}

async function importEmbeddedTagsForCard(avatarFilename) {
  const safeName = path.basename(String(avatarFilename || ''));
  const card = loadCharacterCardByFilename(safeName);
  if (!card) {
    throw new Error(`Character card not found: ${safeName}`);
  }
  await syncTagNamesToAvatar(safeName, card.tags || []);
  invalidateCardCacheEntry(safeName);
  return getFullCharacterCard(safeName);
}

function exportCharacterCard(avatarFilename, format = 'png', { useStorageName = false } = {}) {
  const safeName = path.basename(avatarFilename);
  const fullPath = path.join(CHARACTERS_DIR, safeName);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Character card not found: ${safeName}`);
  }

  const card = loadCharacterCardByFilename(safeName);
  const ext = path.extname(safeName).toLowerCase();
  const exportStem = useStorageName
    ? safeName.replace(/\.(png|json)$/i, '')
    : String(card?.name || safeName.replace(/\.(png|json)$/i, ''))
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_').trim() || 'character';

  if (format === 'json' || ext === '.json') {
    const payload = serializeCardPayload(
      { ...card, avatar: safeName },
      card?.spec === 'chara_card_v3' ? 'v3' : 'v2',
    );
    return {
      contentType: 'application/json; charset=utf-8',
      fileName: `${exportStem}.json`,
      buffer: Buffer.from(JSON.stringify(payload, null, 2), 'utf8'),
    };
  }

  return {
    contentType: 'image/png',
    fileName: `${exportStem}.png`,
    buffer: fs.readFileSync(fullPath),
  };
}

function exportCharacterCardsZip(avatarFilenames = [], format = 'png') {
  const fmt = format === 'json' ? 'json' : 'png';
  const zipEntries = [];

  for (const rawName of avatarFilenames) {
    const safeName = path.basename(String(rawName || ''));
    if (!safeName) continue;
    const fullPath = path.join(CHARACTERS_DIR, safeName);
    if (!fs.existsSync(fullPath)) continue;

    try {
      const exported = exportCharacterCard(safeName, fmt, { useStorageName: true });
      zipEntries.push({
        fileName: exported.fileName,
        buffer: exported.buffer,
        compress: fmt === 'json',
      });
    } catch {
      // skip unreadable card
    }
  }

  const dateStamp = new Date().toISOString().slice(0, 10);
  const zipFileName = `characters-${fmt}-${dateStamp}.zip`;
  const zipBuffer = buildZipBuffer(zipEntries);

  return {
    contentType: 'application/zip',
    fileName: zipFileName,
    count: zipEntries.length,
    buffer: zipBuffer,
  };
}

export { importCharacterCards, replaceCharacterCardFromFile, importEmbeddedTagsForCard, exportCharacterCard, exportCharacterCardsZip };
