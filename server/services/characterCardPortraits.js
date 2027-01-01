import fs from 'node:fs';
import path from 'node:path';
import { safeWriteFileAtomic as writeFileAtomic } from '../utils/safeWriteFile.js';
import { isPngBuffer, writeCardToPngBuffer } from './pngCardCodec.js';
import { ensureThumbnailFile, invalidateThumbnailCache } from './thumbnails.js';
import { saveCharacterMeta, addCharacterGalleryPortrait, ensureOriginalPortraitInGallery, readCharacterGalleryPortraitBuffer } from './characterMetaStore.js';
import { CHARACTERS_DIR, USER_AVATARS_DIR } from './cardPaths.js';
import { invalidateCardCacheEntry } from './cardIndexCache.js';
import { withCardFileLock, loadCharacterCardByFilename, getFullCharacterCard } from './characterCardFiles.js';
import { savePersona } from './personaStore.js';

/** Preserves original portraits, applies gallery artwork, and converts cards to personas. */
async function backupOriginalCardPortraitIfNeeded(avatarFilename) {
  const safeName = path.basename(String(avatarFilename || ''));
  const ext = path.extname(safeName).toLowerCase();
  if (ext !== '.png') return null;

  const fullPath = path.join(CHARACTERS_DIR, safeName);
  if (!fs.existsSync(fullPath)) return null;

  const currentBuf = fs.readFileSync(fullPath);
  if (!isPngBuffer(currentBuf)) return null;

  return ensureOriginalPortraitInGallery(safeName, currentBuf);
}

async function replaceCharacterCardAvatar(
  avatarFilename,
  imageBase64,
  { addToGallery = true, label = '' } = {},
) {
  const safeName = path.basename(String(avatarFilename || ''));
  return withCardFileLock(safeName, async () => {
    const fullPath = path.join(CHARACTERS_DIR, safeName);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`Character card not found: ${safeName}`);
    }

    const current = loadCharacterCardByFilename(safeName);
    if (!current) {
      throw new Error(`Failed to read existing card metadata: ${safeName}`);
    }

    const cleanBase64 = String(imageBase64 || '').replace(/^data:[^,]+,/, '');
    const newPngBuf = Buffer.from(cleanBase64, 'base64');
    if (!isPngBuffer(newPngBuf)) {
      throw new Error('Uploaded portrait must be a valid PNG image buffer');
    }

    const ext = path.extname(safeName).toLowerCase();
    if (ext === '.png') {
      await backupOriginalCardPortraitIfNeeded(safeName);
    }

    if (ext === '.png') {
      const updatedPng = writeCardToPngBuffer(newPngBuf, current, {
        writeV3: current.spec === 'chara_card_v3' || current.hasCcv3Chunk,
      });
      await writeFileAtomic(fullPath, updatedPng);
      invalidateThumbnailCache('avatar', safeName);
      await ensureThumbnailFile('avatar', safeName);
      await ensureThumbnailFile('avatar', safeName, { chat: true });
    }

    if (addToGallery) {
      const added = await addCharacterGalleryPortrait(safeName, {
        imageBase64: cleanBase64,
        fileName: `${label || 'portrait'}.png`,
        label: label || 'Portrait',
      });
      if (added?.entry?.id) {
        await saveCharacterMeta(safeName, { activePortraitId: added.entry.id });
      }
    }

    invalidateCardCacheEntry(safeName);
    return getFullCharacterCard(safeName);
  });
}

async function applyGalleryPortraitAsMainAvatar(avatarFilename, portraitId) {
  const safeName = path.basename(String(avatarFilename || ''));
  return withCardFileLock(safeName, async () => {
    const fullPath = path.join(CHARACTERS_DIR, safeName);
    if (!fs.existsSync(fullPath)) {
      throw new Error(`Character card not found: ${safeName}`);
    }

    const current = loadCharacterCardByFilename(safeName);
    if (!current) {
      throw new Error(`Failed to read existing card metadata: ${safeName}`);
    }

    const stored = readCharacterGalleryPortraitBuffer(safeName, portraitId);
    if (!stored || !stored.buffer) {
      throw new Error('Gallery portrait file not found on disk');
    }

    const ext = path.extname(safeName).toLowerCase();
    if (ext === '.png' && isPngBuffer(stored.buffer)) {
      const updatedPng = writeCardToPngBuffer(stored.buffer, current, {
        writeV3: current.spec === 'chara_card_v3' || current.hasCcv3Chunk,
      });
      await writeFileAtomic(fullPath, updatedPng);
      invalidateThumbnailCache('avatar', safeName);
      await ensureThumbnailFile('avatar', safeName);
      await ensureThumbnailFile('avatar', safeName, { chat: true });
    }

    await saveCharacterMeta(safeName, { activePortraitId: stored.entry.id });
    invalidateCardCacheEntry(safeName);
    return getFullCharacterCard(safeName);
  });
}

async function convertCharacterCardToPersona(avatarFilename) {
  const safeName = path.basename(String(avatarFilename || ''));
  const fullPath = path.join(CHARACTERS_DIR, safeName);
  if (!fs.existsSync(fullPath)) {
    throw new Error(`Character card not found: ${safeName}`);
  }

  const card = loadCharacterCardByFilename(safeName);
  if (!card) {
    throw new Error(`Failed to parse character card: ${safeName}`);
  }

  fs.mkdirSync(USER_AVATARS_DIR, { recursive: true });
  const safeStem =
    String(card.name || safeName.replace(/\.(png|json)$/i, '') || 'persona')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .trim() || 'persona';

  let personaAvatar = `${safeStem}.png`;
  let idx = 1;
  while (fs.existsSync(path.join(USER_AVATARS_DIR, personaAvatar))) {
    personaAvatar = `${safeStem}_${idx}.png`;
    idx += 1;
  }

  const ext = path.extname(safeName).toLowerCase();
  if (ext === '.png') {
    await writeFileAtomic(path.join(USER_AVATARS_DIR, personaAvatar), fs.readFileSync(fullPath));
    await ensureThumbnailFile('persona', personaAvatar);
  }

  const personasResult = await savePersona(personaAvatar, {
    name: card.name || safeStem,
    description: card.description || '',
  });

  return {
    createdPersonaAvatar: personaAvatar,
    ...personasResult,
  };
}

export { backupOriginalCardPortraitIfNeeded, replaceCharacterCardAvatar, applyGalleryPortraitAsMainAvatar, convertCharacterCardToPersona };
