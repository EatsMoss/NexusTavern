/**
 * NexusTavern Automatic Palette Engine.
 *
 * Preserves the exact default NexusTavern `Indigo Slate` M3 token hierarchy while
 * supporting BookboundUI's Monochrome / Two-Color automatic harmonic derivation,
 * smart Dark <-> Light contrast adaptation, 7-slot manual overrides, and automatic
 * 8-slot RP chat typography derivation (`chatTextPalette`).
 */

const clamp = (v, min, max) => Math.max(min, Math.min(max, v));

export function normalizeHexColor(input, fallback = '#6575B3') {
  if (typeof input !== 'string') return fallback;
  const clean = input.trim().replace(/^#/, '');
  if (/^[0-9a-fA-F]{3}$/.test(clean)) {
    return `#${clean
      .split('')
      .map((c) => c + c)
      .join('')
      .toUpperCase()}`;
  }
  if (/^[0-9a-fA-F]{6}$/.test(clean)) {
    return `#${clean.toUpperCase()}`;
  }
  return fallback;
}

export function hexToRgb(hex) {
  const clean = normalizeHexColor(hex, '#6575B3').slice(1);
  const num = parseInt(clean, 16);
  return { r: (num >> 16) & 255, g: (num >> 8) & 255, b: num & 255 };
}

export function hexToRgba(hex, alpha = 1) {
  const { r, g, b } = hexToRgb(hex);
  return `rgba(${r}, ${g}, ${b}, ${Number(clamp(Number(alpha), 0, 1).toFixed(3))})`;
}

export function rgbToHsl({ r, g, b }) {
  const rn = r / 255;
  const gn = g / 255;
  const bn = b / 255;
  const max = Math.max(rn, gn, bn);
  const min = Math.min(rn, gn, bn);
  let h = 0;
  let s = 0;
  const l = (max + min) / 2;

  if (max !== min) {
    const d = max - min;
    s = l > 0.5 ? d / (2 - max - min) : d / (max + min);
    switch (max) {
      case rn:
        h = (gn - bn) / d + (gn < bn ? 6 : 0);
        break;
      case gn:
        h = (bn - rn) / d + 2;
        break;
      default:
        h = (rn - gn) / d + 4;
        break;
    }
    h /= 6;
  }

  return { h: Math.round(h * 360), s: Math.round(s * 100), l: Math.round(l * 100) };
}

export function hslToHex(h, s, l) {
  const hn = ((h % 360) + 360) % 360;
  const sn = clamp(s, 0, 100) / 100;
  const ln = clamp(l, 0, 100) / 100;
  const c = (1 - Math.abs(2 * ln - 1)) * sn;
  const x = c * (1 - Math.abs(((hn / 60) % 2) - 1));
  const m = ln - c / 2;
  let r = 0;
  let g = 0;
  let b = 0;

  if (hn < 60) { r = c; g = x; }
  else if (hn < 120) { r = x; g = c; }
  else if (hn < 180) { g = c; b = x; }
  else if (hn < 240) { g = x; b = c; }
  else if (hn < 300) { r = x; b = c; }
  else { r = c; b = x; }

  const toHex = (v) => Math.round((v + m) * 255).toString(16).padStart(2, '0');
  return `#${toHex(r)}${toHex(g)}${toHex(b)}`.toUpperCase();
}

export function hslToRgba(h, s, l, a = 1) {
  return hexToRgba(hslToHex(h, s, l), a);
}

/** Derives an opaque frame 20% darker than the darkest workspace window fill. */
export function resolveWorkspaceFrameColor(derivedPalette) {
  const sideRgb = hexToRgb(derivedPalette.slots.bgDeepHex);
  const centerColor = derivedPalette.vars['--md-sys-color-surface-container-low'];
  const centerHex = normalizeHexColor(centerColor, '');
  const centerChannels = /^rgba?\(\s*(\d+),\s*(\d+),\s*(\d+)/.exec(centerColor);
  const centerRgb = centerHex
    ? hexToRgb(centerHex)
    : centerChannels
      ? { r: Number(centerChannels[1]), g: Number(centerChannels[2]), b: Number(centerChannels[3]) }
      : sideRgb;
  const luminance = ({ r, g, b }) => {
    const linear = (channel) => {
      const value = channel / 255;
      return value <= 0.04045 ? value / 12.92 : ((value + 0.055) / 1.055) ** 2.4;
    };
    return 0.2126 * linear(r) + 0.7152 * linear(g) + 0.0722 * linear(b);
  };
  const darkest = luminance(sideRgb) <= luminance(centerRgb) ? sideRgb : centerRgb;
  const toHex = (channel) => Math.round(channel * 0.8).toString(16).padStart(2, '0');
  return `#${toHex(darkest.r)}${toHex(darkest.g)}${toHex(darkest.b)}`.toUpperCase();
}

export function buildDerivedTavernPalette({
  themeMode = 'dark',
  colorScheme = 'two-color',
  primaryColor = '#6D6D83',
  accentColor = '#6575B3',
  paletteOverrides = null,
} = {}) {
  const isLight = themeMode === 'light';
  const isTwoColor = colorScheme === 'two-color';
  const seedHex = normalizeHexColor(primaryColor, '#6D6D83');
  const secondaryHex = normalizeHexColor(accentColor, '#6575B3');

  const rawPHsl = rgbToHsl(hexToRgb(seedHex));
  const rawAHsl = rgbToHsl(hexToRgb(secondaryHex));

  let effectivePrimaryHex = seedHex;
  let effectiveAccentHex;

  if (isLight) {
    if (rawPHsl.l < 78) {
      const lightS = rawPHsl.s < 2 ? 0 : clamp(rawPHsl.s * 0.72 + 4, 4, 42);
      const lightL = clamp(92 + (rawPHsl.l / 78) * 4.5, 92, 96.5);
      effectivePrimaryHex = hslToHex(rawPHsl.h, lightS, lightL);
    } else {
      const lightS = rawPHsl.s < 2 ? 0 : clamp(rawPHsl.s, 0, 48);
      effectivePrimaryHex = hslToHex(rawPHsl.h, lightS, clamp(rawPHsl.l, 90, 97));
    }
    if (isTwoColor) {
      const lightAccS = rawAHsl.s < 3 ? 0 : clamp(rawAHsl.s, 14, 92);
      const lightAccL =
        rawAHsl.l < 24
          ? clamp(22 + (rawAHsl.l / 24) * 4, 22, 26)
          : rawAHsl.l > 58
            ? clamp(58 + ((rawAHsl.l - 58) / 42) * 6, 58, 64)
            : rawAHsl.l;
      effectiveAccentHex = hslToHex(rawAHsl.h, lightAccS, lightAccL);
    } else {
      const monoS = rawPHsl.s < 2 ? 0 : clamp(rawPHsl.s * 0.9 + 8, 14, 68);
      effectiveAccentHex = hslToHex(rawPHsl.h, monoS, 42);
    }
  } else {
    if (rawPHsl.l > 64) {
      const darkS = rawPHsl.s < 2 ? 0 : clamp(rawPHsl.s * 0.85, 6, 54);
      const darkL = clamp(42 + ((rawPHsl.l - 64) / 36) * 14, 42, 56);
      effectivePrimaryHex = hslToHex(rawPHsl.h, darkS, darkL);
    }
    if (isTwoColor) {
      const darkAccS = rawAHsl.s < 3 ? 0 : clamp(rawAHsl.s, 18, 94);
      const darkAccL =
        rawAHsl.l < 42
          ? clamp(42 + (rawAHsl.l / 42) * 10, 42, 52)
          : clamp(rawAHsl.l, 42, 84);
      effectiveAccentHex = hslToHex(rawAHsl.h, darkAccS, darkAccL);
    } else {
      const monoS = rawPHsl.s < 2 ? 0 : clamp(rawPHsl.s * 0.9 + 6, 12, 64);
      effectiveAccentHex = hslToHex(rawPHsl.h, monoS, 64);
    }
  }

  const pHsl = rgbToHsl(hexToRgb(effectivePrimaryHex));
  const aHsl = rgbToHsl(hexToRgb(effectiveAccentHex));
  const h = pHsl.h;
  const ov = paletteOverrides && typeof paletteOverrides === 'object' ? paletteOverrides : {};

  if (isLight) {
    const sLight = (baseSat, maxSat = 42) =>
      pHsl.s < 2 ? 0 : clamp((pHsl.s / 24) * baseSat, 2, maxSat);
    const surfBaseL = pHsl.l < 78 ? 94.2 : clamp(pHsl.l, 90, 96.8);

    const accH = isTwoColor ? aHsl.h : h;
    const accS = isTwoColor ? clamp(aHsl.s, 0, 92) : sLight(28, 64);
    const accBaseL = isTwoColor ? clamp(aHsl.l, 22, 64) : 42;

    const bgDeepHex = normalizeHexColor(
      ov.bgDeepHex,
      hslToHex(h, sLight(20, 34), clamp(surfBaseL, 91.5, 96.8)),
    );
    const bgMidHex = normalizeHexColor(
      ov.bgMidHex,
      hslToHex(h, sLight(16, 28), clamp(surfBaseL + 1.8, 95, 98.4)),
    );
    const bgCardHex = normalizeHexColor(
      ov.bgCardHex,
      hslToHex(h, sLight(10, 18), clamp(surfBaseL + 4.8, 98.8, 99.8)),
    );
    const borderBaseHex = normalizeHexColor(
      ov.borderBaseHex,
      hslToHex(h, sLight(20, 34), clamp(surfBaseL - 28, 52, 68)),
    );
    const inkMainHex = normalizeHexColor(ov.inkMainHex, hslToHex(h, sLight(22, 32), 20));
    const inkHeadingHex = hslToHex(h, sLight(26, 36), 13);
    const inkMutedHex = hslToHex(h, sLight(16, 26), 44);

    const accentHex = normalizeHexColor(ov.accentHex, hslToHex(accH, accS, accBaseL));
    const effAccHsl = rgbToHsl(hexToRgb(accentHex));
    const accentBrightHex = hslToHex(
      effAccHsl.h,
      clamp(effAccHsl.s * 1.05, 0, 92),
      clamp(effAccHsl.l - 8, 20, 48),
    );
    const accentSoftHex = hslToHex(
      effAccHsl.h,
      clamp(effAccHsl.s * 0.78, 0, 72),
      clamp(effAccHsl.l + 14, 44, 72),
    );
    const accentBorderHex = normalizeHexColor(
      ov.accentBorderHex,
      isTwoColor
        ? hslToHex(effAccHsl.h, clamp(effAccHsl.s * 0.72, 0, 68), clamp(effAccHsl.l + 10, 42, 70))
        : borderBaseHex,
    );

    const accentSurfaceTop = hslToHex(
      effAccHsl.h,
      isTwoColor ? clamp(effAccHsl.s * 0.48, 0, 52) : sLight(18, 32),
      clamp(surfBaseL - 3.5, 86, 93.5),
    );
    const accentSurfaceBot = hslToHex(
      effAccHsl.h,
      isTwoColor ? clamp(effAccHsl.s * 0.56, 0, 58) : sLight(22, 36),
      clamp(surfBaseL - 8, 81, 90),
    );

    const secondaryHex = hslToHex(h, sLight(18, 32), 40);
    const secondaryContainerHex = hslToHex(h, sLight(16, 28), clamp(surfBaseL - 2.5, 88, 94.5));
    const tertiaryHex = hslToHex(
      effAccHsl.h,
      clamp(effAccHsl.s * 0.96, 0, 88),
      clamp(effAccHsl.l - 4, 24, 52),
    );
    const tertiaryContainerHex = hslToHex(
      effAccHsl.h,
      clamp(effAccHsl.s * 0.48, 0, 48),
      clamp(surfBaseL - 4, 86, 93.5),
    );
    const onPrimaryHex = effAccHsl.l > 64 ? inkHeadingHex : '#ffffff';

    const pageBgRgba = hexToRgba(bgMidHex, 0.96);
    const cardBgRgba = hexToRgba(bgCardHex, 0.98);
    const cardHoverRgba = hslToRgba(h, sLight(14, 24), clamp(surfBaseL + 2.2, 95.5, 98.2), 0.99);
    const inputBgRgba = 'rgba(255, 255, 255, 0.98)';
    const inputHoverRgba = '#FFFFFF';
    const inputFocusRgba = '#FFFFFF';
    const borderSubtleRgba = hexToRgba(borderBaseHex, 0.16);
    const fieldBorderIdleRgba = hexToRgba(borderBaseHex, 0.22);
    const borderSoftRgba = hexToRgba(borderBaseHex, 0.22);
    const borderMidRgba = hexToRgba(borderBaseHex, 0.34);
    const codeBgHex = hslToHex(h, sLight(14, 24), clamp(surfBaseL + 1.5, 94.5, 97.5));

    const shadowRgb = hexToRgb(hslToHex(h, sLight(28, 42), 18));
    const shKey = `${shadowRgb.r}, ${shadowRgb.g}, ${shadowRgb.b}`;

    const chatTextPalette = {
      text: inkMainHex,
      quote: isTwoColor
        ? hslToHex(accH, clamp(accS * 0.8, 0, 54), clamp(accBaseL - 2, 26, 42))
        : hslToHex(h, sLight(24, 36), 28),
      apostrophe: hslToHex(h, sLight(16, 28), 42),
      italic: isTwoColor
        ? hslToHex(accH, clamp(accS * 0.72, 0, 48), clamp(accBaseL - 4, 24, 38))
        : hslToHex(h, sLight(20, 30), 30),
      bold: hslToHex(h, sLight(26, 36), 12),
      code: { text: accentBrightHex, bg: codeBgHex, bgAlpha: 0.75 },
      codeBlock: { text: inkMainHex, bg: codeBgHex, bgAlpha: 1 },
      details: { text: inkMainHex, bg: bgMidHex, bgAlpha: 0.92 },
    };

    return {
      themeMode: 'light',
      slots: { bgDeepHex, bgMidHex, bgCardHex, borderBaseHex, accentHex, accentBorderHex, inkMainHex },
      chatTextPalette,
      vars: {
        '--bb-page-bg': pageBgRgba,
        '--bb-page-card-bg': cardBgRgba,
        '--bb-page-card-hover': cardHoverRgba,
        '--bb-page-input-bg': inputBgRgba,
        '--bb-page-input-hover': inputHoverRgba,
        '--bb-page-input-focus': inputFocusRgba,
        '--bb-control-border-hairline': hexToRgba(borderBaseHex, 0.11),
        '--bb-page-border-subtle': borderSubtleRgba,
        '--bb-page-border-soft': borderSubtleRgba,
        '--bb-field-border-idle': fieldBorderIdleRgba,
        '--bb-page-border': borderSoftRgba,
        '--bb-page-border-mid': borderMidRgba,
        '--bb-page-border-strong': borderBaseHex,
        '--bb-ink-main': inkMainHex,
        '--bb-ink-muted': inkMutedHex,
        '--bb-ink-heading': inkHeadingHex,
        '--bb-ink-hover': inkHeadingHex,
        '--bb-ink-accent': accentHex,
        '--bb-accent-color': accentHex,
        '--bb-accent-bright': accentBrightHex,
        '--bb-accent-soft': accentSoftHex,
        '--bb-accent-border': accentBorderHex,
        '--bb-accent-surface-top': accentSurfaceTop,
        '--bb-accent-surface-bot': accentSurfaceBot,
        '--bb-accent-surface-grad': `linear-gradient(180deg, ${accentSurfaceTop} 0%, ${accentSurfaceBot} 100%)`,
        '--bb-btn-flat-bg': '#FFFFFF',
        '--bb-btn-flat-hover-bg': hslToHex(accH, clamp(accS * 0.36, 0, 36), clamp(surfBaseL + 0.5, 93, 96.5)),
        '--bb-btn-soft-bg': accentSurfaceTop,
        '--bb-btn-soft-hover-bg': accentSurfaceBot,
        '--bb-btn-border': borderSubtleRgba,
        '--bb-btn-hover-border': accentBorderHex,
        '--bb-danger-bg': 'linear-gradient(180deg, #f3dcda 0%, #e9c9c6 100%)',
        '--bb-danger-hover-bg': 'linear-gradient(180deg, #eecbc8 0%, #e1b8b4 100%)',
        '--bb-danger-border': 'rgba(176, 86, 78, 0.32)',
        '--bb-danger-hover-border': '#b5564e',
        '--bb-danger-ink': '#6b201a',
        '--bb-danger-surface': '#f6e1df',
        '--md-sys-color-background': bgDeepHex,
        '--md-sys-color-on-background': inkHeadingHex,
        '--md-sys-color-surface': bgMidHex,
        '--bb-sheet-bg': bgCardHex,
        '--bb-sheet-header-bg': bgMidHex,
        '--bb-sheet-well-bg': '#FFFFFF',
        '--bb-list-card-bg': '#FFFFFF',
        '--bb-sheet-item-hover': hslToHex(h, sLight(14, 24), clamp(surfBaseL + 1, 93.5, 97)),
        '--bb-sheet-item-selected': accentSurfaceTop,
        '--md-sys-color-surface-container-lowest': '#FFFFFF',
        '--md-sys-color-surface-container-low': bgCardHex,
        '--md-sys-color-surface-container': '#FFFFFF',
        '--md-sys-color-surface-container-high': cardHoverRgba,
        '--md-sys-color-surface-container-highest': accentSurfaceTop,
        '--md-sys-elevation-1': `0 1px 2px rgba(${shKey}, 0.06), 0 1px 3px 1px rgba(${shKey}, 0.05)`,
        '--md-sys-elevation-2': `0 1px 2px rgba(${shKey}, 0.07), 0 2px 6px 2px rgba(${shKey}, 0.06)`,
        '--md-sys-elevation-3': `0 1px 3px rgba(${shKey}, 0.08), 0 4px 10px 3px rgba(${shKey}, 0.07)`,
        '--md-sys-elevation-4': `0 2px 4px rgba(${shKey}, 0.09), 0 6px 14px 4px rgba(${shKey}, 0.08)`,
        '--md-sys-elevation-5': `0 4px 8px rgba(${shKey}, 0.10), 0 8px 20px 6px rgba(${shKey}, 0.09)`,
        '--md-sys-color-on-surface': inkHeadingHex,
        '--md-sys-color-on-surface-variant': inkMainHex,
        '--md-sys-color-on-surface-muted': inkMutedHex,
        '--md-sys-color-primary': accentHex,
        '--md-sys-color-on-primary': onPrimaryHex,
        '--md-sys-color-primary-container': accentSurfaceTop,
        '--md-sys-color-on-primary-container': inkHeadingHex,
        '--md-sys-color-secondary': secondaryHex,
        '--md-sys-color-on-secondary': '#ffffff',
        '--md-sys-color-secondary-container': secondaryContainerHex,
        '--md-sys-color-on-secondary-container': inkMainHex,
        '--md-sys-color-tertiary': tertiaryHex,
        '--md-sys-color-on-tertiary': '#ffffff',
        '--md-sys-color-tertiary-container': tertiaryContainerHex,
        '--md-sys-color-on-tertiary-container': inkHeadingHex,
        '--md-sys-color-surface-container-low-user': hslToRgba(h, sLight(13, 18), clamp(surfBaseL + 1, 89, 96), 0.93),
        '--md-sys-color-outline': borderBaseHex,
        '--md-sys-color-outline-variant': borderSoftRgba,
        '--bb-shader-base': bgMidHex,
        '--bb-shader-pearl-a': accentSoftHex,
        '--bb-shader-pearl-b': borderBaseHex,
        '--bb-shader-pearl-c': accentSurfaceTop,
        '--bb-shader-vignette': bgCardHex,
        '--bb-scrollbar-thumb': hslToRgba(h, sLight(8, 14), clamp(surfBaseL - 44, 38, 52), 0.28),
        '--bb-scrollbar-thumb-hover': hslToRgba(h, sLight(10, 16), clamp(surfBaseL - 56, 28, 42), 0.48),
      },
    };
  }

  // Dark Mode Formula — Ashen Slate base (matches exact NexusTavern Indigo Slate defaults)
  const sRatio = pHsl.s < 1.5 ? 0 : Math.pow(clamp(pHsl.s, 1.5, 85) / 22, 0.72);
  const sScaled = (baseSat, maxSat = 34) =>
    pHsl.s < 1.5 ? 0 : clamp(baseSat * sRatio, 0, maxSat);
  const effectiveDarkPrimaryL = rawPHsl.l;
  const lShift = effectiveDarkPrimaryL - 47;
  const darkBaseL =
    effectiveDarkPrimaryL <= 47
      ? clamp(4.2 + (effectiveDarkPrimaryL / 47) * 2.7, 4.2, 6.9)
      : clamp(6.9 + ((effectiveDarkPrimaryL - 47) / 53) * 10.6, 6.9, 17.5);

  const accH = isTwoColor ? aHsl.h : h;
  const accS = isTwoColor ? clamp(aHsl.s, 0, 94) : sScaled(22, 58);
  const accBaseL = isTwoColor
    ? clamp(aHsl.l, 42, 84)
    : clamp(Math.max(61 + lShift * 0.35, darkBaseL + 28), 48, 84);

  const bgDeepL = clamp(darkBaseL, 0, 56);
  const bgMidL = clamp(darkBaseL + 2, 2, 60);
  const bgCardL = clamp(darkBaseL + 4, 3.5, 63);

  const bgDeepHex = normalizeHexColor(ov.bgDeepHex, hslToHex(h, sScaled(14, 30), bgDeepL));
  const bgMidHex = normalizeHexColor(ov.bgMidHex, hslToHex(h, sScaled(14, 32), bgMidL));
  const bgCardHex = normalizeHexColor(ov.bgCardHex, hslToHex(h, sScaled(14, 34), bgCardL));

  const borderBaseL = clamp(Math.max(44 + lShift * 0.45, darkBaseL + 20), 32, 76);
  const borderSat = clamp(pHsl.s, 0, 48);
  const borderBaseHex = normalizeHexColor(ov.borderBaseHex, hslToHex(h, borderSat, borderBaseL));
  const borderSubtleRgba = hexToRgba(borderBaseHex, 0.13);
  const fieldBorderIdleRgba = hexToRgba(borderBaseHex, 0.16);
  const borderSoftRgba = hexToRgba(borderBaseHex, 0.18);
  const borderMidRgba = hexToRgba(borderBaseHex, 0.26);

  const lightTextBoost = darkBaseL > 18 ? (darkBaseL - 18) * 0.42 : 0;
  const inkMainHex = normalizeHexColor(
    ov.inkMainHex,
    hslToHex(h, sScaled(19, 42), clamp(82 + lShift * 0.15 + lightTextBoost, 74, 97)),
  );
  const inkHeadingHex = hslToHex(
    h,
    sScaled(26, 48),
    clamp(91 + lShift * 0.12 + lightTextBoost * 0.6, 85, 99.5),
  );
  const inkMutedHex = borderBaseHex;

  const accentHex = normalizeHexColor(ov.accentHex, hslToHex(accH, accS, accBaseL));
  const effAccHsl = rgbToHsl(hexToRgb(accentHex));
  const accentBrightHex = hslToHex(effAccHsl.h, clamp(effAccHsl.s * 1.05, 0, 96), clamp(effAccHsl.l + 16, 58, 96));
  const accentSoftHex = hslToHex(effAccHsl.h, clamp(effAccHsl.s * 0.85, 0, 82), clamp(effAccHsl.l - 10, 22, 74));
  const accentBorderHex = normalizeHexColor(
    ov.accentBorderHex,
    isTwoColor
      ? hslToHex(effAccHsl.h, clamp(effAccHsl.s * 0.85, 0, 88), clamp(effAccHsl.l + 4, 34, 84))
      : borderBaseHex,
  );

  const accentSurfaceTop = hslToHex(
    effAccHsl.h,
    isTwoColor ? clamp(effAccHsl.s * 0.58, 0, 68) : sScaled(15, 52),
    isTwoColor ? clamp(Math.max(effAccHsl.l * 0.46, darkBaseL + 10), 10, 66) : clamp(darkBaseL + 15, 8, 66),
  );
  const accentSurfaceBot = hslToHex(
    effAccHsl.h,
    isTwoColor ? clamp(effAccHsl.s * 0.5, 0, 60) : sScaled(15, 48),
    isTwoColor ? clamp(Math.max(effAccHsl.l * 0.31, darkBaseL + 4), 5, 58) : clamp(darkBaseL + 8, 4, 58),
  );

  const m3SecondaryHex = borderBaseHex;
  const m3SecondaryContainerHex = hslToHex(h, sScaled(15, 24), clamp(darkBaseL + 12, 13, 56));
  const m3TertiaryHex = hslToHex(
    effAccHsl.h,
    clamp(effAccHsl.s * 0.88, 0, 88),
    clamp(effAccHsl.l + 10, 62, 86),
  );
  const m3TertiaryContainerHex = hslToHex(
    effAccHsl.h,
    clamp(effAccHsl.s * 0.52, 0, 64),
    clamp(Math.max(effAccHsl.l * 0.42, darkBaseL + 11), 11, 62),
  );
  const onPrimaryHex = effAccHsl.l > 66 ? bgDeepHex : inkHeadingHex;

  const pageBgRgba = hexToRgba(bgDeepHex, 0.9);
  const cardBgRgba = hexToRgba(bgCardHex, 0.84);
  const cardHoverRgba = hslToRgba(h, sScaled(14, 19), clamp(darkBaseL + 8, 10, 66), 0.9);
  const inputBgRgba = hslToRgba(h, sScaled(12, 15), clamp(darkBaseL + 1.5, 6, 52), 0.86);
  const inputHoverRgba = hslToRgba(h, sScaled(14, 17), clamp(darkBaseL + 8.5, 10, 62), 0.9);
  const inputFocusRgba = hslToRgba(h, sScaled(15, 19), clamp(darkBaseL + 10.5, 12, 65), 0.94);

  const codeBgHex = hslToHex(h, sScaled(12, 18), clamp(darkBaseL + 0.5, 5, 48));
  const chatTextPalette = {
    text: inkMainHex,
    quote: isTwoColor
      ? hslToHex(accH, clamp(accS * 0.72, 0, 84), clamp(84 + lightTextBoost * 0.45, 74, 96))
      : hslToHex(h, sScaled(16, 40), clamp(84 + lShift * 0.18, 72, 96)),
    apostrophe: hslToHex(h, sScaled(14, 34), clamp(58 + lShift * 0.25 + lightTextBoost * 0.5, 48, 78)),
    italic: isTwoColor
      ? hslToHex(accH, clamp(accS * 0.55, 0, 68), clamp(77 + lightTextBoost * 0.5, 66, 93))
      : inkMainHex,
    bold: inkHeadingHex,
    code: { text: accentBrightHex, bg: codeBgHex, bgAlpha: 0.75 },
    codeBlock: { text: inkMainHex, bg: codeBgHex, bgAlpha: 1 },
    details: { text: inkMainHex, bg: bgMidHex, bgAlpha: 0.88 },
  };

  const btnFlatHex = hslToHex(h, sScaled(13, 16), clamp(darkBaseL + 13, 12, 65));
  const btnFlatHoverHex = hslToHex(accH, clamp(accS * 0.3, 0, 32), clamp(darkBaseL + 19, 17, 70));

  return {
    themeMode: 'dark',
    slots: { bgDeepHex, bgMidHex, bgCardHex, borderBaseHex, accentHex, accentBorderHex, inkMainHex },
    chatTextPalette,
    vars: {
      '--bb-page-bg': pageBgRgba,
      '--bb-page-card-bg': cardBgRgba,
      '--bb-page-card-hover': cardHoverRgba,
      '--bb-page-input-bg': inputBgRgba,
      '--bb-page-input-hover': inputHoverRgba,
      '--bb-page-input-focus': inputFocusRgba,
      '--bb-control-border-hairline': hexToRgba(borderBaseHex, 0.11),
      '--bb-page-border-subtle': borderSubtleRgba,
      '--bb-page-border-soft': borderSubtleRgba,
      '--bb-field-border-idle': fieldBorderIdleRgba,
      '--bb-page-border': borderSoftRgba,
      '--bb-page-border-mid': borderMidRgba,
      '--bb-page-border-strong': borderBaseHex,
      '--bb-ink-main': inkMainHex,
      '--bb-ink-muted': inkMutedHex,
      '--bb-ink-heading': inkHeadingHex,
      '--bb-ink-hover': inkHeadingHex,
      '--bb-ink-accent': accentHex,
      '--bb-accent-color': accentHex,
      '--bb-accent-bright': accentBrightHex,
      '--bb-accent-soft': accentSoftHex,
      '--bb-accent-border': accentBorderHex,
      '--bb-accent-surface-top': accentSurfaceTop,
      '--bb-accent-surface-bot': accentSurfaceBot,
      '--bb-accent-surface-grad': `linear-gradient(180deg, ${accentSurfaceTop} 0%, ${accentSurfaceBot} 100%)`,
      '--bb-btn-flat-bg': btnFlatHex,
      '--bb-btn-flat-hover-bg': btnFlatHoverHex,
      '--bb-btn-soft-bg': accentSurfaceTop,
      '--bb-btn-soft-hover-bg': accentSurfaceBot,
      '--bb-btn-border': borderSubtleRgba,
      '--bb-btn-hover-border': accentBorderHex,
      '--bb-danger-bg': 'linear-gradient(180deg, #3d2f2c 0%, #342825 100%)',
      '--bb-danger-hover-bg': 'linear-gradient(180deg, #4a3935 0%, #3f2f2b 100%)',
      '--bb-danger-border': 'rgba(176, 122, 112, 0.32)',
      '--bb-danger-hover-border': '#ab7a70',
      '--bb-danger-ink': '#ebd9d4',
      '--bb-danger-surface': '#3a2b28',
      '--md-sys-color-background': bgDeepHex,
      '--md-sys-color-on-background': inkHeadingHex,
      '--md-sys-color-surface': bgMidHex,
      '--bb-sheet-bg': hslToHex(h, sScaled(14, 24), clamp(darkBaseL + 6.5, 11.5, 64)),
      '--bb-sheet-header-bg': hslToHex(h, sScaled(13, 22), clamp(darkBaseL + 3.5, 8.5, 60)),
      '--bb-sheet-well-bg': hslToHex(h, sScaled(12, 20), clamp(darkBaseL + 2, 7, 56)),
      '--bb-list-card-bg': hslToHex(h, sScaled(12, 20), clamp(darkBaseL + 2, 7, 56)),
      '--bb-sheet-item-hover': hslToHex(h, sScaled(15, 26), clamp(darkBaseL + 11.5, 16.5, 68)),
      '--bb-sheet-item-selected': accentSurfaceTop,
      '--md-sys-elevation-1': '0 1px 2px rgba(0, 0, 0, 0.22)',
      '--md-sys-elevation-2': '0 2px 6px rgba(0, 0, 0, 0.26)',
      '--md-sys-elevation-3': '0 4px 10px rgba(0, 0, 0, 0.30)',
      '--md-sys-elevation-4': '0 6px 16px rgba(0, 0, 0, 0.34)',
      '--md-sys-elevation-5': '0 8px 22px rgba(0, 0, 0, 0.38)',
      '--md-sys-color-surface-container-lowest': inputBgRgba,
      '--md-sys-color-surface-container-low': pageBgRgba,
      '--md-sys-color-surface-container': cardBgRgba,
      '--md-sys-color-surface-container-high': cardHoverRgba,
      '--md-sys-color-surface-container-highest': accentSurfaceTop,
      '--md-sys-color-on-surface': inkHeadingHex,
      '--md-sys-color-on-surface-variant': inkMainHex,
      '--md-sys-color-on-surface-muted': inkMutedHex,
      '--md-sys-color-primary': accentHex,
      '--md-sys-color-on-primary': onPrimaryHex,
      '--md-sys-color-primary-container': accentSurfaceTop,
      '--md-sys-color-on-primary-container': inkHeadingHex,
      '--md-sys-color-secondary': m3SecondaryHex,
      '--md-sys-color-on-secondary': inkHeadingHex,
      '--md-sys-color-secondary-container': m3SecondaryContainerHex,
      '--md-sys-color-on-secondary-container': inkMainHex,
      '--md-sys-color-tertiary': m3TertiaryHex,
      '--md-sys-color-on-tertiary': bgDeepHex,
      '--md-sys-color-tertiary-container': m3TertiaryContainerHex,
      '--md-sys-color-on-tertiary-container': inkHeadingHex,
      '--md-sys-color-surface-container-low-user': hslToRgba(h, sScaled(13, 16), clamp(darkBaseL + 3, 9, 52), 0.88),
      '--md-sys-color-outline': borderBaseHex,
      '--md-sys-color-outline-variant': borderSoftRgba,
      '--bb-shader-base': bgMidHex,
      '--bb-shader-pearl-a': accentSoftHex,
      '--bb-shader-pearl-b': borderBaseHex,
      '--bb-shader-pearl-c': accentSurfaceTop,
      '--bb-shader-vignette': bgCardHex,
      '--bb-scrollbar-thumb': hslToRgba(h, sScaled(8, 11), clamp(darkBaseL + 15, 19, 34), 0.72),
      '--bb-scrollbar-thumb-hover': hslToRgba(h, sScaled(9, 12), clamp(darkBaseL + 23, 27, 44), 0.86),
    },
  };
}

export function resolveEffectiveChatTextColors(config, derivedPalette) {
  const autoPal = derivedPalette.chatTextPalette;
  const isLight = derivedPalette.themeMode === 'light';
  const storedText = config?.chatText || {};
  const storedAuto = config?.chatTextAuto || {};

  const isReadableText = (hex) => {
    const { l } = rgbToHsl(hexToRgb(hex));
    return isLight ? l <= 66 : l >= 32;
  };
  const isCompatibleBg = (hex, alpha = 1) => {
    if (alpha <= 0.08) return true;
    const { l } = rgbToHsl(hexToRgb(hex));
    return isLight ? l >= 55 : l <= 55;
  };

  const pickText = (key) => {
    if (storedAuto[key] !== false) return autoPal[key];
    const candidate = normalizeHexColor(storedText[key], autoPal[key]);
    return isReadableText(candidate) ? candidate : autoPal[key];
  };

  const pickPair = (key) => {
    const autoPair = autoPal[key];
    const rawPair = storedText[key] && typeof storedText[key] === 'object' ? storedText[key] : {};
    if (storedAuto[key] !== false) return { ...autoPair };
    const textHex = normalizeHexColor(rawPair.text, autoPair.text);
    const bgHex = normalizeHexColor(rawPair.bg, autoPair.bg);
    const bgAlpha = clamp(
      Number.isFinite(Number(rawPair.bgAlpha)) ? Number(rawPair.bgAlpha) : 1,
      0,
      1,
    );
    return {
      text: isReadableText(textHex) ? textHex : autoPair.text,
      bg: isCompatibleBg(bgHex, bgAlpha) ? bgHex : autoPair.bg,
      bgAlpha,
    };
  };

  return {
    text: pickText('text'),
    quote: pickText('quote'),
    apostrophe: pickText('apostrophe'),
    italic: pickText('italic'),
    bold: pickText('bold'),
    code: pickPair('code'),
    codeBlock: pickPair('codeBlock'),
    details: pickPair('details'),
  };
}

export function buildPresetPreviewSwatches(preset) {
  const pal = buildDerivedTavernPalette({
    themeMode: preset.themeMode || 'dark',
    colorScheme: preset.colorScheme || 'two-color',
    primaryColor: preset.primaryColor,
    accentColor: preset.accentColor,
    paletteOverrides: preset.paletteOverrides,
  });
  return [
    pal.slots.bgDeepHex,
    pal.slots.bgCardHex,
    normalizeHexColor(preset.primaryColor, pal.slots.borderBaseHex),
    pal.slots.accentHex,
  ];
}

/**
 * Resolves muted, atmospheric M3 companion colors (`colorA`, `colorB`, `colorC`) for
 * `AmbientStageLights`. In Auto mode, harmonizes with any Dark, Light, Monochrome, or
 * Auto-Portrait theme; in Custom mode, derives a smooth iridescent midpoint between A and B.
 */
export function resolveEffectiveAmbientLightColors(config = {}, derivedPalette) {
  const isLight = derivedPalette?.themeMode === 'light';
  const accentSeed = normalizeHexColor(derivedPalette?.slots?.accentHex, '#6575B3');
  const secondarySeed = normalizeHexColor(derivedPalette?.slots?.borderBaseHex, '#6D6D83');

  const aHsl = rgbToHsl(hexToRgb(accentSeed));
  const bHsl = rgbToHsl(hexToRgb(secondarySeed));

  const autoColorA = hslToHex(
    aHsl.h,
    clamp(Math.max(aHsl.s, 18), 18, 74),
    isLight ? clamp(aHsl.l, 48, 68) : clamp(aHsl.l, 42, 62),
  );

  const hueGap = Math.min(Math.abs(aHsl.h - bHsl.h), 360 - Math.abs(aHsl.h - bHsl.h));
  const autoBHue = hueGap < 16 ? (aHsl.h - 26 + 360) % 360 : bHsl.h;
  const autoBSat = hueGap < 16 ? clamp(Math.max(aHsl.s * 0.78, 18), 18, 58) : clamp(Math.max(bHsl.s, 16), 16, 56);
  const autoColorB = hslToHex(
    autoBHue,
    autoBSat,
    isLight ? clamp(bHsl.l, 50, 70) : clamp(bHsl.l, 38, 56),
  );

  const autoColorC = hslToHex(
    (aHsl.h + 24) % 360,
    clamp(Math.max(aHsl.s * 0.88, 20), 20, 70),
    isLight ? clamp(aHsl.l + 6, 52, 74) : clamp(aHsl.l + 8, 46, 68),
  );

  if (config?.ambientLightsColorAuto !== false) {
    return {
      autoColorA,
      autoColorB,
      colorA: autoColorA,
      colorB: autoColorB,
      colorC: autoColorC,
    };
  }

  const customA = normalizeHexColor(config.ambientLightsColorA, autoColorA);
  const customB = normalizeHexColor(config.ambientLightsColorB, autoColorB);
  const cAHsl = rgbToHsl(hexToRgb(customA));
  const cBHsl = rgbToHsl(hexToRgb(customB));

  let deltaH = cBHsl.h - cAHsl.h;
  if (deltaH > 180) deltaH -= 360;
  if (deltaH < -180) deltaH += 360;
  const midHue = (cAHsl.h + deltaH * 0.5 + 16 + 360) % 360;
  const customC = hslToHex(
    midHue,
    clamp((cAHsl.s + cBHsl.s) * 0.5, 14, 82),
    clamp((cAHsl.l + cBHsl.l) * 0.5 + 4, 32, 76),
  );

  return {
    autoColorA,
    autoColorB,
    colorA: customA,
    colorB: customB,
    colorC: customC,
  };
}

