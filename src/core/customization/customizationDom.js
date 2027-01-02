/**
 * Applies the active Customization configuration to the DOM (`:root`, `<head>` font
 * links, `@font-face` rules, and scoped `<style id="bb-user-custom-css">`).
 * Also provides `bootCachedCustomizationEarly()` for zero-flash startup in `main.jsx`.
 */

import { getAuthorizedAssetUrl } from '@core/api/apiClient.js';
import {
  CURATED_FONT_OPTIONS,
  DEFAULT_CUSTOMIZATION_CONFIG,
  normalizeCustomizationConfig,
  resolveEffectiveThemeConfig,
} from './customizationDefaults.js';
import {
  buildBackdropGradientCss,
  normalizeBackdropGradient,
  resolveEffectiveBackdropState,
} from './stageBackdropMath.js';
import {
  buildDerivedTavernPalette,
  resolveEffectiveAmbientLightColors,
  resolveEffectiveChatTextColors,
  hexToRgba,
  resolveWorkspaceFrameColor,
} from './paletteEngine.js';
import { buildJrpgPatternDataUri } from './jrpgPatterns.js';
import {
  readCachedCustomization,
  readCachedCustomPresets,
} from './customizationApi.js';
import { publishCustomizationRuntime } from './customizationRuntimeStore.js';
import { resolveWorkspaceSurfaceSettings } from './workspaceSurfaces.js';

const EARLY_THEME_VARS_CACHE_KEY = 'nexustavern_early_theme_vars_v1';

function guessFontFormat(url = '') {
  const lower = String(url).toLowerCase();
  if (lower.includes('.woff2') || lower.includes('font/woff2')) return 'woff2';
  if (lower.includes('.woff') || lower.includes('font/woff')) return 'woff';
  if (lower.includes('.otf') || lower.includes('opentype')) return 'opentype';
  if (lower.includes('.ttf') || lower.includes('truetype')) return 'truetype';
  return 'woff2';
}

function syncDocumentFonts(cfg) {
  if (typeof document === 'undefined') return;

  const curatedUrls = new Set();
  for (const group of Object.values(CURATED_FONT_OPTIONS)) {
    for (const item of group) {
      if (
        item.googleUrl &&
        (item.value === cfg.fontHeading ||
          item.value === cfg.fontBody ||
          item.value === cfg.fontMono)
      ) {
        curatedUrls.add(item.googleUrl);
      }
    }
  }
  for (const g of cfg.googleFonts || []) {
    if (g.url) curatedUrls.add(g.url);
  }

  const existingLinks = Array.from(document.head.querySelectorAll('link[data-bb-font-link]'));
  for (const link of existingLinks) {
    if (!curatedUrls.has(link.getAttribute('href'))) {
      link.remove();
    }
  }
  const presentHrefs = new Set(
    Array.from(document.head.querySelectorAll('link[data-bb-font-link]')).map((el) =>
      el.getAttribute('href'),
    ),
  );
  for (const url of curatedUrls) {
    if (presentHrefs.has(url)) continue;
    const link = document.createElement('link');
    link.rel = 'stylesheet';
    link.href = url;
    link.setAttribute('data-bb-font-link', 'true');
    document.head.appendChild(link);
  }

  let fontFaceStyle = document.getElementById('bb-imported-fonts-style');
  if (!fontFaceStyle) {
    fontFaceStyle = document.createElement('style');
    fontFaceStyle.id = 'bb-imported-fonts-style';
    document.head.appendChild(fontFaceStyle);
  }
  const imported = cfg.importedFonts || [];
  fontFaceStyle.textContent = imported
    .map(
      (f) =>
        `@font-face { font-family: "${f.family}"; src: url("${f.fileUrl}") format("${guessFontFormat(f.fileUrl)}"); font-display: swap; }`,
    )
    .join('\n');
}

function syncUserCustomCss(cfg) {
  if (typeof document === 'undefined') return;
  let el = document.getElementById('bb-user-custom-css');
  const activeCss = cfg.customCssEnabled && cfg.customCss ? String(cfg.customCss).trim() : '';
  if (!activeCss) {
    if (el) el.textContent = '';
    return;
  }
  if (!el) {
    el = document.createElement('style');
    el.id = 'bb-user-custom-css';
    document.head.appendChild(el);
  }
  if (el.textContent !== activeCss) {
    el.textContent = activeCss;
  }
}

export function resolveSurfaceBackdropFilter({
  blurPx = 0,
  opacityPct = 100,
  lowGpu = false,
} = {}) {
  const safeBlur = Number.isFinite(Number(blurPx)) ? Math.max(0, Math.round(Number(blurPx))) : 0;
  const safeOpacity = Number.isFinite(Number(opacityPct)) ? Number(opacityPct) : 100;
  const effectiveBlur = !lowGpu && safeBlur > 0 && safeOpacity > 0 && safeOpacity < 100 ? safeBlur : 0;
  return {
    blurPx: effectiveBlur,
    cssFilter: effectiveBlur > 0 ? `blur(${effectiveBlur}px)` : 'none',
  };
}

export function resolveMessageSurfaceDomVars(
  cfg,
  derivedPalette,
  {
    lowGpu = false,
    mesBackdropBlurLowGpu = lowGpu,
    chatEdgeFadeLowGpu = lowGpu,
  } = {},
) {
  const clampedOpacity = Math.max(0, Math.min(100, Number(cfg?.mesBgOpacity ?? 84)));
  const mesAlpha = Number((clampedOpacity / 100).toFixed(3));
  const mesBackdrop = resolveSurfaceBackdropFilter({
    blurPx: cfg?.mesBackdropBlur ?? 0,
    opacityPct: clampedOpacity,
    lowGpu: mesBackdropBlurLowGpu,
  });
  const cardHex = derivedPalette?.slots?.bgCardHex || '#1A1A1F';
  const lastAlpha = cfg?.keepLastMessageOpaque ? 1 : mesAlpha;

  return {
    mesAlpha,
    mesBackdrop,
    attrs: {
      'data-mes-blur': mesBackdrop.blurPx > 0 ? 'true' : 'false',
      'data-hide-edge-fade': !chatEdgeFadeLowGpu && cfg?.chatEdgeFade ? 'false' : 'true',
    },
    vars: {
      '--bb-mes-bg-opacity': String(mesAlpha),
      '--bb-mes-card-bg': hexToRgba(cardHex, mesAlpha),
      '--bb-last-mes-bg-opacity': String(lastAlpha),
      '--bb-last-mes-card-bg': hexToRgba(cardHex, lastAlpha),
      '--bb-last-mes-backdrop-filter': cfg?.keepLastMessageOpaque ? 'none' : mesBackdrop.cssFilter,
      '--bb-mes-backdrop-blur': `${mesBackdrop.blurPx}px`,
      '--bb-mes-backdrop-filter': mesBackdrop.cssFilter,
    },
  };
}

export function resolveTomeSurfaceDomVars(cfg, derivedPalette, {
  lowGpu = false,
  backdropMode = cfg?.backdropMode,
  imageMode = backdropMode === 'image',
} = {}) {
  const surfaces = resolveWorkspaceSurfaceSettings(cfg, { backdropMode, imageMode });
  const clampedSurfaceOpacity = Math.max(0, Math.min(100, Number(surfaces.windowOpacity)));
  const clampedCardOpacity = Math.max(0, Math.min(100, Number(cfg?.tomeCardOpacity ?? 100)));
  const clampedIdleOpacity = Math.max(20, Math.min(100, Number(cfg?.tomeIdleOpacity ?? 55)));

  const surfaceAlpha = Number((clampedSurfaceOpacity / 100).toFixed(3));
  const cardAlpha = Number((clampedCardOpacity / 100).toFixed(3));
  const idleAlpha = Number((clampedIdleOpacity / 100).toFixed(2));
  const hoverAlpha =
    cardAlpha >= 1 ? 1 : Number(Math.min(1, Math.max(0.1, cardAlpha + 0.1)).toFixed(3));
  const selectedAlpha =
    cardAlpha >= 1 ? 1 : Number(Math.min(1, Math.max(0.18, cardAlpha + 0.16)).toFixed(3));

  const tomeBackdrop = resolveSurfaceBackdropFilter({
    blurPx: cfg?.tomeBackdropBlur ?? 0,
    opacityPct: clampedSurfaceOpacity,
    lowGpu,
  });
  const chatBackdrop = resolveSurfaceBackdropFilter({
    blurPx: cfg?.tomeBackdropBlur ?? 0,
    opacityPct: surfaces.chatOpacity,
    lowGpu,
  });

  const dVars = derivedPalette?.vars || {};
  const slots = derivedPalette?.slots || {};
  const deepHex = slots.bgDeepHex || '#111115';
  const cardHex = slots.bgCardHex || '#1A1A1F';
  const listCardHex = dVars['--bb-list-card-bg'] || '#15151A';
  const wellHex = dVars['--bb-sheet-well-bg'] || listCardHex;
  const sheetHex = dVars['--bb-sheet-bg'] || cardHex;
  const headerHex = dVars['--bb-sheet-header-bg'] || slots.bgMidHex || '#131317';
  const hoverHex = dVars['--bb-sheet-item-hover'] || '#222228';
  const selectedHex = dVars['--bb-sheet-item-selected'] || '#2B3354';

  return {
    surfaceAlpha,
    cardAlpha,
    tomeBackdrop,
    attrs: {
      'data-tome-blur': tomeBackdrop.blurPx > 0 ? 'true' : 'false',
    },
    vars: {
      '--bb-tome-idle-opacity': String(cfg?.idleFade ? idleAlpha : 1),
      '--bb-tome-surface-bg': hexToRgba(deepHex, surfaceAlpha),
      '--bb-workspace-window-bg': hexToRgba(deepHex, surfaceAlpha),
      '--bb-chat-window-bg': hexToRgba(deepHex, Number((surfaces.chatOpacity / 100).toFixed(3))),
      '--bb-chat-window-backdrop-filter': chatBackdrop.cssFilter,
      '--bb-tome-backdrop-blur': `${tomeBackdrop.blurPx}px`,
      '--bb-tome-backdrop-filter': tomeBackdrop.cssFilter,
      '--bb-tome-card-opacity': String(cardAlpha),
      '--bb-tome-card-bg': hexToRgba(listCardHex, cardAlpha),
      '--bb-editor-card-bg': listCardHex,
      '--bb-editor-markdown-well-bg': wellHex,
      '--bb-editor-markdown-header-bg': headerHex,
      '--bb-editor-markdown-sheet-bg': sheetHex,
      '--bb-editor-markdown-card-bg': cardHex,
      '--bb-editor-markdown-input-bg': deepHex,
      '--bb-tome-well-bg': hexToRgba(wellHex, cardAlpha),
      '--bb-tome-surface-card-bg': hexToRgba(sheetHex, cardAlpha),
      '--bb-tome-header-card-bg': hexToRgba(headerHex, cardAlpha),
      '--bb-tome-card-hover-bg': hexToRgba(hoverHex, hoverAlpha),
      '--bb-tome-card-selected-bg': hexToRgba(selectedHex, selectedAlpha),
      '--bb-tome-inner-card-bg': hexToRgba(cardHex, cardAlpha),
      '--bb-tome-inner-input-bg': hexToRgba(deepHex, cardAlpha),
    },
  };
}

export function resolveAmbientLightsDomVars(cfg, derivedPalette, { lowGpu = false } = {}) {
  const colors = resolveEffectiveAmbientLightColors(cfg, derivedPalette);
  const enabled = !lowGpu && cfg.ambientLightsEnabled !== false;
  const style = ['aura', 'bokeh', 'fireflies', 'psp', 'dust', 'cosmos'].includes(cfg.ambientLightsStyle)
    ? cfg.ambientLightsStyle
    : 'aura';
  const intensity = enabled ? Number((cfg.ambientLightsIntensity / 100).toFixed(3)) : 0;
  const speed =
    enabled && !cfg.reducedMotion ? Number((cfg.ambientLightsSpeed / 100).toFixed(3)) : 0;
  const scale = Number((cfg.ambientLightsScale / 100).toFixed(3));

  return {
    colors,
    attrs: {
      'data-ambient-lights': enabled ? 'true' : 'false',
    },
    vars: {
      '--bb-ambient-enabled': enabled ? '1' : '0',
      '--bb-ambient-style': style,
      '--bb-ambient-resolution': cfg.ambientLightsResolution || 'low',
      '--bb-ambient-intensity': String(intensity),
      '--bb-ambient-speed': String(speed),
      '--bb-ambient-scale': String(scale),
      '--bb-ambient-base': derivedPalette.slots.bgDeepHex,
      '--bb-ambient-color-a': colors.colorA,
      '--bb-ambient-color-b': colors.colorB,
      '--bb-ambient-color-c': colors.colorC,
    },
  };
}

export function resolveStageBackdropDomVars(
  cfg,
  derivedPalette,
  {
    activeCharacterAvatar = '',
    availableFileSet = null,
    lowGpu = false,
    authorizeUrl = getAuthorizedAssetUrl,
  } = {},
) {
  const effectiveBackdrop = resolveEffectiveBackdropState(cfg, {
    activeCharacterAvatar,
    availableFileSet,
  });
  const solidAutoHex = derivedPalette.slots.bgDeepHex;
  const solidBgHex = cfg.bgSolidColorAuto ? solidAutoHex : cfg.bgSolidColor;
  const stageBaseBg =
    effectiveBackdrop.mode === 'solid' ? solidBgHex : derivedPalette.slots.bgDeepHex;

  const overlayAutoHex = derivedPalette.slots.accentHex;
  const overlayHex = cfg.bgOverlayColorAuto ? overlayAutoHex : cfg.bgOverlayColor;

  const rawAuthorizedUrl =
    effectiveBackdrop.mode === 'image' && effectiveBackdrop.imageUrl
      ? authorizeUrl(effectiveBackdrop.imageUrl)
      : '';
  const hasActiveImage = Boolean(rawAuthorizedUrl);
  const surfaces = resolveWorkspaceSurfaceSettings(cfg, {
    backdropMode: effectiveBackdrop.mode,
    imageMode: hasActiveImage,
  });
  const effectiveBlurPx =
    !lowGpu && hasActiveImage && cfg.bgBlur > 0 ? Math.round(cfg.bgBlur) : 0;
  const overlayAlpha = hasActiveImage
    ? Number((cfg.bgOverlayOpacity / 100).toFixed(3))
    : 0;
  const normGrad = normalizeBackdropGradient(cfg.bgGradient);
  const gradientActive = hasActiveImage && normGrad.enabled && normGrad.opacity > 0;
  const gradientCss = gradientActive ? buildBackdropGradientCss(normGrad) : 'none';
  const gradientAlpha = gradientActive ? Number((normGrad.opacity / 100).toFixed(3)) : 0;
  const canDimScreen =
    effectiveBackdrop.mode === 'jrpg-pattern' ||
    (effectiveBackdrop.mode === 'image' && hasActiveImage);
  const effectiveScreenDim = canDimScreen
    ? Number((cfg.screenDimOpacity / 100).toFixed(2))
    : 0;

  return {
    effectiveBackdrop,
    solidAutoHex,
    solidBgHex,
    overlayAutoHex,
    overlayHex,
    gradientCss,
    attrs: {
      'data-backdrop-mode': effectiveBackdrop.mode,
      'data-backdrop-image': hasActiveImage ? 'true' : 'false',
      'data-bg-src': rawAuthorizedUrl,
      'data-bg-fit': effectiveBackdrop.framing.fit,
      'data-bg-is-gif': hasActiveImage && effectiveBackdrop.isGif ? 'true' : 'false',
      'data-bg-gif-animated':
        hasActiveImage && effectiveBackdrop.isGif && cfg.bgGifAnimated !== false ? 'true' : 'false',
    },
    vars: {
      '--bb-stage-solid-bg': stageBaseBg,
      '--bb-workspace-frame-bg': resolveWorkspaceFrameColor(derivedPalette),
      '--bb-workspace-frame-opacity': String(surfaces.frameOpacity / 100),
      '--bb-bg-pos-x': `${effectiveBackdrop.framing.posX}%`,
      '--bb-bg-pos-y': `${effectiveBackdrop.framing.posY}%`,
      '--bb-bg-zoom': String(effectiveBackdrop.framing.zoom),
      '--bb-bg-blur': `${effectiveBlurPx}px`,
      '--bb-bg-blur-filter': effectiveBlurPx > 0 ? `blur(${effectiveBlurPx}px)` : 'none',
      '--bb-bg-overlay-color': overlayHex,
      '--bb-bg-overlay-opacity': String(overlayAlpha),
      '--bb-bg-overlay-blend': cfg.bgOverlayBlendMode || 'normal',
      '--bb-bg-gradient-image': gradientCss,
      '--bb-bg-gradient-opacity': String(gradientAlpha),
      '--bb-bg-gradient-blend': normGrad.blendMode || 'normal',
      '--bb-screen-dim-opacity': String(effectiveScreenDim),
    },
  };
}

export function applyCustomizationToDom(rawConfig, options = {}) {
  if (typeof document === 'undefined') return null;
  const cfg = normalizeCustomizationConfig(rawConfig || DEFAULT_CUSTOMIZATION_CONFIG);
  const {
    characterThemePresetId = null,
    activeCharacterAvatar = '',
    availableBackgroundFiles = null,
    customPresets = [],
  } = options;
  const { activeThemeCfg } = resolveEffectiveThemeConfig(cfg, {
    characterThemePresetId,
    customPresets,
  });

  const root = document.documentElement;
  const lowGpu = Boolean(cfg.system?.lowGpu);
  const derived = buildDerivedTavernPalette(activeThemeCfg);
  const chatColors = resolveEffectiveChatTextColors(activeThemeCfg, derived);

  root.setAttribute('data-theme', derived.themeMode);
  root.setAttribute('data-bb-theme-mode', derived.themeMode);
  root.setAttribute('data-gpu-mode', lowGpu ? 'low' : 'high');
  root.setAttribute('data-reduced-motion', cfg.reducedMotion ? 'true' : 'false');

  // Message card badge & interaction flags (zero-rerender CSS & DOM attributes)
  const ai = cfg.chatAndAi;
  root.setAttribute('data-hide-msg-timer', ai.showMessageTimer ? 'false' : 'true');
  root.setAttribute('data-hide-msg-timestamps', ai.showMessageTimestamps ? 'false' : 'true');
  root.setAttribute('data-hide-model-icons', ai.showModelIcons ? 'false' : 'true');
  root.setAttribute('data-hide-msg-ids', ai.showMessageIds ? 'false' : 'true');
  root.setAttribute('data-hide-msg-tokens', ai.showMessageTokens ? 'false' : 'true');
  root.setAttribute('data-hide-chat-avatars', ai.hideChatAvatars ? 'true' : 'false');
  root.setAttribute('data-floating-avatar', ai.floatingChatAvatar !== false ? 'true' : 'false');
  root.setAttribute('data-always-expand-actions', ai.alwaysExpandActions ? 'true' : 'false');
  root.setAttribute('data-mobile-swipe-gestures', ai.mobileSwipeGestures ? 'true' : 'false');
  root.setAttribute('data-click-to-edit', ai.clickMessageToEdit || 'off');

  publishCustomizationRuntime(cfg);

  // 1. Core M3 & NexusTavern Palette Vars
  Object.entries(derived.vars).forEach(([k, v]) => root.style.setProperty(k, v));

  // Optional custom shader tint override
  if (!cfg.shaderTintAuto && cfg.shaderTintColor) {
    root.style.setProperty('--bb-shader-pearl-a', cfg.shaderTintColor);
  }

  // 2. Typography & Reading Column Scale
  const scaleFloat = Number((cfg.fontScale / 100).toFixed(3));
  root.style.setProperty('--bb-font-scale', String(scaleFloat));
  root.style.setProperty('--bb-font-heading', `"${cfg.fontHeading}", Georgia, 'Times New Roman', serif`);
  root.style.setProperty('--bb-font-body', `"${cfg.fontBody}", Inter, system-ui, sans-serif`);
  root.style.setProperty('--bb-font-mono', `"${cfg.fontMono}", 'JetBrains Mono', Consolas, monospace`);
  root.style.setProperty('--bb-chat-column-max', `${cfg.chatColumnMaxWidth}px`);

  // 3. Message Card & Side Tome Surface Opacity / Blur
  const lowGpuOverrides = cfg.system?.lowGpuOverrides || {};
  const backdropDom = resolveStageBackdropDomVars(cfg, derived, {
    activeCharacterAvatar,
    availableFileSet: availableBackgroundFiles,
    lowGpu: lowGpu && !lowGpuOverrides.bgBlur,
  });
  const mesSurfaceDom = resolveMessageSurfaceDomVars(cfg, derived, {
    lowGpu,
    mesBackdropBlurLowGpu: lowGpu && !lowGpuOverrides.mesBackdropBlur,
    chatEdgeFadeLowGpu: lowGpu && !lowGpuOverrides.chatEdgeFade,
  });
  const tomeSurfaceDom = resolveTomeSurfaceDomVars(cfg, derived, {
    lowGpu: lowGpu && !lowGpuOverrides.tomeBackdropBlur,
    backdropMode: backdropDom.effectiveBackdrop.mode,
    imageMode: Boolean(backdropDom.attrs['data-bg-src']),
  });

  Object.entries(mesSurfaceDom.attrs).forEach(([attr, val]) => root.setAttribute(attr, val));
  Object.entries(mesSurfaceDom.vars).forEach(([k, v]) => root.style.setProperty(k, v));
  Object.entries(tomeSurfaceDom.attrs).forEach(([attr, val]) => root.setAttribute(attr, val));
  Object.entries(tomeSurfaceDom.vars).forEach(([k, v]) => root.style.setProperty(k, v));

  // 4. Stage Backdrop, Ambient Stage Lights & Dimming
  Object.entries(backdropDom.attrs).forEach(([attr, val]) => root.setAttribute(attr, val));
  Object.entries(backdropDom.vars).forEach(([k, v]) => root.style.setProperty(k, v));

  const ambientDom = resolveAmbientLightsDomVars(cfg, derived, {
    lowGpu: lowGpu && !lowGpuOverrides.ambientLights,
  });
  Object.entries(ambientDom.attrs).forEach(([attr, val]) => root.setAttribute(attr, val));
  Object.entries(ambientDom.vars).forEach(([k, v]) => root.style.setProperty(k, v));
  const glassStage =
    backdropDom.attrs['data-backdrop-image'] === 'true' ||
    ambientDom.attrs['data-ambient-lights'] === 'true'
      ? 'true'
      : 'false';
  root.setAttribute('data-glass-stage', glassStage);
  if (backdropDom.vars['--bb-stage-solid-bg']) {
    root.style.setProperty('--bb-ambient-base', backdropDom.vars['--bb-stage-solid-bg']);
  }

  if (backdropDom.effectiveBackdrop.mode === 'jrpg-pattern') {
    const { dataUri, baseWidth, baseHeight } = buildJrpgPatternDataUri(
      cfg.bgPatternId,
      derived.slots.borderBaseHex,
      derived.slots.accentHex,
    );
    const scaledW = Math.round(baseWidth * (cfg.bgPatternScale / 100));
    const scaledH = Math.round(baseHeight * (cfg.bgPatternScale / 100));
    root.style.setProperty('--bb-stage-pattern-image', dataUri);
    root.style.setProperty('--bb-stage-pattern-size', `${scaledW}px ${scaledH}px`);
    root.style.setProperty('--bb-stage-pattern-opacity', String(Number((cfg.bgPatternOpacity / 100).toFixed(2))));
  } else {
    root.style.setProperty('--bb-stage-pattern-image', 'none');
    root.style.setProperty('--bb-stage-pattern-opacity', '0');
  }

  // 5. RP Chat Typography Tokens (8 slots, zero underline)
  root.style.setProperty('--bb-chat-text-color', chatColors.text);
  root.style.setProperty('--bb-chat-quote-color', chatColors.quote);
  root.style.setProperty('--bb-quote-color', chatColors.quote);
  root.style.setProperty('--bb-chat-apostrophe-color', chatColors.apostrophe);
  root.style.setProperty('--bb-chat-italic-color', chatColors.italic);
  root.style.setProperty('--bb-thought-color', chatColors.italic);
  root.style.setProperty('--bb-chat-bold-color', chatColors.bold);
  root.style.setProperty('--bb-chat-code-text', chatColors.code.text);
  root.style.setProperty('--bb-chat-code-bg', hexToRgba(chatColors.code.bg, chatColors.code.bgAlpha));
  root.style.setProperty('--bb-chat-codeblock-text', chatColors.codeBlock.text);
  root.style.setProperty('--bb-chat-codeblock-bg', hexToRgba(chatColors.codeBlock.bg, chatColors.codeBlock.bgAlpha));
  root.style.setProperty('--bb-chat-details-text', chatColors.details.text);
  root.style.setProperty('--bb-chat-details-bg', hexToRgba(chatColors.details.bg, chatColors.details.bgAlpha));

  syncDocumentFonts(cfg);
  syncUserCustomCss(cfg);

  const metaThemeColor = document.querySelector('meta[name="theme-color"]');
  const themeBarHex = backdropDom.vars['--bb-stage-solid-bg'] || derived.slots?.bgDeepHex;
  if (metaThemeColor && themeBarHex) {
    metaThemeColor.setAttribute('content', themeBarHex);
  }

  if (typeof localStorage !== 'undefined') {
    try {
      const earlySnapshot = {
        themeMode: derived.themeMode,
        gpuMode: lowGpu ? 'low' : 'high',
        backdropImage: backdropDom.attrs['data-backdrop-image'],
        ambientLights: ambientDom.attrs['data-ambient-lights'],
        glassStage,
        themeColor: themeBarHex || '#111115',
        vars: {
          ...derived.vars,
          ...mesSurfaceDom.vars,
          ...tomeSurfaceDom.vars,
          '--bb-workspace-frame-bg': backdropDom.vars['--bb-workspace-frame-bg'],
          '--bb-workspace-frame-opacity': backdropDom.vars['--bb-workspace-frame-opacity'],
          '--bb-stage-solid-bg': stageValOrFallback(backdropDom.vars['--bb-stage-solid-bg'], derived.slots?.bgDeepHex),
          '--bb-font-scale': String(scaleFloat),
          '--bb-font-heading': `"${cfg.fontHeading}", Georgia, 'Times New Roman', serif`,
          '--bb-font-body': `"${cfg.fontBody}", Inter, system-ui, sans-serif`,
          '--bb-font-mono': `"${cfg.fontMono}", 'JetBrains Mono', Consolas, monospace`,
        },
      };
      localStorage.setItem(EARLY_THEME_VARS_CACHE_KEY, JSON.stringify(earlySnapshot));
    } catch {
      // Ignore storage quota errors
    }
  }

  return { derived, chatColors, backdropDom };
}

function stageValOrFallback(val, fallback) {
  return val || fallback || '#111115';
}

export function bootCachedCustomizationEarly() {
  if (typeof document === 'undefined') return;
  const cached = readCachedCustomization();
  const customPresets = readCachedCustomPresets();
  if (cached) {
    applyCustomizationToDom(cached, { customPresets });
  } else {
    applyCustomizationToDom(DEFAULT_CUSTOMIZATION_CONFIG, { customPresets });
  }
}

