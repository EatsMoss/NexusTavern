import { readUserSettings, writeUserSettings, withUserSettingsLock } from './cardStore.js';
import { readStoredJson } from '../utils/storedJson.js';
import { NEXUSTAVERN_SESSION_FILE } from '../utils/paths.js';
import { normalizeGenerationSettings, pickGenerationSettings } from '../../src/core/presets/generationSettings.js';

export function resolveGlobalGenerationSettings(settings, preset) {
  if (settings.nexustavern_generation_settings) return normalizeGenerationSettings(settings.nexustavern_generation_settings);
  const draft = readStoredJson(NEXUSTAVERN_SESSION_FILE, () => ({}))?.presetDraft;
  const draftData = draft?.category === 'openai' && draft.presetName === preset?.name ? draft.data : {};
  // Preserve the effective current preset + unsaved draft once, not imported defaults.
  return normalizeGenerationSettings({ ...settings.oai_settings, ...preset?.data, ...draftData });
}

export async function initializeGlobalGenerationSettings(preset) {
  return withUserSettingsLock(async () => {
    const settings = readUserSettings();
    if (!settings.nexustavern_generation_settings) {
      settings.nexustavern_generation_settings = resolveGlobalGenerationSettings(settings, preset);
      await writeUserSettings(settings);
    }
    return normalizeGenerationSettings(settings.nexustavern_generation_settings);
  });
}

export async function patchGlobalGenerationSettings(patch, preset) {
  if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw new Error('Generation settings must be an object');
  const picked = pickGenerationSettings(patch);
  if (Object.keys(picked).length !== Object.keys(patch).length) throw new Error('Unknown generation setting');
  for (const [key, value] of Object.entries(picked)) {
    if (typeof value !== 'string' && typeof value !== 'boolean' && !(typeof value === 'number' && Number.isFinite(value))) {
      throw new Error(`Invalid generation setting: ${key}`);
    }
  }
  return withUserSettingsLock(async () => {
    const settings = readUserSettings();
    settings.nexustavern_generation_settings = normalizeGenerationSettings({
      ...resolveGlobalGenerationSettings(settings, preset), ...picked,
    });
    await writeUserSettings(settings);
    return settings.nexustavern_generation_settings;
  });
}