import { DEFAULT_CUSTOMIZATION_CONFIG } from './customizationDefaults.js';

/** Resolve independent wallpaper, pattern and plain-stage surface settings. */
export function resolveWorkspaceSurfaceSettings(config, {
  backdropMode = config?.backdropMode,
  imageMode = backdropMode === 'image',
} = {}) {
  const patternMode = backdropMode === 'jrpg-pattern';
  const frameKey = imageMode ? 'imageWorkspaceFrameOpacity'
    : patternMode ? 'patternWorkspaceFrameOpacity' : 'workspaceFrameOpacity';
  const windowKey = imageMode ? 'imageWindowOpacity'
    : patternMode ? 'patternWindowOpacity' : 'tomeSurfaceOpacity';
  const windowOpacity = config?.[windowKey] ?? DEFAULT_CUSTOMIZATION_CONFIG[windowKey];
  const separateChatOpacity = config?.separateChatWindowOpacity === true;
  return {
    imageMode,
    patternMode,
    frameKey,
    windowKey,
    frameOpacity: config?.[frameKey] ?? DEFAULT_CUSTOMIZATION_CONFIG[frameKey],
    windowOpacity,
    separateChatOpacity,
    chatOpacity: separateChatOpacity
      ? config?.chatWindowOpacity ?? DEFAULT_CUSTOMIZATION_CONFIG.chatWindowOpacity
      : windowOpacity,
    defaultFrameOpacity: DEFAULT_CUSTOMIZATION_CONFIG[frameKey],
    defaultWindowOpacity: DEFAULT_CUSTOMIZATION_CONFIG[windowKey],
  };
}

/** Restore only opaque fills when a decorative backdrop is explicitly selected. */
export function restoreOpaqueBackdropSurfaces(config, patch) {
  if (!['image', 'jrpg-pattern'].includes(patch?.backdropMode)) return config;
  const surfaces = resolveWorkspaceSurfaceSettings(config);
  const defaults = {};
  if (surfaces.frameOpacity === 100) defaults[surfaces.frameKey] = surfaces.defaultFrameOpacity;
  if (surfaces.windowOpacity === 100) defaults[surfaces.windowKey] = surfaces.defaultWindowOpacity;
  if (surfaces.separateChatOpacity && config.chatWindowOpacity === 100) {
    defaults.chatWindowOpacity = DEFAULT_CUSTOMIZATION_CONFIG.chatWindowOpacity;
  }
  return { ...config, ...defaults };
}