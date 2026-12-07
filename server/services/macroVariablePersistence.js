import { readUserSettings, writeUserSettings, withUserSettingsLock } from './cardStore.js';
import { applyMacroVariableChanges, hasMacroVariableChanges } from '../../src/core/macros/macroState.js';

/** Persists only changed global keys, preserving unrelated settings and variable edits. */
export async function persistGlobalMacroVariables(changes) {
  if (!hasMacroVariableChanges(changes)) return;
  await withUserSettingsLock(async () => {
    const settings = readUserSettings();
    settings.extension_settings ||= {};
    settings.extension_settings.variables ||= {};
    settings.extension_settings.variables.global = applyMacroVariableChanges(
      settings.extension_settings.variables.global, changes,
    );
    await writeUserSettings(settings);
  });
}