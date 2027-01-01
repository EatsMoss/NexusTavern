import fs from 'node:fs';
import { withFileMutation, withFileMutations } from '../utils/fileMutation.js';
import { backupFileSync } from '../utils/fileBackup.js';
import path from 'node:path';
import { safeWriteFileAtomic as writeFileAtomic } from '../utils/safeWriteFile.js';
import { DEFAULT_USER_DIR, ensureUserDirectories } from '../utils/paths.js';
import {
  buildBackgroundPublicUrl,
  isGifFileName,
  sanitizeBackgroundFileName,
} from '../../src/core/customization/stageBackdropMath.js';

export const BACKGROUNDS_DIR = path.join(DEFAULT_USER_DIR, 'backgrounds');

export const ALLOWED_BACKGROUND_IMAGE_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.avif',
]);

const MIME_TO_EXT = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
};

const MAX_BG_BYTES = 35 * 1024 * 1024;

let cachedList = null;
let cachedDirMtimeMs = -1;

export function invalidateBackgroundsCache() {
  cachedList = null;
  cachedDirMtimeMs = -1;
}

function toDisplayTitle(fileName) {
  const ext = path.extname(fileName);
  return path.basename(fileName, ext).replace(/[_]+/g, ' ').trim() || fileName;
}

function sanitizeBaseStem(rawStem, fallback = 'background') {
  const cleaned = String(rawStem || '')
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, ' ')
    .replace(/\s+/g, ' ')
    .replace(/^\.+|\.+$/g, '')
    .trim()
    .slice(0, 140);
  return cleaned || fallback;
}

function resolveUniqueFileName(targetDir, desiredStem, ext) {
  const baseName = `${desiredStem}${ext}`;
  if (!fs.existsSync(path.join(targetDir, baseName))) {
    return baseName;
  }
  let counter = 2;
  while (counter < 9999) {
    const candidate = `${desiredStem} (${counter})${ext}`;
    if (!fs.existsSync(path.join(targetDir, candidate))) {
      return candidate;
    }
    counter += 1;
  }
  return `${desiredStem}-${Date.now().toString(36)}${ext}`;
}

export function listBackgroundFiles() {
  ensureUserDirectories();
  let dirStat;
  try {
    dirStat = fs.statSync(BACKGROUNDS_DIR);
  } catch {
    return [];
  }

  if (cachedList && dirStat.mtimeMs === cachedDirMtimeMs) {
    return cachedList;
  }

  let entries;
  try {
    entries = fs.readdirSync(BACKGROUNDS_DIR, { withFileTypes: true });
  } catch {
    return [];
  }

  const items = [];
  for (const entry of entries) {
    if (!entry.isFile()) continue;
    const fileName = entry.name;
    if (!fileName || fileName.startsWith('.') || fileName === '__transparent.png') continue;
    const ext = path.extname(fileName).toLowerCase();
    if (!ALLOWED_BACKGROUND_IMAGE_EXTS.has(ext)) continue;

    let fStat;
    try {
      fStat = fs.statSync(path.join(BACKGROUNDS_DIR, fileName));
    } catch {
      continue;
    }
    if (fStat.size <= 0) continue;

    items.push({
      fileName,
      title: toDisplayTitle(fileName),
      ext: ext.slice(1),
      isGif: isGifFileName(fileName),
      size: fStat.size,
      mtimeMs: Math.round(fStat.mtimeMs),
      url: buildBackgroundPublicUrl(fileName),
    });
  }

  items.sort((a, b) =>
    a.title.localeCompare(b.title, undefined, { numeric: true, sensitivity: 'base' }),
  );

  cachedDirMtimeMs = dirStat.mtimeMs;
  cachedList = items;
  return items;
}

function parseImageDataUrl(rawDataUrl, rawFileName) {
  const match = /^data:([^;,]+);base64,([A-Za-z0-9+/=\s]+)$/.exec(String(rawDataUrl || '').trim());
  if (!match) {
    throw new Error('Invalid image payload; expected base64 data URL.');
  }
  const mime = match[1].toLowerCase().trim();
  const base64 = match[2].replace(/\s+/g, '');
  const rawExt = path.extname(String(rawFileName || '')).toLowerCase();
  const ext = ALLOWED_BACKGROUND_IMAGE_EXTS.has(rawExt)
    ? rawExt
    : MIME_TO_EXT[mime] || '';

  if (!ext || !ALLOWED_BACKGROUND_IMAGE_EXTS.has(ext)) {
    throw new Error('Unsupported background format. Use PNG, JPG, WebP, GIF, or AVIF.');
  }

  const buffer = Buffer.from(base64, 'base64');
  if (buffer.length < 16 || buffer.length > MAX_BG_BYTES) {
    throw new Error('Background file size must be between 16 bytes and 35 MB.');
  }

  const stemSource = rawExt ? path.basename(String(rawFileName || ''), rawExt) : rawFileName;
  const stem = sanitizeBaseStem(stemSource, 'background');
  return { buffer, stem, ext };
}

export async function saveUploadedBackgrounds(rawItems = []) {
  return withFileMutation(BACKGROUNDS_DIR, async () => {
    ensureUserDirectories();
    const list = Array.isArray(rawItems) ? rawItems : [rawItems];
    if (list.length === 0) {
      throw new Error('No background image files provided.');
    }

    const uploaded = [];
    for (const item of list.slice(0, 24)) {
      if (!item || typeof item !== 'object') continue;
      const { buffer, stem, ext } = parseImageDataUrl(item.dataUrl, item.fileName);
      const storedFileName = resolveUniqueFileName(BACKGROUNDS_DIR, stem, ext);
      const fullPath = path.join(BACKGROUNDS_DIR, storedFileName);
      await writeFileAtomic(fullPath, buffer);
      const stat = fs.statSync(fullPath);
      uploaded.push({
        fileName: storedFileName,
        title: toDisplayTitle(storedFileName),
        ext: ext.slice(1),
        isGif: isGifFileName(storedFileName),
        size: stat.size,
        mtimeMs: Math.round(stat.mtimeMs),
        url: buildBackgroundPublicUrl(storedFileName),
      });
    }

    if (uploaded.length === 0) {
      throw new Error('No valid background images were uploaded.');
    }

    invalidateBackgroundsCache();
    return {
      uploaded,
      backgrounds: listBackgroundFiles(),
    };
  });
}

export async function renameBackgroundFileOnDisk(currentFileName, nextRawTitle) {
  return withFileMutation(BACKGROUNDS_DIR, async () => {
    ensureUserDirectories();
    const safeCurrent = sanitizeBackgroundFileName(currentFileName);
    if (!safeCurrent) throw new Error('Invalid background file name.');

    const srcPath = path.join(BACKGROUNDS_DIR, safeCurrent);
    if (!fs.existsSync(srcPath)) {
      throw new Error('Background image not found.');
    }

    const ext = path.extname(safeCurrent);
    const cleanTitleInput = String(nextRawTitle || '')
      .trim()
      .replace(new RegExp(`${ext.replace('.', '\\.')}$`, 'i'), '');
    const nextStem = sanitizeBaseStem(cleanTitleInput, '');
    if (!nextStem) {
      throw new Error('Please enter a valid background name.');
    }

    const desiredName = `${nextStem}${ext}`;
    if (desiredName === safeCurrent) {
      return { oldFileName: safeCurrent, newFileName: safeCurrent };
    }

    const destPath = path.join(BACKGROUNDS_DIR, desiredName);
    if (
      fs.existsSync(destPath) &&
      desiredName.toLowerCase() !== safeCurrent.toLowerCase()
    ) {
      throw new Error(`A background named "${desiredName}" already exists.`);
    }

    await withFileMutations([srcPath, destPath], async () => {
      backupFileSync(srcPath, { force: true });
      await fs.promises.rename(srcPath, destPath);
    });
    invalidateBackgroundsCache();
    return { oldFileName: safeCurrent, newFileName: desiredName };
  });
}

export async function deleteBackgroundFileOnDisk(fileName) {
  return withFileMutation(BACKGROUNDS_DIR, () => withFileMutation(path.join(BACKGROUNDS_DIR, sanitizeBackgroundFileName(fileName)), async () => {
    ensureUserDirectories();
    const safeName = sanitizeBackgroundFileName(fileName);
    if (!safeName) throw new Error('Invalid background file name.');
    const fullPath = path.join(BACKGROUNDS_DIR, safeName);
    let removed = false;
    if (fs.existsSync(fullPath)) {
      backupFileSync(fullPath, { force: true });
      await fs.promises.unlink(fullPath);
      removed = true;
    }
    invalidateBackgroundsCache();
    return removed;
  }));
}

