import fs from 'node:fs';
import path from 'node:path';
import { safeWriteFileAtomic as writeFileAtomic } from '../utils/safeWriteFile.js';
import { DEFAULT_USER_DIR } from '../utils/paths.js';
import { readStoredJson, StoredDataError } from '../utils/storedJson.js';
import { withFileMutation } from '../utils/fileMutation.js';
import {
  readUserSettings,
  writeUserSettings,
  withUserSettingsLock,
  getFullCharacterCard,
  saveCharacterCard,
  CHARACTERS_DIR,
} from './cardStore.js';
import {
  getPresetByName,
  savePresetByName,
  getConnectionAndPresetSettings,
  resolvePresetFilePath,
} from './presetStore.js';
import { normalizeRegexScript } from '../../src/core/regex/regexEngine.js';
import { normalizeRegexBinding, resolveBoundRegexScripts, toggleRegexBinding } from '../../src/core/regex/regexBindings.js';

export const REGEX_META_FILE = path.join(DEFAULT_USER_DIR, '.nexustavern', 'regex-meta.json');

function withRegexMetaLock(task) {
  return withFileMutation(REGEX_META_FILE, task);
}

export function readRegexMeta() {
  if (!fs.existsSync(REGEX_META_FILE)) {
    return { scopes: {} };
  }
  const parsed = readStoredJson(REGEX_META_FILE);
  if (Number(parsed.version) > 2) throw new StoredDataError('unsupported regex metadata version');
  return { ...parsed, scopes: parsed.scopes || {} };
}

export async function writeRegexMeta(meta) {
  const dir = path.dirname(REGEX_META_FILE);
  if (!fs.existsSync(dir)) {
    fs.mkdirSync(dir, { recursive: true });
  }
  await writeFileAtomic(REGEX_META_FILE, JSON.stringify(meta, null, 2), 'utf8');
  return meta;
}

function sanitizeScriptArray(rawList) {
  if (!Array.isArray(rawList)) return [];
  return rawList
    .filter((item) => item && typeof item === 'object')
    .map((item) => ({ ...item, ...normalizeRegexScript(item) }));
}

export function readGlobalRegexFromSettings(settingsObj = null) {
  const settings = settingsObj || readUserSettings();
  const ext = settings?.extension_settings || {};
  const masterEnabled = ext.regex_enabled !== false;
  const globalScripts = sanitizeScriptArray(ext.regex);
  return { masterEnabled, globalScripts };
}

export function readCardRegexScripts(cardOrAvatar) {
  if (!cardOrAvatar) return [];
  const card =
    typeof cardOrAvatar === 'string'
      ? getFullCharacterCard(cardOrAvatar)
      : cardOrAvatar;
  if (!card) return [];
  return sanitizeScriptArray(card?.extensions?.regex_scripts);
}

export function readPresetRegexScripts(presetNameOrData) {
  if (!presetNameOrData) return [];
  if (typeof presetNameOrData === 'object') {
    const dataObj = presetNameOrData.data || presetNameOrData;
    return sanitizeScriptArray(dataObj?.extensions?.regex_scripts);
  }
  const presetDoc = getPresetByName('openai', presetNameOrData);
  return sanitizeScriptArray(presetDoc?.data?.extensions?.regex_scripts);
}

export function resolveActiveRegexScriptsServer({
  card = null,
  cardAvatar = '',
  extraCardAvatars = [],
  presetName = '',
  settings = null,
} = {}) {
  const resolvedSettings = settings || readUserSettings();
  const { masterEnabled, globalScripts } = readGlobalRegexFromSettings(resolvedSettings);
  if (!masterEnabled) return [];

  return resolveBoundRegexScripts(globalScripts, readRegexMeta().bindings, {
    cardAvatar: cardAvatar || card?.avatar || '',
    cardAvatars: Array.isArray(extraCardAvatars) ? extraCardAvatars : [],
    presetName: presetName || getConnectionAndPresetSettings()?.activePresets?.openai || 'Default',
  });
}

export function getRegexWorkspaceState({ cardAvatar = '', presetName = '' } = {}) {
  const settings = readUserSettings();
  const { masterEnabled, globalScripts } = readGlobalRegexFromSettings(settings);
  const effectivePresetName =
    presetName || getConnectionAndPresetSettings()?.activePresets?.openai || 'Default';

  const meta = readRegexMeta();

  return {
    masterEnabled,
    activeCardAvatar: cardAvatar || '',
    activePresetName: effectivePresetName,
    globalScripts,
    bindings: meta.bindings || {},
    foldersMeta: { global: meta.scopes?.global || { folders: [], assignments: {} } },
  };
}

export async function saveGlobalRegexScripts(scripts = [], { masterEnabled } = {}) {
  const normalized = sanitizeScriptArray(scripts);
  await withUserSettingsLock(async () => {
    const settings = readUserSettings();
    if (!settings.extension_settings || typeof settings.extension_settings !== 'object') {
      settings.extension_settings = {};
    }
    settings.extension_settings.regex = normalized;
    if (typeof masterEnabled === 'boolean') {
      settings.extension_settings.regex_enabled = masterEnabled;
    }
    await writeUserSettings(settings);
  });
  return normalized;
}

export async function setGlobalRegexMasterEnabled(masterEnabled) {
  const nextVal = Boolean(masterEnabled);
  await withUserSettingsLock(async () => {
    const settings = readUserSettings();
    if (!settings.extension_settings || typeof settings.extension_settings !== 'object') {
      settings.extension_settings = {};
    }
    settings.extension_settings.regex_enabled = nextVal;
    await writeUserSettings(settings);
  });
  return nextVal;
}

export async function saveCardRegexScripts(cardAvatar, scripts = []) {
  return withFileMutation(path.join(CHARACTERS_DIR, path.basename(String(cardAvatar || ''))), async () => {
  if (!cardAvatar) {
    throw new Error('Active character card is required to save card-scoped regex scripts');
  }
  const current = getFullCharacterCard(cardAvatar);
  if (!current) {
    throw new Error(`Character card not found: ${cardAvatar}`);
  }
  const normalized = sanitizeScriptArray(scripts);
  const updatedCard = await saveCharacterCard(cardAvatar, {
    extensions: {
      ...(current.extensions || {}),
      regex_scripts: normalized,
    },
  });
  return {
    scripts: normalized,
    card: updatedCard,
  };
  });
}

export async function savePresetRegexScripts(presetName, scripts = []) {
  const targetName =
    presetName || getConnectionAndPresetSettings()?.activePresets?.openai || '';
  if (!targetName) {
    throw new Error('Active Chat Completion preset is required to save preset-scoped regex scripts');
  }
  return withFileMutation(resolvePresetFilePath('openai', targetName), async () => {
  const existing = getPresetByName('openai', targetName);
  const existingExt = existing?.data?.extensions || {};
  const normalized = sanitizeScriptArray(scripts);

  const savedPreset = await savePresetByName('openai', targetName, {
    data: {
      extensions: {
        ...existingExt,
        regex_scripts: normalized,
      },
    },
  });
  return {
    scripts: normalized,
    preset: savedPreset,
  };
  });
}

export async function saveScopeFoldersMeta(scopeKey, { folders = [], assignments = {} } = {}) {
  const cleanKey = String(scopeKey || 'global').trim() || 'global';
  const cleanFolders = Array.isArray(folders)
    ? folders
        .filter((f) => f && typeof f === 'object' && f.id && f.name)
        .map((f) => ({
          id: String(f.id),
          name: String(f.name).trim(),
        }))
    : [];

  const validFolderIds = new Set(cleanFolders.map((f) => f.id));
  const cleanAssignments = {};
  if (assignments && typeof assignments === 'object') {
    for (const [scriptId, folderId] of Object.entries(assignments)) {
      if (scriptId && folderId && validFolderIds.has(String(folderId))) {
        cleanAssignments[String(scriptId)] = String(folderId);
      }
    }
  }

  return withRegexMetaLock(async () => {
    const meta = readRegexMeta();
    if (!meta.scopes || typeof meta.scopes !== 'object') {
      meta.scopes = {};
    }
    meta.scopes[cleanKey] = {
      folders: cleanFolders,
      assignments: cleanAssignments,
    };
    await writeRegexMeta(meta);
    return meta.scopes;
  });
}

export async function toggleStoredRegexBinding(scriptId, type, target) {
  if (type !== 'characters' && type !== 'presets') throw new Error('Unknown Regex binding type');
  if (!readGlobalRegexFromSettings().globalScripts.some((script) => script.id === scriptId)) {
    throw new Error('Regex rule not found');
  }
  if (type === 'characters' && !getFullCharacterCard(target)) throw new Error('Character not found');
  if (type === 'presets' && !getPresetByName('openai', target)) throw new Error('Preset not found');
  return withRegexMetaLock(async () => {
    const meta = readRegexMeta();
    meta.bindings = { ...meta.bindings, [scriptId]: normalizeRegexBinding(
      toggleRegexBinding(meta.bindings?.[scriptId], type, target),
    ) };
    await writeRegexMeta(meta);
    return meta.bindings;
  });
}

