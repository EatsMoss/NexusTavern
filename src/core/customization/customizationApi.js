import { apiFetchJson } from '@core/api/apiClient.js';
import { normalizeCustomizationConfig } from './customizationDefaults.js';

const CUSTOMIZATION_CACHE_KEY = 'nexustavern_customization_v1';
const CUSTOM_PRESETS_CACHE_KEY = 'nexustavern_custom_theme_presets_v1';
const BACKGROUNDS_CACHE_KEY = 'nexustavern_backgrounds_list_v1';

export function readCachedCustomization() {
  if (typeof localStorage === 'undefined') return null;
  try {
    const raw = localStorage.getItem(CUSTOMIZATION_CACHE_KEY);
    if (!raw) return null;
    return normalizeCustomizationConfig(JSON.parse(raw));
  } catch {
    return null;
  }
}

export function writeCachedCustomization(config) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CUSTOMIZATION_CACHE_KEY, JSON.stringify(config));
  } catch {
    // Ignore storage quota errors
  }
}

export function readCachedCustomPresets() {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(CUSTOM_PRESETS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeCachedCustomPresets(presets = []) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(CUSTOM_PRESETS_CACHE_KEY, JSON.stringify(presets));
  } catch {
    // Ignore storage quota errors
  }
}

export function readCachedBackgrounds() {
  if (typeof localStorage === 'undefined') return [];
  try {
    const raw = localStorage.getItem(BACKGROUNDS_CACHE_KEY);
    if (!raw) return [];
    const parsed = JSON.parse(raw);
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

export function writeCachedBackgrounds(backgrounds = []) {
  if (typeof localStorage === 'undefined') return;
  try {
    localStorage.setItem(BACKGROUNDS_CACHE_KEY, JSON.stringify(backgrounds));
  } catch {
    // Ignore storage quota errors
  }
}

export async function fetchCustomizationBundle() {
  return apiFetchJson('/api/customization');
}

export async function saveCustomizationConfig(config) {
  return apiFetchJson('/api/customization', {
    method: 'PUT',
    body: { config },
  });
}

export async function saveUserThemePreset(preset) {
  return apiFetchJson('/api/customization/presets', {
    method: 'POST',
    body: { preset },
  });
}

export async function deleteUserThemePreset(presetId) {
  return apiFetchJson(`/api/customization/presets/${encodeURIComponent(presetId)}`, {
    method: 'DELETE',
  });
}

export async function uploadCustomFontFile({ fileName, dataUrl, family }) {
  return apiFetchJson('/api/customization/fonts', {
    method: 'POST',
    body: { fileName, dataUrl, family },
  });
}

export async function deleteCustomFontFile(fontId) {
  return apiFetchJson(`/api/customization/fonts/${encodeURIComponent(fontId)}`, {
    method: 'DELETE',
  });
}

export async function fetchBackgroundsList() {
  return apiFetchJson('/api/customization/backgrounds');
}

export async function uploadBackgroundFiles(items = []) {
  return apiFetchJson('/api/customization/backgrounds', {
    method: 'POST',
    body: { items },
  });
}

export async function renameBackgroundFileApi(fileName, newName) {
  return apiFetchJson(`/api/customization/backgrounds/${encodeURIComponent(fileName)}`, {
    method: 'PATCH',
    body: { newName },
  });
}

export async function deleteBackgroundFileApi(fileName) {
  return apiFetchJson(`/api/customization/backgrounds/${encodeURIComponent(fileName)}`, {
    method: 'DELETE',
  });
}

export async function importCustomizationBackup({ config, customPresets = [] }) {
  return apiFetchJson('/api/customization/backup/import', {
    method: 'POST',
    body: { config, customPresets },
  });
}

export function downloadCustomizationJsonFile(fileName, dataObj) {
  if (typeof document === 'undefined' || typeof Blob === 'undefined') return;
  const blob = new Blob([JSON.stringify(dataObj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

