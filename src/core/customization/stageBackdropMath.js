/**
 * Isomorphic math, normalization, and resolution helpers for Stage Backgrounds:
 * - 3 stage backdrop modes (`solid` | `jrpg-pattern` | `image`)
 * - Per-image non-destructive framing (`fit`, `zoom`, `posX`, `posY`)
 * - Character-to-background bindings (`{ [characterAvatar]: backgroundFileName }`)
 */

export const BACKDROP_MODES = Object.freeze(['solid', 'jrpg-pattern', 'image']);

export const BACKDROP_FIT_MODES = Object.freeze(['cover']);

export const BACKDROP_BLEND_MODES = Object.freeze([
  'normal',
  'multiply',
  'overlay',
  'soft-light',
  'hard-light',
  'screen',
  'color',
  'luminosity',
]);

export const BACKDROP_BLEND_MODE_OPTIONS = Object.freeze([
  { value: 'normal', label: 'Normal' },
  { value: 'multiply', label: 'Multiply' },
  { value: 'soft-light', label: 'Soft Light' },
  { value: 'overlay', label: 'Overlay' },
  { value: 'hard-light', label: 'Hard Light' },
  { value: 'screen', label: 'Screen' },
  { value: 'color', label: 'Color Tint' },
  { value: 'luminosity', label: 'Luminosity' },
]);

export const BACKDROP_GRADIENT_SHAPES = Object.freeze(['linear', 'radial']);

export const DEFAULT_BACKDROP_GRADIENT_STOPS = Object.freeze([
  Object.freeze({ id: 'stop-mx1wpem7-2', color: '#171313', opacity: 100, position: 39 }),
  Object.freeze({ id: 'stop-mx1wh7b5-2', color: '#1A1A1F', opacity: 50, position: 60.8 }),
  Object.freeze({ id: 'stop-1', color: '#1A1A1F', opacity: 100, position: 77.3 }),
]);

export const DEFAULT_BACKDROP_GRADIENT = Object.freeze({
  enabled: true,
  shape: 'linear',
  angle: 180,
  spread: -25,
  opacity: 100,
  blendMode: 'normal',
  stops: DEFAULT_BACKDROP_GRADIENT_STOPS,
});

export const DEFAULT_BACKDROP_FRAMING = Object.freeze({
  fit: 'cover',
  zoom: 1,
  posX: 50,
  posY: 50,
});

function clampNumber(val, min, max, fallback) {
  const num = Number(val);
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, num));
}

function cleanGradientHex(input, fallback = '#111115') {
  if (typeof input !== 'string') return fallback;
  const trimmed = input.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(trimmed)) {
    return `#${trimmed
      .split('')
      .map((c) => c + c)
      .join('')
      .toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(trimmed)) {
    return `#${trimmed.toUpperCase()}`;
  }
  return fallback;
}

function hexToRgbChannels(hex) {
  const clean = cleanGradientHex(hex, '#111115').slice(1);
  const num = parseInt(clean, 16);
  return {
    r: (num >> 16) & 255,
    g: (num >> 8) & 255,
    b: num & 255,
  };
}

function mixHexColors(hexA, hexB, t = 0.5) {
  const a = hexToRgbChannels(hexA);
  const b = hexToRgbChannels(hexB);
  const ratio = clampNumber(t, 0, 1, 0.5);
  const toHex = (v) =>
    Math.round(v)
      .toString(16)
      .padStart(2, '0')
      .toUpperCase();
  return `#${toHex(a.r + (b.r - a.r) * ratio)}${toHex(a.g + (b.g - a.g) * ratio)}${toHex(
    a.b + (b.b - a.b) * ratio,
  )}`;
}

export function normalizeBackdropGradientStop(rawStop, index = 0, fallbackColor = '#111115') {
  const src = rawStop && typeof rawStop === 'object' ? rawStop : {};
  const id =
    typeof src.id === 'string' && src.id.trim()
      ? src.id.trim().slice(0, 40)
      : `stop-${index}`;
  const defaultPos = index === 0 ? 0 : 100;
  return {
    id,
    color: cleanGradientHex(src.color, fallbackColor),
    opacity: Math.round(clampNumber(src.opacity, 0, 100, index === 0 ? 0 : 90)),
    position: Number(clampNumber(src.position, 0, 100, defaultPos).toFixed(1)),
  };
}

export function normalizeBackdropGradient(rawGradient) {
  const src = rawGradient && typeof rawGradient === 'object' ? rawGradient : {};
  const def = DEFAULT_BACKDROP_GRADIENT;
  const enabled = typeof src.enabled === 'boolean' ? src.enabled : def.enabled;
  const shape = BACKDROP_GRADIENT_SHAPES.includes(src.shape) ? src.shape : def.shape;
  const angle = Math.round(clampNumber(src.angle, 0, 360, def.angle));
  const spread = Math.round(clampNumber(src.spread, -50, 50, def.spread));
  const opacity = Math.round(clampNumber(src.opacity, 0, 100, def.opacity));
  const blendMode = BACKDROP_BLEND_MODES.includes(src.blendMode) ? src.blendMode : def.blendMode;

  const rawStops = Array.isArray(src.stops) ? src.stops.slice(0, 6) : [];
  let stops;
  if (rawStops.length >= 2) {
    const usedIds = new Set();
    stops = rawStops.map((st, idx) => {
      const norm = normalizeBackdropGradientStop(st, idx, '#111115');
      let uniqueId = norm.id;
      if (usedIds.has(uniqueId)) {
        uniqueId = `stop-${idx}-${Math.random().toString(36).slice(2, 6)}`;
      }
      usedIds.add(uniqueId);
      return { ...norm, id: uniqueId };
    });
  } else {
    stops = def.stops.map((st) => ({ ...st }));
  }

  return {
    enabled,
    shape,
    angle,
    spread,
    opacity,
    blendMode,
    stops,
  };
}

export function sanitizeBackgroundFileName(raw) {
  if (typeof raw !== 'string') return '';
  const trimmed = raw.trim();
  if (!trimmed || trimmed === '.' || trimmed === '..') return '';
  if (trimmed.includes('/') || trimmed.includes('\\') || trimmed.includes('\0')) return '';
  return trimmed.slice(0, 220);
}

export function isGifFileName(fileName = '') {
  return /\.gif$/i.test(String(fileName || '').trim());
}

export function buildBackgroundPublicUrl(fileName) {
  const safe = sanitizeBackgroundFileName(fileName);
  if (!safe) return '';
  return `/user-data/backgrounds/${encodeURIComponent(safe)}`;
}

export function normalizeBackdropFraming(raw) {
  if (!raw || typeof raw !== 'object') {
    return { ...DEFAULT_BACKDROP_FRAMING };
  }
  const fit = BACKDROP_FIT_MODES.includes(raw.fit) ? raw.fit : DEFAULT_BACKDROP_FRAMING.fit;
  const zoom = Number(clampNumber(raw.zoom, 1, 4, DEFAULT_BACKDROP_FRAMING.zoom).toFixed(2));
  const posX = Number(clampNumber(raw.posX, 0, 100, DEFAULT_BACKDROP_FRAMING.posX).toFixed(1));
  const posY = Number(clampNumber(raw.posY, 0, 100, DEFAULT_BACKDROP_FRAMING.posY).toFixed(1));
  return { fit, zoom, posX, posY };
}

export function isDefaultBackdropFraming(framing) {
  if (!framing || typeof framing !== 'object') return true;
  const norm = normalizeBackdropFraming(framing);
  return (
    norm.fit === 'cover' &&
    Math.abs(norm.zoom - 1) < 0.005 &&
    Math.abs(norm.posX - 50) < 0.05 &&
    Math.abs(norm.posY - 50) < 0.05
  );
}

export function normalizeBackdropFramingMap(rawMap) {
  if (!rawMap || typeof rawMap !== 'object' || Array.isArray(rawMap)) return {};
  const out = {};
  let count = 0;
  for (const [rawKey, rawVal] of Object.entries(rawMap)) {
    if (count >= 1000) break;
    const safeKey = sanitizeBackgroundFileName(rawKey);
    if (!safeKey || !rawVal || typeof rawVal !== 'object') continue;
    const framing = normalizeBackdropFraming(rawVal);
    if (!isDefaultBackdropFraming(framing)) {
      out[safeKey] = framing;
      count += 1;
    }
  }
  return out;
}

export function getBackdropFramingForFile(framingMap, fileName) {
  const safe = sanitizeBackgroundFileName(fileName);
  if (!safe || !framingMap || typeof framingMap !== 'object') {
    return { ...DEFAULT_BACKDROP_FRAMING };
  }
  return normalizeBackdropFraming(framingMap[safe]);
}

export function normalizeCharacterBackgroundBindings(rawBindings) {
  if (!rawBindings || typeof rawBindings !== 'object' || Array.isArray(rawBindings)) return {};
  const out = {};
  let count = 0;
  for (const [rawAvatar, rawBg] of Object.entries(rawBindings)) {
    if (count >= 2500) break;
    const safeAvatar = sanitizeBackgroundFileName(rawAvatar);
    const safeBg = sanitizeBackgroundFileName(rawBg);
    if (!safeAvatar || !safeBg) continue;
    out[safeAvatar] = safeBg;
    count += 1;
  }
  return out;
}

export function listBoundCharactersForBackground(bindingsMap, backgroundFileName) {
  const safeBg = sanitizeBackgroundFileName(backgroundFileName);
  if (!safeBg || !bindingsMap || typeof bindingsMap !== 'object') return [];
  const out = [];
  for (const [avatar, targetBg] of Object.entries(bindingsMap)) {
    if (targetBg === safeBg) out.push(avatar);
  }
  return out;
}

export function resolveEffectiveBackdropState(
  config = {},
  { activeCharacterAvatar = '', availableFileSet = null } = {},
) {
  const configuredMode = BACKDROP_MODES.includes(config.backdropMode)
    ? config.backdropMode
    : 'solid';

  if (configuredMode !== 'image') {
    return {
      mode: configuredMode,
      configuredMode,
      imageFile: '',
      imageUrl: '',
      isGif: false,
      isCharacterBound: false,
      boundCharacterAvatar: '',
      framing: { ...DEFAULT_BACKDROP_FRAMING },
    };
  }

  const safeCharacter = sanitizeBackgroundFileName(activeCharacterAvatar);
  const bindings =
    config.bgCharacterBindings && typeof config.bgCharacterBindings === 'object'
      ? config.bgCharacterBindings
      : {};

  const candidateBoundFile = safeCharacter ? sanitizeBackgroundFileName(bindings[safeCharacter]) : '';
  const boundExists =
    Boolean(candidateBoundFile) &&
    (!availableFileSet || availableFileSet.size === 0 || availableFileSet.has(candidateBoundFile));

  if (boundExists) {
    const framing = getBackdropFramingForFile(config.bgFramingMap, candidateBoundFile);
    return {
      mode: 'image',
      configuredMode,
      imageFile: candidateBoundFile,
      imageUrl: buildBackgroundPublicUrl(candidateBoundFile),
      isGif: isGifFileName(candidateBoundFile),
      isCharacterBound: true,
      boundCharacterAvatar: safeCharacter,
      framing,
    };
  }

  const rawGlobalFile = sanitizeBackgroundFileName(config.bgImageFile);
  const globalExists =
    Boolean(rawGlobalFile) &&
    (!availableFileSet || availableFileSet.size === 0 || availableFileSet.has(rawGlobalFile));
  const activeFile = globalExists ? rawGlobalFile : '';
  const framing = getBackdropFramingForFile(config.bgFramingMap, activeFile);

  return {
    mode: 'image',
    configuredMode,
    imageFile: activeFile,
    imageUrl: activeFile ? buildBackgroundPublicUrl(activeFile) : '',
    isGif: isGifFileName(activeFile),
    isCharacterBound: false,
    boundCharacterAvatar: '',
    framing,
  };
}

export function resizeBackdropGradientStops(
  currentStops = [],
  targetCount = 2,
  fallbackColor = '#111115',
) {
  const clampedCount = Math.round(clampNumber(targetCount, 2, 6, 2));
  const base = normalizeBackdropGradient({ stops: currentStops }).stops;
  if (base.length === clampedCount) return base;

  const sorted = [...base].sort((a, b) => a.position - b.position);
  if (clampedCount < sorted.length) {
    if (clampedCount === 2) {
      return [
        { ...sorted[0], position: sorted[0].position },
        { ...sorted[sorted.length - 1], position: sorted[sorted.length - 1].position },
      ];
    }
    const next = [];
    for (let i = 0; i < clampedCount; i += 1) {
      const srcIdx = Math.round((i / (clampedCount - 1)) * (sorted.length - 1));
      next.push({ ...sorted[srcIdx] });
    }
    return normalizeBackdropGradient({ stops: next }).stops;
  }

  const next = sorted.map((s) => ({ ...s }));
  while (next.length < clampedCount) {
    next.sort((a, b) => a.position - b.position);
    let largestGapIdx = 0;
    let largestGap = -1;
    for (let i = 0; i < next.length - 1; i += 1) {
      const gap = next[i + 1].position - next[i].position;
      if (gap > largestGap) {
        largestGap = gap;
        largestGapIdx = i;
      }
    }
    const left = next[largestGapIdx];
    const right = next[largestGapIdx + 1] || left;
    const midPos =
      largestGap > 1
        ? Number(((left.position + right.position) * 0.5).toFixed(1))
        : Number(clampNumber(left.position + 15, 0, 100, 50).toFixed(1));
    const midColor = mixHexColors(left.color || fallbackColor, right.color || fallbackColor, 0.5);
    const midOpacity = Math.round((left.opacity + right.opacity) * 0.5);
    next.splice(largestGapIdx + 1, 0, {
      id: `stop-${Date.now().toString(36)}-${next.length}`,
      color: midColor,
      opacity: midOpacity,
      position: midPos,
    });
  }

  return normalizeBackdropGradient({ stops: next }).stops;
}

export function distributeBackdropGradientStops(currentStops = []) {
  const base = normalizeBackdropGradient({ stops: currentStops }).stops;
  const sorted = [...base].sort((a, b) => a.position - b.position);
  const denom = Math.max(1, sorted.length - 1);
  return sorted.map((stop, idx) => ({
    ...stop,
    position: Number(((idx / denom) * 100).toFixed(1)),
  }));
}

export function reverseBackdropGradientStops(currentStops = []) {
  const base = normalizeBackdropGradient({ stops: currentStops }).stops;
  const sorted = [...base].sort((a, b) => a.position - b.position);
  return sorted
    .map((stop) => ({
      ...stop,
      position: Number((100 - stop.position).toFixed(1)),
    }))
    .sort((a, b) => a.position - b.position);
}

export function applyGradientSpreadToPosition(position, spread = 0) {
  const pos = clampNumber(position, 0, 100, 50);
  const safeSpread = clampNumber(spread, -50, 50, 0);
  if (Math.abs(safeSpread) < 0.01) return Number(pos.toFixed(1));
  const factor = Math.pow(2, -safeSpread / 50);
  return Number((50 + (pos - 50) * factor).toFixed(1));
}

function formatGradientStopListCss(stops = [], spread = 0) {
  const sorted = [...stops].sort((a, b) => a.position - b.position);
  return sorted
    .map((st) => {
      const { r, g, b } = hexToRgbChannels(st.color);
      const alpha = Number((clampNumber(st.opacity, 0, 100, 100) / 100).toFixed(3));
      const effectivePos = applyGradientSpreadToPosition(st.position, spread);
      return `rgba(${r}, ${g}, ${b}, ${alpha}) ${effectivePos}%`;
    })
    .join(', ');
}

export function buildBackdropGradientCss(rawGradient) {
  const grad = normalizeBackdropGradient(rawGradient);
  const stopList = formatGradientStopListCss(grad.stops, grad.spread);
  if (grad.shape === 'radial') {
    return `radial-gradient(ellipse at 50% 50%, ${stopList})`;
  }
  return `linear-gradient(${grad.angle}deg, ${stopList})`;
}

export function buildLinearPreviewGradientCss(stops = [], spread = 0) {
  const norm = normalizeBackdropGradient({ stops, spread });
  const stopList = formatGradientStopListCss(norm.stops, norm.spread);
  return `linear-gradient(90deg, ${stopList})`;
}

