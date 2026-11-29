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
  { activeScenarioAvatar = '', availableFileSet = null } = {},
) {
  const safeScenario = sanitizeBackgroundFileName(activeScenarioAvatar);
  const bindings =
    config.bgCharacterBindings && typeof config.bgCharacterBindings === 'object'
      ? config.bgCharacterBindings
      : {};

  const candidateBoundFile = safeScenario ? sanitizeBackgroundFileName(bindings[safeScenario]) : '';
  const boundExists =
    Boolean(candidateBoundFile) &&
    (!availableFileSet || availableFileSet.size === 0 || availableFileSet.has(candidateBoundFile));

  if (boundExists) {
    const framing = getBackdropFramingForFile(config.bgFramingMap, candidateBoundFile);
    return {
      mode: 'image',
      configuredMode: BACKDROP_MODES.includes(config.backdropMode) ? config.backdropMode : 'solid',
      imageFile: candidateBoundFile,
      imageUrl: buildBackgroundPublicUrl(candidateBoundFile),
      isGif: isGifFileName(candidateBoundFile),
      isScenarioBound: true,
      boundScenarioAvatar: safeScenario,
      framing,
    };
  }

  const configuredMode = BACKDROP_MODES.includes(config.backdropMode)
    ? config.backdropMode
    : 'solid';
  const rawGlobalFile = sanitizeBackgroundFileName(config.bgImageFile);
  const globalExists =
    Boolean(rawGlobalFile) &&
    (!availableFileSet || availableFileSet.size === 0 || availableFileSet.has(rawGlobalFile));
  const activeFile = configuredMode === 'image' && globalExists ? rawGlobalFile : '';
  const framing = getBackdropFramingForFile(config.bgFramingMap, activeFile);

  return {
    mode: configuredMode,
    configuredMode,
    imageFile: activeFile,
    imageUrl: activeFile ? buildBackgroundPublicUrl(activeFile) : '',
    isGif: isGifFileName(activeFile),
    isScenarioBound: false,
    boundScenarioAvatar: '',
    framing,
  };
}

