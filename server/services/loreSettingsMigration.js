import { DEFAULT_LORE_RETRIEVAL_SETTINGS, normalizeLoreRetrievalSettings } from '../../src/core/lore/retrievalSettings.js';
import { readUserSettings, writeUserSettings, withUserSettingsLock } from './userSettingsStore.js';
import { recordConsoleLog } from './consoleLogger.js';

export const CURRENT_LORE_SETTINGS_VERSION = 2;

/**
 * One-time migration on server startup: resets legacy/tweaked lore retrieval tuning &
 * budget caps to the new recommended Lore Retention defaults while preserving the user's
 * API connections (router/embeddings), book bindings, and scan preferences.
 */
export async function migrateLoreRetrievalSettings() {
  return withUserSettingsLock(async () => {
    const settings = readUserSettings();
    const existingRetrieval =
      settings?.world_info?.retrieval && typeof settings.world_info.retrieval === 'object'
        ? settings.world_info.retrieval
        : {};
    const currentVersion = Number(existingRetrieval.settingsVersion || 0);
    if (currentVersion >= CURRENT_LORE_SETTINGS_VERSION) {
      return { migrated: false, version: currentVersion };
    }

    const normalizedOld = normalizeLoreRetrievalSettings(existingRetrieval);
    const recommended = normalizeLoreRetrievalSettings({
      ...DEFAULT_LORE_RETRIEVAL_SETTINGS,
      router: normalizedOld.router,
      embeddings: {
        ...normalizedOld.embeddings,
        minScore: DEFAULT_LORE_RETRIEVAL_SETTINGS.embeddings.minScore,
      },
    });

    if (!settings.world_info || typeof settings.world_info !== 'object') {
      settings.world_info = {};
    }
    settings.world_info.retrieval = {
      ...recommended,
      settingsVersion: CURRENT_LORE_SETTINGS_VERSION,
    };
    // Clear legacy global hard cap so old tight caps (e.g. 2000 tok) do not override the
    // new retention budget on update.
    settings.world_info_budget_cap = 0;

    await writeUserSettings(settings);
    recordConsoleLog({
      category: 'system',
      level: 'info',
      scope: 'LoreRetrieval',
      title: 'Applied recommended lorebook retrieval defaults',
      summary: `Migrated lore settings to v${CURRENT_LORE_SETTINGS_VERSION} (50% retention, 12k floor, 35% constant reserve).`,
      silentTerminal: true,
    });
    return { migrated: true, version: CURRENT_LORE_SETTINGS_VERSION };
  });
}
