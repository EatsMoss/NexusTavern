import fs from 'node:fs';
import fsp from 'node:fs/promises';
import path from 'node:path';
import crypto from 'node:crypto';
import { USER_IMAGES_DIR, ensureUserDirectories } from '../utils/paths.js';
import { withFileMutation, withFileMutations } from '../utils/fileMutation.js';
import { safeWriteFileAtomic as writeFileAtomic } from '../utils/safeWriteFile.js';
import { invalidRequest } from '../utils/httpErrors.js';
import { removeGalleryThumbnailFile } from './thumbnails.js';

export const ALLOWED_IMAGE_EXTS = new Set([
  '.png',
  '.jpg',
  '.jpeg',
  '.webp',
  '.gif',
  '.avif',
  '.bmp',
  '.svg',
]);

export const ALLOWED_VIDEO_EXTS = new Set([
  '.mp4',
  '.webm',
  '.ogg',
  '.mov',
  '.mkv',
  '.avi',
]);

const MIME_TO_EXT = {
  'image/png': '.png',
  'image/jpeg': '.jpg',
  'image/jpg': '.jpg',
  'image/webp': '.webp',
  'image/gif': '.gif',
  'image/avif': '.avif',
  'image/bmp': '.bmp',
  'image/svg+xml': '.svg',
  'video/mp4': '.mp4',
  'video/webm': '.webm',
  'video/ogg': '.ogg',
  'video/quicktime': '.mov',
  'video/x-matroska': '.mkv',
  'video/x-msvideo': '.avi',
};

const MAX_MEDIA_BYTES = 45 * 1024 * 1024;
const MAX_DIM_CACHE_ENTRIES = 8192;
const dimensionCache = new Map();

function parsePngDimensions(buf) {
  if (buf.length < 24) return null;
  if (
    buf[0] !== 0x89 ||
    buf[1] !== 0x50 ||
    buf[2] !== 0x4e ||
    buf[3] !== 0x47
  ) {
    return null;
  }
  const width = buf.readUInt32BE(16);
  const height = buf.readUInt32BE(20);
  return width > 0 && height > 0 ? { width, height } : null;
}

function parseGifDimensions(buf) {
  if (buf.length < 10) return null;
  if (buf[0] !== 0x47 || buf[1] !== 0x49 || buf[2] !== 0x46) return null;
  const width = buf.readUInt16LE(6);
  const height = buf.readUInt16LE(8);
  return width > 0 && height > 0 ? { width, height } : null;
}

function parseBmpDimensions(buf) {
  if (buf.length < 26) return null;
  if (buf[0] !== 0x42 || buf[1] !== 0x4d) return null;
  const width = buf.readInt32LE(18);
  const height = Math.abs(buf.readInt32LE(22));
  return width > 0 && height > 0 ? { width, height } : null;
}

function parseWebpDimensions(buf) {
  if (buf.length < 30) return null;
  if (buf.toString('ascii', 0, 4) !== 'RIFF' || buf.toString('ascii', 8, 12) !== 'WEBP') {
    return null;
  }
  const chunk = buf.toString('ascii', 12, 16);
  if (chunk === 'VP8X' && buf.length >= 30) {
    const width = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    const height = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (chunk === 'VP8 ' && buf.length >= 30) {
    const width = buf.readUInt16LE(26) & 0x3fff;
    const height = buf.readUInt16LE(28) & 0x3fff;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  if (chunk === 'VP8L' && buf.length >= 25) {
    const bits = buf.readUInt32LE(21);
    const width = (bits & 0x3fff) + 1;
    const height = ((bits >> 14) & 0x3fff) + 1;
    return width > 0 && height > 0 ? { width, height } : null;
  }
  return null;
}

function parseJpegDimensions(buf) {
  if (buf.length < 4 || buf[0] !== 0xff || buf[1] !== 0xd8) return null;
  let offset = 2;
  while (offset + 8 < buf.length) {
    if (buf[offset] !== 0xff) {
      offset += 1;
      continue;
    }
    while (offset < buf.length && buf[offset] === 0xff) offset += 1;
    if (offset >= buf.length) break;
    const marker = buf[offset];
    offset += 1;
    if (marker === 0xd8 || marker === 0xd9 || marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) {
      continue;
    }
    if (offset + 2 > buf.length) break;
    const segLen = buf.readUInt16BE(offset);
    if (segLen < 2) break;
    const isSof =
      (marker >= 0xc0 && marker <= 0xc3) ||
      (marker >= 0xc5 && marker <= 0xc7) ||
      (marker >= 0xc9 && marker <= 0xcb) ||
      (marker >= 0xcd && marker <= 0xcf);
    if (isSof && offset + 7 <= buf.length) {
      const height = buf.readUInt16BE(offset + 3);
      const width = buf.readUInt16BE(offset + 5);
      return width > 0 && height > 0 ? { width, height } : null;
    }
    offset += segLen;
  }
  return null;
}

export function readImageDimensionsFromBuffer(buf, ext = '') {
  if (!buf || buf.length < 10) return null;
  const lower = String(ext || '').toLowerCase();
  if (lower === '.png') return parsePngDimensions(buf);
  if (lower === '.jpg' || lower === '.jpeg') return parseJpegDimensions(buf);
  if (lower === '.webp') return parseWebpDimensions(buf);
  if (lower === '.gif') return parseGifDimensions(buf);
  if (lower === '.bmp') return parseBmpDimensions(buf);
  return (
    parsePngDimensions(buf) ||
    parseJpegDimensions(buf) ||
    parseWebpDimensions(buf) ||
    parseGifDimensions(buf) ||
    parseBmpDimensions(buf)
  );
}

function readImageDimensionsCached(filePath, ext, st) {
  if (isVideoExt(ext) || ext === '.svg') return null;
  const cached = dimensionCache.get(filePath);
  if (cached && cached.mtimeMs === st.mtimeMs && cached.size === st.size) {
    return cached.dims;
  }
  let dims;
  let fd = null;
  try {
    const readSize = ext === '.jpg' || ext === '.jpeg' ? Math.min(st.size, 32768) : Math.min(st.size, 64);
    const buf = Buffer.allocUnsafe(readSize);
    fd = fs.openSync(filePath, 'r');
    const bytesRead = fs.readSync(fd, buf, 0, readSize, 0);
    dims = readImageDimensionsFromBuffer(buf.subarray(0, bytesRead), ext);
  } catch {
    dims = null;
  } finally {
    if (fd !== null) {
      try {
        fs.closeSync(fd);
      } catch {
        // ignore close error
      }
    }
  }
  if (dimensionCache.size >= MAX_DIM_CACHE_ENTRIES) {
    const oldest = dimensionCache.keys().next().value;
    if (oldest !== undefined) dimensionCache.delete(oldest);
  }
  dimensionCache.set(filePath, { mtimeMs: st.mtimeMs, size: st.size, dims });
  return dims;
}

export function isAllowedMediaExt(ext) {
  const lower = String(ext || '').toLowerCase();
  return ALLOWED_IMAGE_EXTS.has(lower) || ALLOWED_VIDEO_EXTS.has(lower);
}

export function isVideoExt(ext) {
  return ALLOWED_VIDEO_EXTS.has(String(ext || '').toLowerCase());
}

export function sanitizeMediaFolderName(rawName) {
  const trimmed = String(rawName || '').trim();
  if (!trimmed) return '';
  const cleaned = trimmed
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_')
    .replace(/^\.+|\.+$/g, '')
    .trim()
    .slice(0, 120);
  if (!cleaned || cleaned === '.' || cleaned === '..') return '';
  return cleaned;
}

export function sanitizeMediaFileName(rawName) {
  const base = path.basename(String(rawName || '').replace(/\\/g, '/')).trim();
  if (!base || base === '.' || base === '..') return '';
  const cleaned = base
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_')
    .replace(/^\.+/, '')
    .trim()
    .slice(0, 180);
  return cleaned || '';
}

export function resolveMediaFolderPath(folderName) {
  const safe = sanitizeMediaFolderName(folderName);
  if (!safe) throw invalidRequest('Invalid media folder name.');
  const rootResolved = path.resolve(USER_IMAGES_DIR);
  const fullPath = path.resolve(USER_IMAGES_DIR, safe);
  if (!fullPath.startsWith(`${rootResolved}${path.sep}`)) {
    throw invalidRequest('Media folder path escapes user/images.');
  }
  return { folder: safe, dirPath: fullPath };
}

export function resolveMediaFilePath(folderName, fileName) {
  const { folder, dirPath } = resolveMediaFolderPath(folderName);
  const safeFile = sanitizeMediaFileName(fileName);
  if (!safeFile) throw invalidRequest('Invalid media file name.');
  const filePath = path.resolve(dirPath, safeFile);
  if (!filePath.startsWith(`${dirPath}${path.sep}`)) {
    throw invalidRequest('Media file path escapes target folder.');
  }
  return { folder, fileName: safeFile, dirPath, filePath };
}

export function buildMediaPublicUrl(folder, fileName) {
  return `/user-data/user/images/${encodeURIComponent(folder)}/${encodeURIComponent(fileName)}`;
}

export function buildMediaThumbUrl(folder, fileName, ext) {
  const lower = String(ext || path.extname(fileName)).toLowerCase();
  if (lower === '.png') {
    return `/api/media/thumb?folder=${encodeURIComponent(folder)}&file=${encodeURIComponent(fileName)}`;
  }
  return buildMediaPublicUrl(folder, fileName);
}

function parseMediaDataUrl(dataUrlOrBase64 = '') {
  const str = String(dataUrlOrBase64 || '').trim();
  if (!str) throw invalidRequest('Empty media payload.');
  const match = str.match(/^data:([^;,]+)?(?:;charset=[^;,]+)?;base64,([\s\S]+)$/i);
  if (match) {
    return {
      mimeType: String(match[1] || 'application/octet-stream').trim().toLowerCase(),
      buffer: Buffer.from(match[2], 'base64'),
    };
  }
  return {
    mimeType: 'application/octet-stream',
    buffer: Buffer.from(str, 'base64'),
  };
}

function inferTimestampFromName(name) {
  const str = String(name || '');
  const m13 = str.match(/(?:^|\D)(1[5-9]\d{11})(?:\D|$)/);
  if (m13) return Number(m13[1]);
  const mDate = str.match(/(20\d{2})[-_]?([01]\d)[-_]?([0-3]\d)/);
  if (mDate) {
    const dt = new Date(Number(mDate[1]), Number(mDate[2]) - 1, Number(mDate[3]));
    if (!Number.isNaN(dt.getTime())) return dt.getTime();
  }
  return 0;
}

const folderSummaryCache = new Map();
const MAX_FOLDER_SUMMARY_CACHE = 256;

function scanFolderSummary(folderName, dirPath) {
  let dirMtimeMs;
  try {
    dirMtimeMs = fs.statSync(dirPath).mtimeMs;
    const cached = folderSummaryCache.get(dirPath);
    if (cached && cached.dirMtimeMs === dirMtimeMs && cached.folderName === folderName) {
      return cached.summary;
    }
  } catch {
    folderSummaryCache.delete(dirPath);
    return { name: folderName, count: 0, latestMtime: 0, cover: null };
  }

  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    folderSummaryCache.delete(dirPath);
    return { name: folderName, count: 0, latestMtime: 0, cover: null };
  }

  let count = 0;
  let latestMtime = 0;
  let bestImage = null;
  let bestAny = null;

  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.')) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!isAllowedMediaExt(ext)) continue;

    let st;
    try {
      st = fs.statSync(path.join(dirPath, entry.name));
    } catch {
      continue;
    }
    if (st.size <= 0) continue;

    count += 1;
    const mtime = Math.round(st.mtimeMs) || inferTimestampFromName(entry.name);
    if (mtime > latestMtime) latestMtime = mtime;

    const isVideo = isVideoExt(ext);
    const isGif = ext === '.gif';
    const candidate = {
      name: entry.name,
      mtime,
      url: buildMediaPublicUrl(folderName, entry.name),
      thumbUrl: buildMediaThumbUrl(folderName, entry.name, ext),
      isVideo,
      isGif,
    };

    if (!isVideo && (!bestImage || candidate.mtime > bestImage.mtime)) {
      bestImage = candidate;
    }
    if (!bestAny || candidate.mtime > bestAny.mtime) {
      bestAny = candidate;
    }
  }

  const chosen = bestImage || bestAny;
  const summary = {
    name: folderName,
    count,
    latestMtime,
    cover: chosen
      ? {
          name: chosen.name,
          url: chosen.url,
          thumbUrl: chosen.thumbUrl,
          isVideo: chosen.isVideo,
          isGif: chosen.isGif,
        }
      : null,
  };
  if (folderSummaryCache.size >= MAX_FOLDER_SUMMARY_CACHE) {
    const oldestKey = folderSummaryCache.keys().next().value;
    folderSummaryCache.delete(oldestKey);
  }
  folderSummaryCache.set(dirPath, { dirMtimeMs, folderName, summary });
  return summary;
}

export function listMediaFolders({ scenarioFolder = '' } = {}) {
  ensureUserDirectories();
  let entries;
  try {
    entries = fs.readdirSync(USER_IMAGES_DIR, { withFileTypes: true });
  } catch {
    return [];
  }

  const folders = [];
  const seen = new Set();
  for (const entry of entries) {
    if (!entry.isDirectory() || entry.name.startsWith('.')) continue;
    const dirPath = path.join(USER_IMAGES_DIR, entry.name);
    folders.push(scanFolderSummary(entry.name, dirPath));
    seen.add(entry.name);
  }

  const cleanScenario = sanitizeMediaFolderName(scenarioFolder);
  if (cleanScenario && !seen.has(cleanScenario)) {
    folders.push({
      name: cleanScenario,
      count: 0,
      latestMtime: 0,
      cover: null,
      virtual: true,
    });
  }

  folders.sort((a, b) => {
    if (cleanScenario) {
      if (a.name === cleanScenario) return -1;
      if (b.name === cleanScenario) return 1;
    }
    return a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
  });

  return folders;
}

export async function createMediaFolder(rawName) {
  ensureUserDirectories();
  const { folder, dirPath } = resolveMediaFolderPath(rawName);
  return withFileMutation(dirPath, async () => {
    await fsp.mkdir(dirPath, { recursive: true });
    return scanFolderSummary(folder, dirPath);
  });
}

export function listMediaItems(folderName, { sort = 'dateDesc' } = {}) {
  ensureUserDirectories();
  const { folder, dirPath } = resolveMediaFolderPath(folderName);
  if (!fs.existsSync(dirPath)) {
    return { folder, items: [] };
  }

  let entries;
  try {
    entries = fs.readdirSync(dirPath, { withFileTypes: true });
  } catch {
    return { folder, items: [] };
  }

  const items = [];
  for (const entry of entries) {
    if (!entry.isFile() || entry.name.startsWith('.')) continue;
    const ext = path.extname(entry.name).toLowerCase();
    if (!isAllowedMediaExt(ext)) continue;

    const filePath = path.join(dirPath, entry.name);
    let st;
    try {
      st = fs.statSync(filePath);
    } catch {
      continue;
    }
    if (st.size <= 0) continue;

    const dims = readImageDimensionsCached(filePath, ext, st);
    const mtime = Math.round(st.mtimeMs) || inferTimestampFromName(entry.name);
    items.push({
      name: entry.name,
      folder,
      ext: ext.slice(1),
      url: buildMediaPublicUrl(folder, entry.name),
      thumbUrl: buildMediaThumbUrl(folder, entry.name, ext),
      isVideo: isVideoExt(ext),
      isGif: ext === '.gif',
      width: dims?.width || 0,
      height: dims?.height || 0,
      size: st.size,
      mtime,
    });
  }

  if (sort === 'dateAsc') {
    items.sort((a, b) => a.mtime - b.mtime || a.name.localeCompare(b.name));
  } else if (sort === 'nameAsc') {
    items.sort((a, b) => a.name.localeCompare(b.name, undefined, { numeric: true, sensitivity: 'base' }));
  } else if (sort === 'nameDesc') {
    items.sort((a, b) => b.name.localeCompare(a.name, undefined, { numeric: true, sensitivity: 'base' }));
  } else {
    items.sort((a, b) => b.mtime - a.mtime || a.name.localeCompare(b.name));
  }

  return { folder, items };
}

function resolveUniqueMediaFileName(dirPath, stem, ext) {
  const base = `${stem}${ext}`;
  if (!fs.existsSync(path.join(dirPath, base))) return base;
  const stamp = `${Date.now()}_${crypto.randomBytes(2).toString('hex')}`;
  return `${stem}_${stamp}${ext}`;
}

export async function uploadMediaItems(folderName, rawItems = []) {
  ensureUserDirectories();
  const { folder, dirPath } = resolveMediaFolderPath(folderName);
  const list = Array.isArray(rawItems) ? rawItems : [];
  if (list.length === 0) {
    throw invalidRequest('No media items provided for upload.');
  }

  return withFileMutation(dirPath, async () => {
    await fsp.mkdir(dirPath, { recursive: true });
    const uploaded = [];
    const skipped = [];

    for (const raw of list) {
      if (!raw || !raw.dataUrl) continue;
      const parsed = parseMediaDataUrl(raw.dataUrl);
      if (parsed.buffer.length === 0) {
        skipped.push({ name: raw.name || 'file', reason: 'Empty file' });
        continue;
      }
      if (parsed.buffer.length > MAX_MEDIA_BYTES) {
        skipped.push({ name: raw.name || 'file', reason: 'Exceeds 45 MB limit' });
        continue;
      }

      const safeOrig = sanitizeMediaFileName(raw.name || 'media');
      let ext = path.extname(safeOrig).toLowerCase();
      const mimeType = String(raw.mimeType || parsed.mimeType || '').toLowerCase();
      if (!isAllowedMediaExt(ext)) {
        ext = MIME_TO_EXT[mimeType] || '';
      }
      if (!isAllowedMediaExt(ext)) {
        skipped.push({ name: raw.name || 'file', reason: 'Unsupported media format' });
        continue;
      }

      const stem = (path.extname(safeOrig) ? safeOrig.slice(0, -path.extname(safeOrig).length) : safeOrig) || 'media';
      const finalFileName = resolveUniqueMediaFileName(dirPath, stem, ext);
      const destPath = path.join(dirPath, finalFileName);
      await writeFileAtomic(destPath, parsed.buffer);

      const st = await fsp.stat(destPath);
      const dims = readImageDimensionsFromBuffer(parsed.buffer, ext);
      uploaded.push({
        name: finalFileName,
        folder,
        ext: ext.slice(1),
        url: buildMediaPublicUrl(folder, finalFileName),
        thumbUrl: buildMediaThumbUrl(folder, finalFileName, ext),
        isVideo: isVideoExt(ext),
        isGif: ext === '.gif',
        width: dims?.width || 0,
        height: dims?.height || 0,
        size: st.size,
        mtime: Math.round(st.mtimeMs),
      });
    }

    return { folder, uploaded, skipped };
  });
}

export async function deleteMediaItems(folderName, fileNames = []) {
  ensureUserDirectories();
  const { folder, dirPath } = resolveMediaFolderPath(folderName);
  const files = Array.isArray(fileNames) ? fileNames : [fileNames];
  if (files.length === 0) {
    throw invalidRequest('No media files specified for deletion.');
  }

  return withFileMutation(dirPath, async () => {
    const deleted = [];
    for (const rawFile of files) {
      if (!rawFile) continue;
      const { fileName, filePath } = resolveMediaFilePath(folder, rawFile);
      try {
        await fsp.unlink(filePath);
        deleted.push(fileName);
        await removeGalleryThumbnailFile(folder, fileName);
      } catch (err) {
        if (err?.code !== 'ENOENT') throw err;
      }
    }
    return { folder, deleted, count: deleted.length };
  });
}

export async function moveMediaItems(fromFolderName, toFolderName, fileNames = []) {
  ensureUserDirectories();
  const src = resolveMediaFolderPath(fromFolderName);
  const dst = resolveMediaFolderPath(toFolderName);
  if (src.folder === dst.folder) {
    return { fromFolder: src.folder, toFolder: dst.folder, moved: [], count: 0 };
  }
  const files = Array.isArray(fileNames) ? fileNames : [fileNames];
  if (files.length === 0) {
    throw invalidRequest('No media files specified to move.');
  }

  return withFileMutations([src.dirPath, dst.dirPath], async () => {
    await fsp.mkdir(dst.dirPath, { recursive: true });
    const moved = [];

    for (const rawFile of files) {
      if (!rawFile) continue;
      const { fileName, filePath } = resolveMediaFilePath(src.folder, rawFile);
      if (!fs.existsSync(filePath)) continue;
      const ext = path.extname(fileName);
      const stem = ext ? fileName.slice(0, -ext.length) : fileName;
      const destName = resolveUniqueMediaFileName(dst.dirPath, stem, ext);
      const destPath = path.join(dst.dirPath, destName);
      await fsp.rename(filePath, destPath);
      await removeGalleryThumbnailFile(src.folder, fileName);
      moved.push({ from: fileName, to: destName });
    }

    return {
      fromFolder: src.folder,
      toFolder: dst.folder,
      moved,
      count: moved.length,
    };
  });
}
