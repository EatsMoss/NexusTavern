import { normalizeCardData, writeCardToPngBuffer, serializeCardPayload } from './pngCardCodec.js';
import { ensureThumbnailFile } from './thumbnails.js';
import { saveCharacterMeta } from './characterMetaStore.js';
import { syncTagNamesToAvatar } from './userSettingsStore.js';
import { writeNewCharacterFile, getFullCharacterCard } from './characterCardFiles.js';

/** Creates cards using the canonical file allocator and shared settings lock. */
async function createCharacterCard({
  avatarBase64,
  fields = {},
  characterMeta = null,
  asJson = false,
} = {}) {
  const normalized = normalizeCardData(fields, fields.name || 'character');
  const extension = asJson || !avatarBase64 ? '.json' : '.png';
  let avatar;

  if (extension === '.png') {
    const pngBuf = Buffer.from(String(avatarBase64).replace(/^data:[^,]+,/, ''), 'base64');
    const updatedPng = writeCardToPngBuffer(pngBuf, normalized, {
      writeV3: normalized.spec === 'chara_card_v3',
    });
    avatar = await writeNewCharacterFile(normalized.name, extension, updatedPng);
    await ensureThumbnailFile('avatar', avatar);
  } else {
    const payload = serializeCardPayload(
      normalized,
      normalized.spec === 'chara_card_v3' ? 'v3' : 'v2',
    );
    avatar = await writeNewCharacterFile(normalized.name, extension, JSON.stringify(payload, null, 2));
  }

  if (Array.isArray(normalized.tags) && normalized.tags.length > 0) {
    await syncTagNamesToAvatar(avatar, normalized.tags);
  }
  if (characterMeta && typeof characterMeta === 'object') {
    await saveCharacterMeta(avatar, characterMeta);
  }

  return getFullCharacterCard(avatar);
}

export { createCharacterCard };
