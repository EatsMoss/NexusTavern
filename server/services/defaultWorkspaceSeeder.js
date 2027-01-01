import fs from 'node:fs';
import path from 'node:path';
import { randomUUID } from 'node:crypto';
import { DEFAULT_USER_DIR } from '../utils/paths.js';
import { readStoredJson } from '../utils/storedJson.js';
import { safeWriteFileAtomicSync } from '../utils/safeWriteFile.js';
import {
  DEFAULT_ASSISTANT_PRESET_NAME,
  DEFAULT_RP_PRESET_NAME,
  buildBaseAssistantPresetData,
  buildBaseRpPresetData,
} from '../defaults/defaultPresets.js';
import {
  DEFAULT_ASSISTANT_CARD_AVATAR,
  DEFAULT_RP_CARD_AVATAR,
  buildNexusAssistantCardPngBuffer,
  buildNexusHighCardPngBuffer,
  buildNexusHighCharacterMeta,
} from '../defaults/defaultCards.js';

const SEED_MARKER_FILENAME = 'clean-seed.json';

function countMatchingFilesSync(dirPath, extensions) {
  if (!fs.existsSync(dirPath)) return 0;
  const extSet = new Set(extensions.map((e) => e.toLowerCase()));
  const entries = fs.readdirSync(dirPath, { withFileTypes: true });
  let count = 0;
  for (const entry of entries) {
    if (!entry.isFile() || entry.name === '.gitkeep') continue;
    if (extSet.has(path.extname(entry.name).toLowerCase())) {
      count += 1;
    }
  }
  return count;
}

function readJsonOrFallback(filePath, fallback) {
  return readStoredJson(filePath, fallback);
}

function ensureTagIds(tagsList, tagNames) {
  const ids = [];
  for (const rawName of tagNames) {
    const existing = tagsList.find(
      (t) => String(t?.name || '').trim().toLowerCase() === rawName.toLowerCase(),
    );
    if (existing?.id) {
      ids.push(String(existing.id));
    } else {
      const id = randomUUID();
      tagsList.push({
        id,
        name: rawName,
        folder_type: 'NONE',
        filter_state: 'UNDEFINED',
        sort_order: tagsList.length,
        color: '',
        color2: '',
        create_date: Date.now(),
      });
      ids.push(id);
    }
  }
  return ids;
}

/**
 * Seeds default characters (`Nexus High`, `Nexus Assistant`), default presets
 * (`NexusTavern - Base RP`, `NexusTavern - Base Assistant`), active RP preset,
 * and `Nexus Assistant -> NexusTavern - Base Assistant` binding on a clean launch
 * when `characters/` and `OpenAI Settings/` are both empty.
 */
export function ensureCleanLaunchDefaults({ userDir = DEFAULT_USER_DIR } = {}) {
  const nexusDir = path.join(userDir, '.nexustavern');
  const charactersDir = path.join(userDir, 'characters');
  const openaiDir = path.join(userDir, 'OpenAI Settings');
  const markerPath = path.join(nexusDir, SEED_MARKER_FILENAME);
  // Validate existing mutable documents before creating any first-run resources.
  for (const filename of ['settings.json', '.nexustavern/presets-meta.json', '.nexustavern/session.json']) {
    readStoredJson(path.join(userDir, filename));
  }

  if (fs.existsSync(markerPath)) {
    return { seeded: false, reason: 'already-initialized' };
  }

  fs.mkdirSync(nexusDir, { recursive: true });
  fs.mkdirSync(charactersDir, { recursive: true });
  fs.mkdirSync(openaiDir, { recursive: true });

  const existingChars = countMatchingFilesSync(charactersDir, ['.png', '.json']);
  const existingPresets = countMatchingFilesSync(openaiDir, ['.json', '.settings']);

  if (existingChars > 0 || existingPresets > 0) {
    safeWriteFileAtomicSync(
      markerPath,
      JSON.stringify(
        {
          version: 1,
          seeded: false,
          existingLibrary: true,
          checkedAt: new Date().toISOString(),
        },
        null,
        2,
      ),
      'utf8',
    );
    return { seeded: false, reason: 'existing-library' };
  }

  const assistantCardPath = path.join(charactersDir, DEFAULT_ASSISTANT_CARD_AVATAR);
  const rpCardPath = path.join(charactersDir, DEFAULT_RP_CARD_AVATAR);
  safeWriteFileAtomicSync(assistantCardPath, buildNexusAssistantCardPngBuffer());
  safeWriteFileAtomicSync(rpCardPath, buildNexusHighCardPngBuffer());

  const nowSec = Date.now() / 1000;
  try {
    fs.utimesSync(assistantCardPath, nowSec - 2, nowSec - 2);
    fs.utimesSync(rpCardPath, nowSec, nowSec);
  } catch {
    // Ignore filesystem utimes restrictions
  }

  safeWriteFileAtomicSync(
    path.join(openaiDir, `${DEFAULT_ASSISTANT_PRESET_NAME}.json`),
    JSON.stringify(buildBaseAssistantPresetData(), null, 2),
    'utf8',
  );
  safeWriteFileAtomicSync(
    path.join(openaiDir, `${DEFAULT_RP_PRESET_NAME}.json`),
    JSON.stringify(buildBaseRpPresetData(), null, 2),
    'utf8',
  );

  const settingsPath = path.join(userDir, 'settings.json');
  const settings = readJsonOrFallback(settingsPath, {
    username: 'User',
    user_avatar: 'user-default.png',
    active_character: DEFAULT_RP_CARD_AVATAR,
    tags: [],
    tag_map: {},
    power_user: {
      personas: {},
      persona_descriptions: {},
      default_persona: null,
    },
    extension_settings: {},
  });

  settings.main_api = settings.main_api || 'openai';
  if (!settings.oai_settings || typeof settings.oai_settings !== 'object') {
    settings.oai_settings = {};
  }
  settings.oai_settings.preset_settings_openai = DEFAULT_RP_PRESET_NAME;

  if (!Array.isArray(settings.tags)) settings.tags = [];
  if (!settings.tag_map || typeof settings.tag_map !== 'object') settings.tag_map = {};
  settings.tag_map[DEFAULT_ASSISTANT_CARD_AVATAR] = ensureTagIds(settings.tags, ['Assistant']);
  settings.tag_map[DEFAULT_RP_CARD_AVATAR] = ensureTagIds(settings.tags, [
    'Roleplay',
    'Fantasy',
    'Academy',
  ]);
  safeWriteFileAtomicSync(settingsPath, JSON.stringify(settings, null, 2), 'utf8');

  const nexusCharactersDir = path.join(nexusDir, 'characters');
  fs.mkdirSync(nexusCharactersDir, { recursive: true });
  safeWriteFileAtomicSync(
    path.join(nexusCharactersDir, `${DEFAULT_RP_CARD_AVATAR}.json`),
    JSON.stringify(buildNexusHighCharacterMeta(), null, 2),
    'utf8',
  );

  const presetsMetaPath = path.join(nexusDir, 'presets-meta.json');
  const presetsMeta = readJsonOrFallback(presetsMetaPath, { version: 1, categories: {} });
  if (!presetsMeta.categories || typeof presetsMeta.categories !== 'object') {
    presetsMeta.categories = {};
  }
  const prevOpenaiMeta = presetsMeta.categories.openai || {};
  presetsMeta.categories.openai = {
    starred: Array.isArray(prevOpenaiMeta.starred) ? prevOpenaiMeta.starred : [],
    folders: Array.isArray(prevOpenaiMeta.folders) ? prevOpenaiMeta.folders : [],
    presetFolders:
      prevOpenaiMeta.presetFolders && typeof prevOpenaiMeta.presetFolders === 'object'
        ? prevOpenaiMeta.presetFolders
        : {},
    characterBindings: {
      ...(prevOpenaiMeta.characterBindings || {}),
      [DEFAULT_ASSISTANT_CARD_AVATAR]: DEFAULT_ASSISTANT_PRESET_NAME,
    },
  };
  safeWriteFileAtomicSync(presetsMetaPath, JSON.stringify(presetsMeta, null, 2), 'utf8');

  const sessionPath = path.join(nexusDir, 'session.json');
  const session = readJsonOrFallback(sessionPath, {
    version: 3,
    lastChat: null,
    lastChats: {},
    uiState: null,
    presetDraft: null,
    presetDraftUpdatedAtMs: 0,
    preAutoSwitchPresets: { openai: '', textgen: '' },
    onboardingDismissed: false,
    updatedAt: new Date().toISOString(),
  });
  if (!session.lastChat) {
    session.lastChat = {
      avatar: DEFAULT_RP_CARD_AVATAR,
      file: '',
      updatedAtMs: Date.now(),
    };
  }
  safeWriteFileAtomicSync(sessionPath, JSON.stringify(session, null, 2), 'utf8');

  safeWriteFileAtomicSync(
    markerPath,
    JSON.stringify({ version: 1, seeded: true, seededAt: new Date().toISOString() }, null, 2),
    'utf8',
  );

  return {
    seeded: true,
    cards: [DEFAULT_RP_CARD_AVATAR, DEFAULT_ASSISTANT_CARD_AVATAR],
    presets: [DEFAULT_RP_PRESET_NAME, DEFAULT_ASSISTANT_PRESET_NAME],
    activePreset: DEFAULT_RP_PRESET_NAME,
    boundAssistantPreset: DEFAULT_ASSISTANT_PRESET_NAME,
  };
}
