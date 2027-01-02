import fs from 'node:fs';
import path from 'node:path';
import { safeWriteFileAtomic as writeFileAtomic } from '../utils/safeWriteFile.js';
import { readStoredJson } from '../utils/storedJson.js';
import { withFileMutation } from '../utils/fileMutation.js';
import { loreIndexStore } from './loreIndexStore.js';
import { WORLDS_DIR } from './worldBindingsStore.js';
import { readUserSettings, listCharacterWorldRefsSync } from './cardStore.js';
import {
  normalizeWorldScanSettings,
  estimateLoreTokens,
} from '../../src/core/worlds/worldInfoModel.js';
import {
  parseWorldBookDocument,
  serializeWorldBookDocument,
  normalizeLoreEntry,
} from '../../src/core/worlds/worldInfoSerializer.js';
import {
  extractWorldBookOrganization,
  mergeWorldBookOrganizationIntoExtra,
} from '../../src/core/worlds/worldBookOrganization.js';

export function sanitizeWorldName(rawName = '') {
  return String(rawName || '')
    .replace(/\.json$/i, '')
    .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
    .trim();
}

export function resolveWorldFilePath(rawName = '') {
  const clean = sanitizeWorldName(rawName);
  if (!clean) throw new Error('Lorebook name is required');
  return {
    name: clean,
    fileName: `${clean}.json`,
    filePath: path.join(WORLDS_DIR, `${clean}.json`),
  };
}

const worldSummaryCache = new Map();

export function listWorldsDetailed() {
  if (!fs.existsSync(WORLDS_DIR)) return [];
  const settings = readUserSettings();
  const scanCfg = normalizeWorldScanSettings(settings);
  const globalSet = new Set(scanCfg.globalSelect);

  const charLore = Array.isArray(settings?.world_info?.charLore)
    ? settings.world_info.charLore
    : [];
  const cardRefs = listCharacterWorldRefsSync();
  const cardByLookup = new Map();
  for (const ref of cardRefs) {
    cardByLookup.set(ref.avatar.toLowerCase(), ref.avatar);
    cardByLookup.set(ref.avatar.replace(/\.(png|json)$/i, '').toLowerCase(), ref.avatar);
    if (ref.name) cardByLookup.set(ref.name.toLowerCase(), ref.avatar);
  }

  const boundAvatarsByWorldLower = new Map();
  const addBoundAvatar = (worldName, avatarKey) => {
    const wClean = String(worldName || '').trim().toLowerCase();
    const aClean = String(avatarKey || '').trim();
    if (!wClean || !aClean) return;
    if (!boundAvatarsByWorldLower.has(wClean)) {
      boundAvatarsByWorldLower.set(wClean, new Set());
    }
    boundAvatarsByWorldLower.get(wClean).add(aClean);
  };

  for (const ref of cardRefs) {
    if (ref.primaryWorld) {
      addBoundAvatar(ref.primaryWorld, ref.avatar);
    }
  }

  const auxBoundSet = new Set();
  for (const row of charLore) {
    const rawTarget = String(row?.name || '').trim();
    const resolvedAvatar = cardByLookup.get(rawTarget.toLowerCase()) || rawTarget;
    if (Array.isArray(row?.extraBooks)) {
      for (const b of row.extraBooks) {
        const cleanBook = String(b || '').trim();
        if (cleanBook) {
          auxBoundSet.add(cleanBook);
          if (resolvedAvatar) addBoundAvatar(cleanBook, resolvedAvatar);
        }
      }
    }
  }

  const personaDesc = settings?.power_user?.persona_descriptions || {};
  const personaBoundSet = new Set();
  for (const meta of Object.values(personaDesc)) {
    if (meta?.lorebook) personaBoundSet.add(String(meta.lorebook).trim());
  }

  const files = fs
    .readdirSync(WORLDS_DIR, { withFileTypes: true })
    .filter((e) => e.isFile() && e.name.toLowerCase().endsWith('.json'));

  const seenPaths = new Set();
  const out = [];
  for (const entry of files) {
    const fullPath = path.join(WORLDS_DIR, entry.name);
    seenPaths.add(fullPath);
    const stat = fs.statSync(fullPath);
    const mtimeMs = stat.mtimeMs;
    const size = stat.size;
    let cached = worldSummaryCache.get(fullPath);
    if (!cached || cached.mtimeMs !== mtimeMs || cached.size !== size) {
      const raw = readStoredJson(fullPath);
      const parsed = parseWorldBookDocument(raw);
      const entriesCount = parsed.entries.length;
      const org = extractWorldBookOrganization(
        parsed.rawBookExtra,
        parsed.entries.map((e) => e.uid),
      );
      let activeCount = 0;
      let constantCount = 0;
      let totalTokens = 0;
      for (const it of parsed.entries) {
        if (!it.disable) {
          activeCount += 1;
          if (it.constant) constantCount += 1;
          totalTokens += estimateLoreTokens(it.content);
        }
      }
      cached = {
        mtimeMs,
        size,
        summary: {
          entriesCount,
          activeCount,
          constantCount,
          totalTokens,
          libraryFolder: org.libraryFolder || '',
          libraryOrder: org.libraryOrder,
          libraryFolderOrder: org.libraryFolderOrder,
          coverImage: org.coverImage || '',
          sectionsCount: org.sections.length,
          foldersCount: org.folders.length,
        },
      };
      worldSummaryCache.set(fullPath, cached);
    }
    const {
      entriesCount,
      activeCount,
      constantCount,
      totalTokens,
      libraryFolder,
      libraryOrder,
      libraryFolderOrder,
      coverImage,
      sectionsCount,
      foldersCount,
    } = cached.summary;
    const name = entry.name.replace(/\.json$/i, '');
    const boundSet = boundAvatarsByWorldLower.get(name.toLowerCase());
    const boundCharacterAvatars = boundSet ? Array.from(boundSet) : [];
    out.push({
      name,
      fileName: entry.name,
      entriesCount,
      activeCount,
      constantCount,
      totalTokens,
      libraryFolder,
      libraryOrder,
      libraryFolderOrder,
      coverImage,
      sectionsCount,
      foldersCount,
      boundCharacterAvatars,
      isGlobal: globalSet.has(name),
      isCharAuxBound: auxBoundSet.has(name) || boundCharacterAvatars.length > 0,
      isPersonaBound: personaBoundSet.has(name),
      lastModified: mtimeMs ? new Date(mtimeMs).toISOString() : null,
    });
  }

  for (const key of worldSummaryCache.keys()) {
    if (!seenPaths.has(key)) worldSummaryCache.delete(key);
  }

  out.sort((a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: 'base' }));
  return out;
}

export function getWorldBookByName(worldName) {
  const { name, fileName, filePath } = resolveWorldFilePath(worldName);
  if (!fs.existsSync(filePath)) {
    throw new Error(`Lorebook not found: ${name}`);
  }
  const raw = readStoredJson(filePath);
  const parsed = parseWorldBookDocument(raw);
  const organization = extractWorldBookOrganization(
    parsed.rawBookExtra,
    parsed.entries.map((e) => e.uid),
  );
  return {
    name,
    fileName,
    entries: parsed.entries,
    rawBookExtra: parsed.rawBookExtra,
    organization,
  };
}

export async function createWorldBookFile({
  name,
  entries = [],
  rawBookExtra = {},
  libraryFolder = '',
  libraryOrder = null,
  libraryFolderOrder = null,
  coverImage = '',
} = {}) {
  return withFileMutation(WORLDS_DIR, async () => {
  fs.mkdirSync(WORLDS_DIR, { recursive: true });
  const baseName = sanitizeWorldName(name) || 'New Lorebook';
  let finalName = baseName;
  let counter = 1;
  while (fs.existsSync(path.join(WORLDS_DIR, `${finalName}.json`))) {
    finalName = `${baseName} (${counter})`;
    counter += 1;
  }

  const normalizedEntries = (Array.isArray(entries) ? entries : []).map((e, idx) =>
    normalizeLoreEntry(e, idx),
  );
  const nextExtra = mergeWorldBookOrganizationIntoExtra(
    rawBookExtra,
    {
      ...(libraryFolder ? { libraryFolder } : {}),
      ...(typeof libraryOrder === 'number' ? { libraryOrder } : {}),
      ...(libraryFolder && typeof libraryFolderOrder === 'number'
        ? { libraryFolderOrder }
        : {}),
      ...(coverImage ? { coverImage } : {}),
    },
    normalizedEntries.map((e) => e.uid),
  );
  const serialized = serializeWorldBookDocument(normalizedEntries, nextExtra);
  const fullPath = path.join(WORLDS_DIR, `${finalName}.json`);
  await writeFileAtomic(fullPath, JSON.stringify(serialized, null, 2), 'utf8');
  return getWorldBookByName(finalName);
  });
}

export async function saveWorldBookFile(worldName, { entries = [], rawBookExtra } = {}) {
  return withFileMutation(resolveWorldFilePath(worldName).filePath, async () => {
    fs.mkdirSync(WORLDS_DIR, { recursive: true });
    const { name, filePath } = resolveWorldFilePath(worldName);

    let preservedExtra = rawBookExtra;
    if (preservedExtra === undefined && fs.existsSync(filePath)) {
      const existing = parseWorldBookDocument(readStoredJson(filePath));
      preservedExtra = existing.rawBookExtra;
    }

    const normalizedEntries = (Array.isArray(entries) ? entries : []).map((e, idx) =>
      normalizeLoreEntry(e, idx),
    );
    const cleanedExtra = mergeWorldBookOrganizationIntoExtra(
      preservedExtra || {},
      {},
      normalizedEntries.map((e) => e.uid),
    );
    const serialized = serializeWorldBookDocument(normalizedEntries, cleanedExtra);
    await writeFileAtomic(filePath, JSON.stringify(serialized, null, 2), 'utf8');
    loreIndexStore.invalidate(name);
    return getWorldBookByName(name);
  });
}

export async function patchWorldBookOrganizationFile(worldName, orgPatch = {}) {
  return withFileMutation(resolveWorldFilePath(worldName).filePath, async () => {
    const existing = getWorldBookByName(worldName);
    const nextExtra = mergeWorldBookOrganizationIntoExtra(
      existing.rawBookExtra,
      orgPatch,
      existing.entries.map((e) => e.uid),
    );
    return saveWorldBookFile(existing.name, {
      entries: existing.entries,
      rawBookExtra: nextExtra,
    });
  });
}
