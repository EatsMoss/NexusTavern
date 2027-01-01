import fs from 'node:fs';
import path from 'node:path';
import { assertStoredFileReadable } from '../utils/storedJson.js';
import { withFileMutation, withFileMutations } from '../utils/fileMutation.js';
import { backupFileSync } from '../utils/fileBackup.js';
import { invalidateThumbnailCache } from './thumbnails.js';
import { duplicateCharacterMeta, deleteCharacterMeta } from './characterMetaStore.js';
import { CHARACTERS_DIR, CHATS_DIR } from './cardPaths.js';
import { invalidateCardCacheEntry, chatFolderCache } from './cardIndexCache.js';
import { withUserSettingsLock, readUserSettings, writeUserSettings } from './userSettingsStore.js';
import { getCharacterChatStats } from './cardChatStats.js';
import { resolveMappedTagIds } from './cardSummaryModel.js';
import { loadCharacterCardByFilename, writeNewCharacterFile, getFullCharacterCard, withCardFileLock } from './characterCardFiles.js';

/** Duplicates and removes card resources with shared file locks and cache invalidation. */
async function duplicateCharacterCard(avatarFilename) {
  const safeName = path.basename(avatarFilename);
  const srcPath = path.join(CHARACTERS_DIR, safeName);
  if (!fs.existsSync(srcPath)) {
    throw new Error(`Character card not found: ${safeName}`);
  }

  const card = loadCharacterCardByFilename(safeName);
  const baseName = `${card?.name || safeName.replace(/\.(png|json)$/i, '')} copy`;
  const extension = path.extname(safeName).toLowerCase() || '.png';
  const avatar = await writeNewCharacterFile(baseName, extension, fs.readFileSync(srcPath));

  await withUserSettingsLock(async () => {
    const settings = readUserSettings();
    const assigned = resolveMappedTagIds({ avatar: safeName }, settings);
    if (assigned.length > 0) {
      if (!settings.tag_map || typeof settings.tag_map !== 'object') settings.tag_map = {};
      settings.tag_map[avatar] = assigned;
      await writeUserSettings(settings);
    }
  });

  await duplicateCharacterMeta(safeName, avatar);

  invalidateCardCacheEntry(avatar);
  return getFullCharacterCard(avatar);
}

async function deleteCharacterCards(
  avatarFilenames = [],
  { deleteChats = true } = {},
) {
  const deletedFiles = [];
  readUserSettings();

  for (const rawName of avatarFilenames) {
    const safeName = path.basename(String(rawName || ''));
    if (!safeName) continue;

    await withCardFileLock(safeName, async () => {
      const fullPath = path.join(CHARACTERS_DIR, safeName);
      if (!fs.existsSync(fullPath)) return;

      const card = loadCharacterCardByFilename(safeName);
      const resolvedChatFolder =
        deleteChats && card
          ? getCharacterChatStats(card)?.chatFolder ||
            String(card.avatar || safeName).replace(/\.(png|json)$/i, '')
          : '';

      const chatsPath = path.join(CHATS_DIR, path.basename(resolvedChatFolder || safeName));
      await withFileMutation(chatsPath, async () => {
        const chatFiles = deleteChats && resolvedChatFolder && fs.existsSync(chatsPath)
          ? fs.readdirSync(chatsPath, { withFileTypes: true }).filter((entry) => entry.isFile() && entry.name.toLowerCase().endsWith('.jsonl'))
            .map((entry) => path.join(chatsPath, entry.name)) : [];
        await withFileMutations(chatFiles, async () => {
          for (const chatPath of chatFiles) assertStoredFileReadable(chatPath);
          for (const chatPath of chatFiles) backupFileSync(chatPath, { force: true });
          backupFileSync(fullPath, { force: true });
          await deleteCharacterMeta(safeName);
          fs.rmSync(fullPath, { force: true });
          invalidateThumbnailCache('avatar', safeName);

          if (deleteChats && resolvedChatFolder) {
            for (const chatPath of chatFiles) fs.unlinkSync(chatPath);
            chatFolderCache.clear();
          }

          invalidateCardCacheEntry(safeName);
          deletedFiles.push(safeName);
        });
      });
    });
  }

  if (deletedFiles.length > 0) {
    await withUserSettingsLock(async () => {
      const settings = readUserSettings();
      let dirty = false;
      for (const safeName of deletedFiles) {
        if (settings.tag_map && Object.prototype.hasOwnProperty.call(settings.tag_map, safeName)) {
          delete settings.tag_map[safeName];
          dirty = true;
        }
      }
      if (dirty) {
        await writeUserSettings(settings);
      }
    });
  }

  return { deleted: deletedFiles, count: deletedFiles.length };
}

export { duplicateCharacterCard, deleteCharacterCards };
