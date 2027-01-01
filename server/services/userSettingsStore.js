import fs from 'node:fs';
import { safeWriteFileAtomic as writeFileAtomic } from '../utils/safeWriteFile.js';
import { readStoredJson } from '../utils/storedJson.js';
import { withFileMutation } from '../utils/fileMutation.js';
import { SETTINGS_FILE_PATH } from './cardPaths.js';

/** Shared settings read-modify-write uses the canonical H2 file mutation lock. */
function withUserSettingsLock(task) {
  return withFileMutation(SETTINGS_FILE_PATH, task);
}

function readUserSettings() {
  if (!fs.existsSync(SETTINGS_FILE_PATH)) {
    return {
      username: 'User',
      user_avatar: 'user-default.png',
      active_character: null,
      tags: [],
      tag_map: {},
      power_user: {
        personas: {},
        persona_descriptions: {},
        default_persona: null,
      },
      extension_settings: {},
    };
  }
  return readStoredJson(SETTINGS_FILE_PATH);
}

async function writeUserSettings(settings) {
  await writeFileAtomic(
    SETTINGS_FILE_PATH,
    JSON.stringify(settings, null, 2),
    'utf8',
  );
  return settings;
}

async function syncTagNamesToAvatar(avatarFilename, tagNames = []) {
  const cleanNames = Array.from(
    new Set(
      (Array.isArray(tagNames) ? tagNames : [])
        .map((t) => String(t || '').trim())
        .filter(Boolean),
    ),
  );
  if (cleanNames.length === 0) return [];

  return withUserSettingsLock(async () => {
    const settings = readUserSettings();
    if (!Array.isArray(settings.tags)) settings.tags = [];
    if (!settings.tag_map || typeof settings.tag_map !== 'object') {
      settings.tag_map = {};
    }

    const assignedSet = new Set(
      Array.isArray(settings.tag_map[avatarFilename])
        ? settings.tag_map[avatarFilename].map(String)
        : [],
    );

    for (const tagName of cleanNames) {
      let existing = settings.tags.find(
        (t) => String(t?.name || '').toLowerCase() === tagName.toLowerCase(),
      );
      if (!existing) {
        existing = {
          id: `${Date.now()}_${Math.random().toString(36).slice(2, 6)}`,
          name: tagName,
          folder_type: 'NONE',
        };
        settings.tags.push(existing);
      }
      assignedSet.add(String(existing.id));
    }

    settings.tag_map[avatarFilename] = Array.from(assignedSet);
    await writeUserSettings(settings);
    return settings.tag_map[avatarFilename];
  });
}

export { withUserSettingsLock, readUserSettings, writeUserSettings, syncTagNamesToAvatar };
