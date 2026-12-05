/**
 * Pure math & token resolution helpers for the M3 `AmbientStageLights` UI-Kit atom.
 * Keeps coordinate scaling, color parsing, firefly bioluminescence blending, and
 * low-resolution buffer sizing deterministic and unit-testable.
 */

export const AMBIENT_LIGHT_STYLES = ['aura', 'bokeh', 'fireflies'];

export const DEFAULT_AMBIENT_FPS = 24;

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
  return 0.0;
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
 * Computes a compact internal render resolution (~0.24x CSS size, capped at 560px)
 * so hardware bilinear upscaling produces ultra-soft velvet diffusion with ~0% iGPU load.
 */
export function computeAmbientBufferSize(cssWidth, cssHeight, dpr = 1) {
  const safeW = Math.max(1, Number(cssWidth) || 1);
  const safeH = Math.max(1, Number(cssHeight) || 1);
  const safeDpr = clamp(Number(dpr) || 1, 1, 1.5);
  const scaleFactor = 0.24 * safeDpr;

  const rawW = Math.round(safeW * scaleFactor);
  const rawH = Math.round(safeH * scaleFactor);
  const maxDim = 560;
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
  cssEnabled = '1',
  cssStyle = 'aura',
  cssIntensity = '0.34',
  cssSpeed = '0.45',
  cssScale = '1',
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
  };
}
