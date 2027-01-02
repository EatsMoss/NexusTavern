import fs from 'node:fs';
import path from 'node:path';
import { safeWriteFileAtomic as writeFileAtomic } from '../utils/safeWriteFile.js';
import { withFileMutation, withFileMutations } from '../utils/fileMutation.js';
import { backupFileSync } from '../utils/fileBackup.js';
import { DEFAULT_USER_DIR } from '../utils/paths.js';
import { loreIndexStore } from './loreIndexStore.js';
import { CURRENT_LORE_SETTINGS_VERSION } from './loreSettingsMigration.js';
import { WORLDS_DIR } from './worldBindingsStore.js';
import {
  readUserSettings,
  writeUserSettings,
  withUserSettingsLock,
} from './cardStore.js';
import { normalizeWorldScanSettings } from '../../src/core/worlds/worldInfoModel.js';
import {
  parseWorldBookDocument,
  serializeWorldBookDocument,
  normalizeLoreEntry,
} from '../../src/core/worlds/worldInfoSerializer.js';
import {
  sanitizeWorldName,
  resolveWorldFilePath,
  getWorldBookByName,
  saveWorldBookFile,
  patchWorldBookOrganizationFile,
  listWorldsDetailed,
} from './worldStore.js';

export async function renameWorldBookFile(oldName, newRawName) {
  return withFileMutations([path.join(DEFAULT_USER_DIR, 'settings.json'), resolveWorldFilePath(oldName).filePath, resolveWorldFilePath(newRawName).filePath], async () => {
  const src = resolveWorldFilePath(oldName);
  if (!fs.existsSync(src.filePath)) {
    throw new Error(`Lorebook not found: ${src.name}`);
  }
  const dst = resolveWorldFilePath(newRawName);
  if (src.name !== dst.name && fs.existsSync(dst.filePath)) {
    throw new Error(`A lorebook named "${dst.name}" already exists`);
  }

  if (src.filePath !== dst.filePath) {
    getWorldBookByName(src.name);
    readUserSettings();
    backupFileSync(path.join(DEFAULT_USER_DIR, 'settings.json'), { force: true });
    backupFileSync(src.filePath, { force: true });
    const content = fs.readFileSync(src.filePath);
    await writeFileAtomic(dst.filePath, content);
    fs.rmSync(src.filePath, { force: true });
    await loreIndexStore.removeIndex(src.name);
    loreIndexStore.invalidate(dst.name);
  }

  await withUserSettingsLock(async () => {
    const settings = readUserSettings();
    let changed = false;

    if (Array.isArray(settings?.world_info?.globalSelect)) {
      settings.world_info.globalSelect = settings.world_info.globalSelect.map((w) => {
        if (w === src.name) {
          changed = true;
          return dst.name;
        }
        return w;
      });
    }
    if (Array.isArray(settings?.world_info?.charLore)) {
      for (const item of settings.world_info.charLore) {
        if (Array.isArray(item?.extraBooks)) {
          item.extraBooks = item.extraBooks.map((w) => {
            if (w === src.name) {
              changed = true;
              return dst.name;
            }
            return w;
          });
        }
      }
    }
    if (settings?.power_user?.persona_descriptions) {
      for (const meta of Object.values(settings.power_user.persona_descriptions)) {
        if (meta && meta.lorebook === src.name) {
          meta.lorebook = dst.name;
          changed = true;
        }
      }
    }

    if (changed) await writeUserSettings(settings);
  });

  return getWorldBookByName(dst.name);
  });
}

export async function duplicateWorldBookFile(sourceName, customName = '') {
  return withFileMutation(WORLDS_DIR, async () => {
  const src = getWorldBookByName(sourceName);
  const desiredBase = sanitizeWorldName(customName) || `${src.name} Copy`;
  let finalName = desiredBase;
  let suffix = 1;
  while (fs.existsSync(path.join(WORLDS_DIR, `${finalName}.json`))) {
    finalName = `${desiredBase} (${suffix})`;
    suffix += 1;
  }

  const serialized = serializeWorldBookDocument(src.entries, src.rawBookExtra);
  await writeFileAtomic(
    path.join(WORLDS_DIR, `${finalName}.json`),
    JSON.stringify(serialized, null, 2),
    'utf8',
  );
  return getWorldBookByName(finalName);
  });
}

export async function deleteWorldBookFile(worldName) {
  return withFileMutations([path.join(DEFAULT_USER_DIR, 'settings.json'), resolveWorldFilePath(worldName).filePath], async () => {
  const { name, filePath } = resolveWorldFilePath(worldName);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Lorebook not found: ${name}`);
  }
  backupFileSync(filePath, { force: true });

  await withUserSettingsLock(async () => {
    const settings = readUserSettings();
    let changed = false;

    if (Array.isArray(settings?.world_info?.globalSelect)) {
      const before = settings.world_info.globalSelect.length;
      settings.world_info.globalSelect = settings.world_info.globalSelect.filter((w) => w !== name);
      if (settings.world_info.globalSelect.length !== before) changed = true;
    }
    if (Array.isArray(settings?.world_info?.charLore)) {
      for (const item of settings.world_info.charLore) {
        if (Array.isArray(item?.extraBooks) && item.extraBooks.includes(name)) {
          item.extraBooks = item.extraBooks.filter((w) => w !== name);
          changed = true;
        }
      }
      settings.world_info.charLore = settings.world_info.charLore.filter(
        (item) => Array.isArray(item?.extraBooks) && item.extraBooks.length > 0,
      );
    }
    if (settings?.power_user?.persona_descriptions) {
      for (const meta of Object.values(settings.power_user.persona_descriptions)) {
        if (meta && meta.lorebook === name) {
          delete meta.lorebook;
          changed = true;
        }
      }
    }
    if (changed) await writeUserSettings(settings);
  });

  fs.rmSync(filePath, { force: true });
  await loreIndexStore.removeIndex(name);
  return { deleted: name };
  });
}


export async function importWorldBookPayloads(items = [], { overwrite = false } = {}) {
  return withFileMutation(WORLDS_DIR, async () => {
  fs.mkdirSync(WORLDS_DIR, { recursive: true });
  const imported = [];

  for (const item of Array.isArray(items) ? items : []) {
    if (!item || typeof item !== 'object') continue;
    const rawDoc = item.data && typeof item.data === 'object' ? item.data : item;
    const bookSource =
      rawDoc.entries && typeof rawDoc.entries === 'object'
        ? rawDoc
        : rawDoc.character_book && typeof rawDoc.character_book === 'object'
          ? rawDoc.character_book
          : rawDoc.data?.character_book && typeof rawDoc.data.character_book === 'object'
            ? rawDoc.data.character_book
            : null;

    if (!bookSource) continue;

    const baseName =
      sanitizeWorldName(item.name || item.fileName || bookSource.name || 'Imported Lorebook') ||
      'Imported Lorebook';
    let targetName = baseName;
    if (!overwrite) {
      let idx = 1;
      while (fs.existsSync(path.join(WORLDS_DIR, `${targetName}.json`))) {
        targetName = `${baseName} (${idx})`;
        idx += 1;
      }
    }

    const parsed = parseWorldBookDocument(bookSource);
    const saved = await saveWorldBookFile(targetName, {
      entries: parsed.entries,
      rawBookExtra: parsed.rawBookExtra,
    });
    imported.push({ name: saved.name, entriesCount: saved.entries.length });
  }

  return imported;
  });
}

export async function transferEntriesBetweenWorldFiles({
  sourceWorld,
  targetWorld,
  entryUids = [],
  mode = 'copy',
} = {}) {
  return withFileMutations([resolveWorldFilePath(sourceWorld).filePath, resolveWorldFilePath(targetWorld).filePath], async () => {
  const srcBook = getWorldBookByName(sourceWorld);
  const dstBook = getWorldBookByName(targetWorld);
  if (srcBook.name === dstBook.name) {
    throw new Error('Source and target lorebook must be different');
  }

  const uidSet = new Set((Array.isArray(entryUids) ? entryUids : []).map(Number));
  const moving = srcBook.entries.filter((e) => uidSet.has(Number(e.uid)));
  if (moving.length === 0) {
    throw new Error('No matching entries selected to transfer');
  }

  const nextUid =
    dstBook.entries.reduce((max, e) => Math.max(max, Number(e.uid) || 0), -1) + 1;
  const appended = moving.map((entry, idx) => {
    const assignedUid = nextUid + idx;
    return normalizeLoreEntry(
      { ...entry, uid: assignedUid, displayIndex: dstBook.entries.length + idx },
      assignedUid,
    );
  });

  // A required backup failure on either participant cancels before the first write.
  backupFileSync(resolveWorldFilePath(dstBook.name).filePath, { force: true });
  if (mode === 'move') backupFileSync(resolveWorldFilePath(srcBook.name).filePath, { force: true });
  const savedDst = await saveWorldBookFile(dstBook.name, {
    entries: [...dstBook.entries, ...appended],
    rawBookExtra: dstBook.rawBookExtra,
  });

  let savedSrc = srcBook;
  if (mode === 'move') {
    const remaining = srcBook.entries.filter((e) => !uidSet.has(Number(e.uid)));
    savedSrc = await saveWorldBookFile(srcBook.name, {
      entries: remaining,
      rawBookExtra: srcBook.rawBookExtra,
    });
  }

  return {
    transferredCount: appended.length,
    sourceBook: savedSrc,
    targetBook: savedDst,
  };
  });
}

export async function saveWorldScanSettingsPatch(patch = {}) {
  return withUserSettingsLock(async () => {
    const settings = readUserSettings();
    if (!settings.world_info || typeof settings.world_info !== 'object') {
      settings.world_info = {};
    }

    const cur = normalizeWorldScanSettings(settings);
    // `retrieval` is a nested block; a partial patch must merge into it instead of
    // replacing the whole group with the patch keys only.
    const next = normalizeWorldScanSettings({
      world_info: {
        ...cur,
        ...patch,
        retrieval: {
          ...cur.retrieval,
          ...(patch.retrieval || {}),
          ...Object.fromEntries(['router', 'embeddings', 'facets'].map((key) => [key, {
            ...cur.retrieval[key], ...(patch.retrieval?.[key] || {}),
          }])),
        },
      },
    });

    settings.world_info.globalSelect = next.globalSelect;
    settings.world_info_depth = next.scanDepth;
    settings.world_info_budget = next.contextBudgetPercent;
    settings.world_info_budget_cap = next.budgetCapTokens;
    settings.world_info_min_activations = next.minActivations;
    settings.world_info_min_activations_depth_max = next.maxDepth;
    settings.world_info_recursive = next.recursive;
    settings.world_info_max_recursion_steps = next.maxRecursionSteps;
    settings.world_info_include_names = next.includeNames;
    settings.world_info_case_sensitive = next.caseSensitive;
    settings.world_info_match_whole_words = next.matchWholeWords;
    settings.world_info_use_group_scoring = next.useGroupScoring;
    settings.world_info_overflow_alert = next.overflowAlert;
    settings.world_info.retrieval = {
      ...next.retrieval,
      settingsVersion: Math.max(
        CURRENT_LORE_SETTINGS_VERSION,
        Number(settings.world_info?.retrieval?.settingsVersion || 0),
      ),
    };

    await writeUserSettings(settings);
    return next;
  });
}

export async function mutateLibraryFolderInWorlds({
  action = 'rename', // 'rename' | 'dissolve'
  folderName = '',
  newFolderName = '',
} = {}) {
  const srcFolder = String(folderName || '').trim();
  if (!srcFolder) throw new Error('Folder name is required');
  const dstFolder = action === 'rename' ? String(newFolderName || '').trim() : '';
  if (action === 'rename' && !dstFolder) {
    throw new Error('New folder name is required');
  }

  const allWorlds = listWorldsDetailed();
  const targetLower = srcFolder.toLowerCase();
  let updatedCount = 0;

  for (const w of allWorlds) {
    if (String(w.libraryFolder || '').trim().toLowerCase() === targetLower) {
      await patchWorldBookOrganizationFile(w.name, {
        libraryFolder: dstFolder,
        ...(dstFolder ? {} : { libraryFolderOrder: null }),
      });
      updatedCount += 1;
    }
  }

  return { updatedCount, folderName: dstFolder };
}

export async function applyWorldLibraryReorderUpdates(updates = []) {
  const safeUpdates = Array.isArray(updates) ? updates : [];
  let updatedCount = 0;

  for (const item of safeUpdates) {
    if (!item || typeof item !== 'object') continue;
    const targetName = String(item.name || '').trim();
    if (!targetName) continue;

    const patch = {};
    if (Object.prototype.hasOwnProperty.call(item, 'libraryFolder')) {
      patch.libraryFolder = String(item.libraryFolder ?? '').trim();
      if (!patch.libraryFolder) {
        patch.libraryFolderOrder = null;
      }
    }
    if (Object.prototype.hasOwnProperty.call(item, 'libraryOrder')) {
      patch.libraryOrder =
        typeof item.libraryOrder === 'number' && Number.isFinite(item.libraryOrder)
          ? Math.max(0, Math.trunc(item.libraryOrder))
          : null;
    }
    if (Object.prototype.hasOwnProperty.call(item, 'libraryFolderOrder')) {
      patch.libraryFolderOrder =
        typeof item.libraryFolderOrder === 'number' &&
        Number.isFinite(item.libraryFolderOrder)
          ? Math.max(0, Math.trunc(item.libraryFolderOrder))
          : null;
    }

    try {
      await patchWorldBookOrganizationFile(targetName, patch);
      updatedCount += 1;
    } catch (error) {
      if (fs.existsSync(resolveWorldFilePath(targetName).filePath)) throw error;
    }
  }

  return { updatedCount };
}
