export const VIDEO_EXT_RE = /\.(mp4|webm|ogg|mov|mkv|avi)$/i;
export const GIF_EXT_RE = /\.gif$/i;
export const IMAGE_EXT_RE = /\.(png|jpe?g|webp|gif|avif|bmp|svg)$/i;

export function isVideoFile(nameOrUrl) {
  return VIDEO_EXT_RE.test(String(nameOrUrl || ''));
}

export function isGifFile(nameOrUrl) {
  return GIF_EXT_RE.test(String(nameOrUrl || ''));
}

export function isImageFile(nameOrUrl) {
  return IMAGE_EXT_RE.test(String(nameOrUrl || ''));
}

export function inferTimestampFromFilename(name) {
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

export function getDateGroupMeta(mtimeMs, nowDate = new Date()) {
  if (!mtimeMs || !Number.isFinite(mtimeMs) || mtimeMs <= 0) {
    return { key: 'unknown', label: 'Undated Media' };
  }
  const d = new Date(mtimeMs);
  if (Number.isNaN(d.getTime())) {
    return { key: 'unknown', label: 'Undated Media' };
  }
  const y = d.getFullYear();
  const m = String(d.getMonth() + 1).padStart(2, '0');
  const day = String(d.getDate()).padStart(2, '0');
  const key = `${y}-${m}-${day}`;

  const todayKey = `${nowDate.getFullYear()}-${String(nowDate.getMonth() + 1).padStart(2, '0')}-${String(nowDate.getDate()).padStart(2, '0')}`;
  const yest = new Date(nowDate.getFullYear(), nowDate.getMonth(), nowDate.getDate() - 1);
  const yestKey = `${yest.getFullYear()}-${String(yest.getMonth() + 1).padStart(2, '0')}-${String(yest.getDate()).padStart(2, '0')}`;

  const formatted = d.toLocaleDateString('en-US', {
    month: 'short',
    day: 'numeric',
    year: 'numeric',
  });

  if (key === todayKey) return { key, label: `Today — ${formatted}` };
  if (key === yestKey) return { key, label: `Yesterday — ${formatted}` };
  return { key, label: formatted };
}

export function enrichMediaItem(raw, nowDate = new Date()) {
  const name = String(raw?.name || '');
  const mtime = Number(raw?.mtime) || inferTimestampFromFilename(name);
  const dateMeta = getDateGroupMeta(mtime, nowDate);
  const url = String(raw?.url || '');
  const isVideo = typeof raw?.isVideo === 'boolean' ? raw.isVideo : isVideoFile(name || url);
  const isGif = typeof raw?.isGif === 'boolean' ? raw.isGif : isGifFile(name || url);
  return {
    name,
    folder: String(raw?.folder || ''),
    ext: String(raw?.ext || ''),
    url,
    thumbUrl: String(raw?.thumbUrl || url),
    isVideo,
    isGif,
    width: Number(raw?.width) || 0,
    height: Number(raw?.height) || 0,
    size: Number(raw?.size) || 0,
    mtime,
    dateKey: dateMeta.key,
    dateLabel: dateMeta.label,
  };
}

export function filterMediaItems(items = [], { searchQuery = '', mediaFilter = 'all' } = {}) {
  const q = String(searchQuery || '').trim().toLowerCase();
  return items.filter((item) => {
    if (!item) return false;
    if (mediaFilter === 'image' && item.isVideo) return false;
    if (mediaFilter === 'video' && !item.isVideo) return false;
    if (q && !String(item.name || '').toLowerCase().includes(q)) return false;
    return true;
  });
}

export function computeMediaPagination(total, page = 1, pageSize = 48) {
  const safeTotal = Math.max(0, Number(total) || 0);
  const normalizedSize = Number(pageSize) > 0 ? Number(pageSize) : safeTotal || 1;
  const totalPages = Math.max(1, Math.ceil(safeTotal / normalizedSize));
  const clampedPage = Math.max(1, Math.min(totalPages, Number(page) || 1));
  const startIdx = safeTotal === 0 ? 0 : (clampedPage - 1) * normalizedSize;
  const endIdx = Math.min(safeTotal, startIdx + normalizedSize);
  return {
    total: safeTotal,
    size: normalizedSize,
    totalPages,
    page: clampedPage,
    startIdx,
    endIdx,
  };
}

export function buildDateSectionsForPage(filteredItems = [], startIdx = 0, endIdx = 0) {
  const dateTotals = new Map();
  for (const item of filteredItems) {
    const dk = item.dateKey || 'unknown';
    dateTotals.set(dk, (dateTotals.get(dk) || 0) + 1);
  }

  const sections = [];
  let current = null;

  for (let idx = startIdx; idx < endIdx; idx += 1) {
    const item = filteredItems[idx];
    if (!item) continue;
    const dk = item.dateKey || 'unknown';
    if (!current || current.dateKey !== dk) {
      current = {
        dateKey: dk,
        dateLabel: item.dateLabel || 'Undated Media',
        totalInDate: dateTotals.get(dk) || 1,
        entries: [],
      };
      sections.push(current);
    }
    current.entries.push({ item, index: idx });
  }

  return sections;
}

export function resolveScenarioFolderName(activeCharacter, activeCardFull) {
  const candidate =
    activeCardFull?.name ||
    activeCharacter?.name ||
    (activeCharacter?.avatar
      ? String(activeCharacter.avatar).replace(/\.(png|json|webp)$/i, '')
      : '');
  const clean = String(candidate || '')
    .replace(/[<>:"/\\|?*\x00-\x1F]+/g, '_')
    .replace(/^\.+|\.+$/g, '')
    .trim();
  return clean;
}

export function formatMediaBytes(bytes) {
  const n = Number(bytes) || 0;
  if (n <= 0) return '';
  if (n < 1024) return `${n} B`;
  if (n < 1024 * 1024) return `${(n / 1024).toFixed(1)} KB`;
  return `${(n / (1024 * 1024)).toFixed(2)} MB`;
}
