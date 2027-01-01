import fs from 'node:fs';
import path from 'node:path';
import { safeWriteFileAtomic as writeFileAtomic } from '../utils/safeWriteFile.js';
import { readStoredJson, StoredDataError } from '../utils/storedJson.js';
import { withFileMutation, withFileMutations } from '../utils/fileMutation.js';
import { backupFileSync } from '../utils/fileBackup.js';
import {
  NEXUSTAVERN_CHARACTERS_DIR,
  NEXUSTAVERN_PORTRAITS_DIR,
} from '../utils/paths.js';

/**
 * Manages NexusTavern-specific per-character metadata outside SillyTavern's native structures:
 *   `data/default-user/.nexustavern/characters/<avatar>.json`
 *   `data/default-user/.nexustavern/portraits/<char_slug>/*`
 */

function toMetaFilename(avatarFilename) {
  const safeBase = path.basename(String(avatarFilename || '').trim());
  if (!safeBase) return null;
  return `${safeBase}.json`;
}

function toPortraitSlug(avatarFilename) {
  const safeBase = path
    .basename(String(avatarFilename || '').trim())
    .replace(/\.(png|json)$/i, '')
    .replace(/[^a-zA-Z0-9_-]/g, '_');
  return safeBase || 'character';
}

export function createDefaultCharacterMeta(avatarFilename) {
  return {
    version: 1,
    avatar: path.basename(String(avatarFilename || '')),
    subtitle: '',
    themePresetId: null,
    activePortraitId: null,
    spoilerBlur: false,
    externalMediaAllowed: true,
    sourceUrl: '',
    introsMeta: [],
    groupIntrosMeta: [],
    avatarGallery: [],
    updatedAt: new Date().toISOString(),
  };
}

function normalizeIntrosMetaList(list) {
  if (!Array.isArray(list)) return [];
  return list.map((item) => ({
    ...item,
    title: typeof item?.title === 'string' ? item.title : '',
    portraitUrl:
      typeof item?.portraitUrl === 'string' && item.portraitUrl
        ? item.portraitUrl
        : null,
  }));
}

export function normalizeCharacterMeta(raw, avatarFilename) {
  if (Number(raw?.version) > 1) throw new StoredDataError('unsupported character metadata version');
  const base = createDefaultCharacterMeta(avatarFilename);
  if (!raw || typeof raw !== 'object') return base;

  const introsMeta = normalizeIntrosMetaList(raw.introsMeta);
  const groupIntrosMeta = normalizeIntrosMetaList(raw.groupIntrosMeta);

  const avatarGallery = Array.isArray(raw.avatarGallery)
    ? raw.avatarGallery
        .filter((g) => g && typeof g === 'object' && g.url)
        .map((g, idx) => ({
          ...g,
          id: String(g.id || `p-${idx}`),
          fileName: String(g.fileName || ''),
          url: String(g.url),
          label: String(g.label || ''),
          isOriginal: Boolean(g.isOriginal),
          addedAt: Number(g.addedAt || Date.now()),
        }))
    : [];

  const rawActiveId =
    typeof raw.activePortraitId === 'string' && raw.activePortraitId.trim()
      ? raw.activePortraitId.trim()
      : null;
  const activePortraitId =
    rawActiveId && avatarGallery.some((g) => g.id === rawActiveId)
      ? rawActiveId
      : null;

  return {
    ...raw,
    version: 1,
    avatar: base.avatar,
    subtitle:
      typeof raw.subtitle === 'string'
        ? raw.subtitle.trim().slice(0, 120)
        : '',
    themePresetId:
      typeof raw.themePresetId === 'string' && raw.themePresetId.trim()
        ? raw.themePresetId.trim()
        : null,
    activePortraitId,
    spoilerBlur: Boolean(raw.spoilerBlur),
    externalMediaAllowed:
      raw.externalMediaAllowed !== undefined
        ? Boolean(raw.externalMediaAllowed)
        : true,
    sourceUrl: typeof raw.sourceUrl === 'string' ? raw.sourceUrl.trim() : '',
    introsMeta,
    groupIntrosMeta,
    avatarGallery,
    updatedAt: typeof raw.updatedAt === 'string' ? raw.updatedAt : base.updatedAt,
  };
}

export function readCharacterMeta(avatarFilename) {
  const metaFile = toMetaFilename(avatarFilename);
  if (!metaFile) return createDefaultCharacterMeta(avatarFilename);

  const fullPath = path.join(NEXUSTAVERN_CHARACTERS_DIR, metaFile);
  if (!fs.existsSync(fullPath)) {
    return createDefaultCharacterMeta(avatarFilename);
  }

  return normalizeCharacterMeta(readStoredJson(fullPath), avatarFilename);
}

export async function saveCharacterMeta(avatarFilename, patch = {}) {
  return withFileMutation(path.join(NEXUSTAVERN_CHARACTERS_DIR, toMetaFilename(avatarFilename) || 'invalid.json'), async () => {
    const metaFile = toMetaFilename(avatarFilename);
    if (!metaFile) {
      throw new Error('Invalid character avatar filename for character metadata');
    }

    fs.mkdirSync(NEXUSTAVERN_CHARACTERS_DIR, { recursive: true });
    const current = readCharacterMeta(avatarFilename);
    const merged = normalizeCharacterMeta(
      {
        ...current,
        ...patch,
        updatedAt: new Date().toISOString(),
      },
      avatarFilename,
    );

    const fullPath = path.join(NEXUSTAVERN_CHARACTERS_DIR, metaFile);
    await writeFileAtomic(fullPath, JSON.stringify(merged, null, 2), 'utf8');
    return merged;
  });
}


/**
 * Uploads an image into the character's portrait gallery (`data/default-user/.nexustavern/portraits/<slug>/`)
 * and appends it to `avatarGallery` inside `.nexustavern/characters/<avatar>.json`.
 */
export async function addCharacterGalleryPortrait(
  avatarFilename,
  { imageBase64, fileName = 'portrait.png', label = '' } = {},
) {
  return withFileMutation(path.join(NEXUSTAVERN_CHARACTERS_DIR, toMetaFilename(avatarFilename) || 'invalid.json'), async () => {
    if (!imageBase64) {
      throw new Error('imageBase64 is required to add a character portrait');
    }

    const slug = toPortraitSlug(avatarFilename);
    const portraitDir = path.join(NEXUSTAVERN_PORTRAITS_DIR, slug);
    fs.mkdirSync(portraitDir, { recursive: true });

    const extMatch = String(fileName).match(/\.(png|jpg|jpeg|webp|gif)$/i);
    const ext = extMatch ? extMatch[0].toLowerCase() : '.png';
    const cleanStem =
      path
        .basename(String(fileName || 'portrait'), extMatch ? extMatch[0] : '')
        .replace(/[^a-zA-Z0-9_-]/g, '_')
        .slice(0, 40) || 'portrait';

    const uniqueFile = `${cleanStem}_${Date.now()}${ext}`;
    const fullPath = path.join(portraitDir, uniqueFile);

    const cleanBase64 = String(imageBase64).replace(/^data:[^,]+,/, '');
    const buf = Buffer.from(cleanBase64, 'base64');
    await writeFileAtomic(fullPath, buf);

    const publicUrl = `/user-data/.nexustavern/portraits/${encodeURIComponent(slug)}/${encodeURIComponent(uniqueFile)}`;
    const meta = readCharacterMeta(avatarFilename);
    const entry = {
      id: `p_${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
      fileName: uniqueFile,
      url: publicUrl,
      label: String(label || cleanStem),
      addedAt: Date.now(),
    };

    const nextGallery = [...meta.avatarGallery, entry];
    const updated = await saveCharacterMeta(avatarFilename, {
      avatarGallery: nextGallery,
    });

    return { entry, characterMeta: updated };
  });
}

/**
 * Removes a portrait from the character's portrait gallery and deletes its file on disk.
 * Refuses to delete if it is the only remaining portrait in the gallery.
 */
export async function removeCharacterGalleryPortrait(avatarFilename, portraitId) {
  return withFileMutation(path.join(NEXUSTAVERN_CHARACTERS_DIR, toMetaFilename(avatarFilename) || 'invalid.json'), async () => {
    const meta = readCharacterMeta(avatarFilename);
    const target = meta.avatarGallery.find((item) => item.id === portraitId);
    if (!target) return { characterMeta: meta, switchedActiveToId: null };

    if (meta.avatarGallery.length <= 1) {
      throw new Error('Cannot remove the only remaining portrait.');
    }

    const slug = toPortraitSlug(avatarFilename);
    let portraitFile = null;
    if (target.fileName) {
      const filePath = path.join(
        NEXUSTAVERN_PORTRAITS_DIR,
        slug,
        path.basename(target.fileName),
      );
      if (fs.existsSync(filePath)) {
        backupFileSync(filePath, { force: true });
        portraitFile = filePath;
      }
    }

    const nextGallery = meta.avatarGallery.filter((item) => item.id !== portraitId);
    const nextIntrosMeta = meta.introsMeta.map((intro) =>
      intro.portraitUrl === target.url ? { ...intro, portraitUrl: null } : intro,
    );
    const nextGroupIntrosMeta = (meta.groupIntrosMeta || []).map((intro) =>
      intro.portraitUrl === target.url ? { ...intro, portraitUrl: null } : intro,
    );
    const wasActive =
      meta.activePortraitId === portraitId ||
      (!meta.activePortraitId && meta.avatarGallery[0]?.id === portraitId);
    const nextActiveId = wasActive ? nextGallery[0]?.id || null : meta.activePortraitId;

    const updatedMeta = await saveCharacterMeta(avatarFilename, {
      avatarGallery: nextGallery,
      introsMeta: nextIntrosMeta,
      groupIntrosMeta: nextGroupIntrosMeta,
      activePortraitId: nextActiveId,
    });
    if (portraitFile) fs.rmSync(portraitFile, { force: true });

    return {
      characterMeta: updatedMeta,
      switchedActiveToId: wasActive ? nextActiveId : null,
    };
  });
}

/**
 * Ensures the card's original PNG buffer is backed up into `avatarGallery` before
 * replacing the main portrait or adding alternate portraits, so the original art is never lost.
 */
export async function ensureOriginalPortraitInGallery(avatarFilename, originalPngBuffer) {
  return withFileMutation(path.join(NEXUSTAVERN_CHARACTERS_DIR, toMetaFilename(avatarFilename) || 'invalid.json'), async () => {
    const meta = readCharacterMeta(avatarFilename);
    if (meta.avatarGallery.length > 0 || !originalPngBuffer) {
      return meta;
    }

    const slug = toPortraitSlug(avatarFilename);
    const portraitDir = path.join(NEXUSTAVERN_PORTRAITS_DIR, slug);
    fs.mkdirSync(portraitDir, { recursive: true });

    const uniqueFile = `original_${Date.now()}.png`;
    const fullPath = path.join(portraitDir, uniqueFile);
    await writeFileAtomic(fullPath, originalPngBuffer);

    const publicUrl = `/user-data/.nexustavern/portraits/${encodeURIComponent(slug)}/${encodeURIComponent(uniqueFile)}`;
    const entry = {
      id: `p_orig_${Date.now()}`,
      fileName: uniqueFile,
      url: publicUrl,
      label: 'Original',
      isOriginal: true,
      addedAt: Date.now(),
    };

    return saveCharacterMeta(avatarFilename, {
      avatarGallery: [entry],
      activePortraitId: entry.id,
    });
  });
}

/**
 * Reads the binary buffer of a stored gallery portrait by `portraitId`.
 */
export function readCharacterGalleryPortraitBuffer(avatarFilename, portraitId) {
  const meta = readCharacterMeta(avatarFilename);
  const target = meta.avatarGallery.find((item) => item.id === portraitId);
  if (!target || !target.fileName) return null;

  const slug = toPortraitSlug(avatarFilename);
  const filePath = path.join(
    NEXUSTAVERN_PORTRAITS_DIR,
    slug,
    path.basename(target.fileName),
  );
  if (!fs.existsSync(filePath)) return null;
  return {
    entry: target,
    buffer: fs.readFileSync(filePath),
  };
}

/**
 * Copies `.nexustavern/characters/<src>.json` and its portraits folder when a card is duplicated.
 */
export async function duplicateCharacterMeta(srcAvatar, destAvatar) {
  return withFileMutations([srcAvatar, destAvatar].map((avatar) =>
    path.join(NEXUSTAVERN_CHARACTERS_DIR, toMetaFilename(avatar) || 'invalid.json')), async () => {
  const srcMetaFile = toMetaFilename(srcAvatar);
  if (!srcMetaFile) return null;
  const srcMetaPath = path.join(NEXUSTAVERN_CHARACTERS_DIR, srcMetaFile);
  if (!fs.existsSync(srcMetaPath)) return null;

  const meta = readCharacterMeta(srcAvatar);
  const srcSlug = toPortraitSlug(srcAvatar);
  const destSlug = toPortraitSlug(destAvatar);
  const srcPortraitDir = path.join(NEXUSTAVERN_PORTRAITS_DIR, srcSlug);
  const destPortraitDir = path.join(NEXUSTAVERN_PORTRAITS_DIR, destSlug);

  if (fs.existsSync(srcPortraitDir) && srcSlug !== destSlug) {
    fs.mkdirSync(destPortraitDir, { recursive: true });
    for (const entry of fs.readdirSync(srcPortraitDir, { withFileTypes: true })) {
      if (entry.isFile()) {
        await writeFileAtomic(path.join(destPortraitDir, entry.name), fs.readFileSync(path.join(srcPortraitDir, entry.name)));
      }
    }
  }

  const rewriteUrl = (url) => {
    if (!url || typeof url !== 'string') return url;
    return url.replace(
      `/portraits/${encodeURIComponent(srcSlug)}/`,
      `/portraits/${encodeURIComponent(destSlug)}/`,
    );
  };

  return saveCharacterMeta(destAvatar, {
    ...meta,
    avatar: path.basename(destAvatar),
    introsMeta: meta.introsMeta.map((im) => ({
      ...im,
      portraitUrl: rewriteUrl(im.portraitUrl),
    })),
    groupIntrosMeta: (meta.groupIntrosMeta || []).map((im) => ({
      ...im,
      portraitUrl: rewriteUrl(im.portraitUrl),
    })),
    avatarGallery: meta.avatarGallery.map((g) => ({
      ...g,
      url: rewriteUrl(g.url),
    })),
  });
  });
}

/**
 * Deletes `.nexustavern/characters/<avatar>.json` and its portraits directory when a card is deleted.
 */
export async function deleteCharacterMeta(avatarFilename) {
  return withFileMutation(path.join(NEXUSTAVERN_CHARACTERS_DIR, toMetaFilename(avatarFilename) || 'invalid.json'), async () => {
  const metaFile = toMetaFilename(avatarFilename);
  let metadataPath = null;
  if (metaFile) {
    const fullPath = path.join(NEXUSTAVERN_CHARACTERS_DIR, metaFile);
    if (fs.existsSync(fullPath)) {
      readStoredJson(fullPath);
      backupFileSync(fullPath, { force: true });
      metadataPath = fullPath;
    }
  }

  const slug = toPortraitSlug(avatarFilename);
  const portraitDir = path.join(NEXUSTAVERN_PORTRAITS_DIR, slug);
  if (fs.existsSync(portraitDir)) {
    for (const entry of fs.readdirSync(portraitDir, { withFileTypes: true })) {
      if (entry.isFile()) backupFileSync(path.join(portraitDir, entry.name), { force: true });
    }
    fs.rmSync(portraitDir, { recursive: true, force: true });
  }
  if (metadataPath) fs.rmSync(metadataPath, { force: true });
  });
}
