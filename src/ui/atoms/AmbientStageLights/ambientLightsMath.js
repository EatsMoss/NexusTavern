/**
 * Pure math & token resolution helpers for the M3 `AmbientStageLights` UI-Kit atom.
 * Keeps coordinate scaling, color parsing, firefly bioluminescence blending, and
 * low-resolution buffer sizing deterministic and unit-testable.
 */

export const AMBIENT_LIGHT_STYLES = ['aura', 'bokeh', 'fireflies', 'psp', 'dust', 'cosmos'];

export const DEFAULT_AMBIENT_FPS = 24;
export const AMBIENT_RESOLUTION_OPTIONS = [
  { value: 'low', label: 'Low' },
  { value: 'medium', label: 'Medium' },
  { value: 'high', label: 'High' },
  { value: 'native', label: 'Native' },
];

export function normalizeAmbientResolution(value) {
  return AMBIENT_RESOLUTION_OPTIONS.some((option) => option.value === value) ? value : 'low';
}

const clamp = (val, min, max) => Math.max(min, Math.min(max, val));

export function normalizeAmbientLightStyle(raw, fallback = 'aura') {
  if (typeof raw !== 'string') return fallback;
  const cleaned = raw.trim().toLowerCase().replace(/^['"]+|['"]+$/g, '');
  if (cleaned === 'candlelight') return 'fireflies';
  if (AMBIENT_LIGHT_STYLES.includes(cleaned)) return cleaned;
  return fallback;
}

export function styleToShaderIndex(style) {
  const norm = normalizeAmbientLightStyle(style);
  if (norm === 'bokeh') return 1.0;
  if (norm === 'fireflies') return 2.0;
  if (norm === 'psp') return 3.0;
  if (norm === 'dust') return 4.0;
  if (norm === 'cosmos') return 5.0;
  return 0.0;
}

export const DUST_MOTE_COUNT = 48;

/** Stable particle traits shared by WebGL and Canvas, without pulsing or random frame changes. */
export function resolveDustMote(index, time, scale = 1) {
  const fract = (value) => value - Math.floor(value);
  const seed = index * 2.399963;
  const depth = fract(index * 0.618034 + 0.23);
  return {
    x: 0.08 + 0.84 * fract(index * 0.754877 + 0.13)
      + 0.045 * Math.sin(time * (0.035 + depth * 0.025) + seed)
      + 0.012 * Math.sin(time * 0.11 + seed * 1.7),
    y: 0.08 + 0.84 * fract(index * 0.569841 + 0.37)
      + 0.055 * Math.cos(time * (0.028 + depth * 0.018) + seed * 1.3),
    radius: (0.0009 + depth * 0.0014) * scale,
    opacity: 0.18 + depth * 0.32,
    tint: fract(index * 0.381966),
  };
}

// Distinct personalities: quiet, broad swell, short ripples, long drifting arc.
export const PSP_WAVE_PROFILES = Object.freeze([
  Object.freeze({ base: 0.12, amplitude: 0.018, frequency: 0.80, speed: 0.055, phase: 0.4, secondaryAmplitude: 0.006, secondaryFrequency: 1.4, secondarySpeed: -0.025 }),
  Object.freeze({ base: 0.17, amplitude: 0.090, frequency: 1.85, speed: -0.13, phase: 2.6, secondaryAmplitude: 0.025, secondaryFrequency: 2.7, secondarySpeed: 0.07 }),
  Object.freeze({ base: 0.80, amplitude: 0.045, frequency: 4.60, speed: 0.19, phase: 4.3, secondaryAmplitude: 0.018, secondaryFrequency: 6.2, secondarySpeed: -0.11 }),
  Object.freeze({ base: 0.86, amplitude: 0.075, frequency: 1.10, speed: -0.075, phase: 1.7, secondaryAmplitude: 0.015, secondaryFrequency: 1.9, secondarySpeed: 0.035 }),
]);

export function resolvePspWaveHeight(x, time, index, scale = 1) {
  const centeredX = x * 3 - 1.5;
  const profile = PSP_WAVE_PROFILES[index];
  const waveScale = Math.max(0.65, Math.min(1.35, scale));
  return profile.base
    + Math.sin(centeredX * profile.frequency + time * profile.speed + profile.phase)
      * profile.amplitude * waveScale
    + Math.sin(centeredX * profile.secondaryFrequency + time * profile.secondarySpeed + profile.phase * 0.73)
      * profile.secondaryAmplitude * waveScale;
}

/** Signed UV distance: lower waves fade upward, upper waves fade downward. */
export function resolvePspWaveRibbonOpacity(offset, index, scale = 1) {
  const distance = offset * (index < 2 ? 1 : -1);
  const width = (0.09 + index * 0.004) * Math.max(0.65, Math.min(1.1, scale));
  if (distance < 0 || distance >= width) return 0;
  const fraction = distance / width;
  return 1 - fraction * fraction * (3 - 2 * fraction);
}

/**
 * Parses `#RGB`, `#RRGGBB`, or `rgb(...)` / `rgba(...)` strings into normalized `[0..1]` RGB.
 */
export function parseCssColorToUnitRgb(input, fallback = [0.396, 0.459, 0.702]) {
  if (typeof input !== 'string') return fallback;
  const str = input.trim();
  if (!str) return fallback;

  const hexClean = str.replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(hexClean)) {
    const r = parseInt(hexClean[0] + hexClean[0], 16) / 255;
    const g = parseInt(hexClean[1] + hexClean[1], 16) / 255;
    const b = parseInt(hexClean[2] + hexClean[2], 16) / 255;
    return [r, g, b];
  }
  if (/^[0-9a-fA-F]{6}([0-9a-fA-F]{2})?$/.test(hexClean)) {
    const r = parseInt(hexClean.slice(0, 2), 16) / 255;
    const g = parseInt(hexClean.slice(2, 4), 16) / 255;
    const b = parseInt(hexClean.slice(4, 6), 16) / 255;
    return [r, g, b];
  }

  const rgbMatch = /^rgba?\(\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)\s*[,\s]\s*([0-9.]+)/i.exec(str);
  if (rgbMatch) {
    return [
      clamp(Number(rgbMatch[1]) / 255, 0, 1),
      clamp(Number(rgbMatch[2]) / 255, 0, 1),
      clamp(Number(rgbMatch[3]) / 255, 0, 1),
    ];
  }

  return fallback;
}

export function mixUnitRgb(rgbA, rgbB, t) {
  const k = clamp(Number(t) || 0, 0, 1);
  return [
    rgbA[0] + (rgbB[0] - rgbA[0]) * k,
    rgbA[1] + (rgbB[1] - rgbA[1]) * k,
    rgbA[2] + (rgbB[2] - rgbA[2]) * k,
  ];
}

/**
 * Derives an intimate third harmonic accent (`colorC`) and infuses a gentle
 * warm-golden bioluminescent companion glow when `fireflies` is active.
 */
export function resolveEffectiveLightPalette({
  style = 'aura',
  isLightTheme = false,
  baseRgb = [0.067, 0.067, 0.082],
  colorARgb = [0.396, 0.459, 0.702],
  colorBRgb = [0.427, 0.427, 0.514],
  colorCRgb = null,
} = {}) {
  const normStyle = normalizeAmbientLightStyle(style);
  const warmFireflyGold = isLightTheme ? [0.84, 0.66, 0.34] : [0.92, 0.76, 0.44];

  if (normStyle === 'fireflies') {
    const effA = mixUnitRgb(colorARgb, warmFireflyGold, 0.24);
    const effB = colorBRgb;
    const effC = colorCRgb
      ? mixUnitRgb(colorCRgb, warmFireflyGold, 0.52)
      : mixUnitRgb(mixUnitRgb(colorARgb, colorBRgb, 0.4), warmFireflyGold, 0.58);
    return { baseRgb, colorARgb: effA, colorBRgb: effB, colorCRgb: effC };
  }

  const derivedC = colorCRgb || mixUnitRgb(mixUnitRgb(colorARgb, colorBRgb, 0.5), warmFireflyGold, 0.14);
  return {
    baseRgb,
    colorARgb,
    colorBRgb,
    colorCRgb: derivedC,
  };
}

/**
 * Low preserves the original buffer; higher tiers trade more pixels for sharper detail.
 * Native respects display density, capped at 4096px for bounded canvas allocation.
 */
export function computeAmbientBufferSize(cssWidth, cssHeight, dpr = 1, resolution = 'low') {
  const safeW = Math.max(1, Number(cssWidth) || 1);
  const safeH = Math.max(1, Number(cssHeight) || 1);
  const quality = normalizeAmbientResolution(resolution);
  const safeDpr = clamp(Number(dpr) || 1, 1, quality === 'low' ? 1.5 : 3);
  const scaleFactor = ({ low: 0.24, medium: 0.5, high: 0.75, native: 1 })[quality] * safeDpr;

  const rawW = Math.round(safeW * scaleFactor);
  const rawH = Math.round(safeH * scaleFactor);
  const maxDim = ({ low: 560, medium: 1280, high: 2560, native: 4096 })[quality];
  const minDim = 64;

  if (rawW <= maxDim && rawH <= maxDim) {
    return {
      width: Math.max(minDim, rawW),
      height: Math.max(minDim, rawH),
    };
  }

  const downRatio = maxDim / Math.max(rawW, rawH);
  return {
    width: Math.max(minDim, Math.round(rawW * downRatio)),
    height: Math.max(minDim, Math.round(rawH * downRatio)),
  };
}

/**
 * Normalizes runtime parameters from explicit props or `:root` CSS custom properties.
 */
export function resolveAmbientRuntimeParams({
  propEnabled,
  propStyle,
  propIntensity,
  propSpeed,
  propScale,
  propTransparentBg,
  propResolution,
  cssEnabled = '1',
  cssStyle = 'aura',
  cssIntensity = '0.34',
  cssSpeed = '0.45',
  cssScale = '1',
  cssResolution = 'low',
  domHasBackdropImage = false,
  domHasBackdropPattern = false,
} = {}) {
  const enabled =
    typeof propEnabled === 'boolean'
      ? propEnabled
      : !['0', 'false', 'off', 'none'].includes(String(cssEnabled).trim().toLowerCase());

  const style = normalizeAmbientLightStyle(propStyle ?? cssStyle, 'aura');

  const rawIntensity = propIntensity !== undefined ? Number(propIntensity) : Number(cssIntensity);
  const intensity = clamp(Number.isFinite(rawIntensity) ? rawIntensity : 0.34, 0, 1);

  const rawSpeed = propSpeed !== undefined ? Number(propSpeed) : Number(cssSpeed);
  const speed = clamp(Number.isFinite(rawSpeed) ? rawSpeed : 0.45, 0, 2);

  const rawScale = propScale !== undefined ? Number(propScale) : Number(cssScale);
  const scale = clamp(Number.isFinite(rawScale) ? rawScale : 1, 0.45, 2.2);

  const transparentBg =
    typeof propTransparentBg === 'boolean'
      ? propTransparentBg
      : Boolean(domHasBackdropImage || domHasBackdropPattern);

  return {
    enabled,
    style,
    intensity,
    speed,
    scale,
    transparentBg,
    resolution: normalizeAmbientResolution(propResolution ?? cssResolution),
  };
}
