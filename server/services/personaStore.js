import fs from 'node:fs';
import path from 'node:path';
import { safeWriteFileAtomic as writeFileAtomic } from '../utils/safeWriteFile.js';
import { backupFileSync } from '../utils/fileBackup.js';
import { isPngBuffer } from './pngCardCodec.js';
import { ensureThumbnailFile, invalidateThumbnailCache } from './thumbnails.js';
import { USER_AVATARS_DIR } from './cardPaths.js';
import { readUserSettings, withUserSettingsLock, writeUserSettings } from './userSettingsStore.js';

/** Persona and avatar operations serialize updates through the shared settings store. */
async function listPersonas() {
  const settings = readUserSettings();
  const personasMap = settings?.power_user?.personas || {};
  const descMap = settings?.power_user?.persona_descriptions || {};
  const activeAvatar = settings?.user_avatar || 'user-default.png';

  const filesOnDisk = fs.existsSync(USER_AVATARS_DIR)
    ? fs
        .readdirSync(USER_AVATARS_DIR, { withFileTypes: true })
        .filter((e) => e.isFile() && /\.(png|jpg|jpeg|webp)$/i.test(e.name))
        .map((e) => e.name)
    : [];

  const allKeys = Array.from(
    new Set([...Object.keys(personasMap), ...filesOnDisk]),
  );

  const personas = [];
  for (const avatar of allKeys) {
    const fullPath = path.join(USER_AVATARS_DIR, avatar);
    const exists = fs.existsSync(fullPath);
    let mtimeStamp = 0;
    if (exists) {
      try {
        mtimeStamp = Math.trunc(fs.statSync(fullPath).mtimeMs);
      } catch {
        mtimeStamp = 0;
      }
      if (avatar.toLowerCase().endsWith('.png')) {
        await ensureThumbnailFile('persona', avatar);
      }
    }

    const meta = descMap[avatar] || {};
    const displayName =
      personasMap[avatar] || avatar.replace(/\.(png|jpg|jpeg|webp)$/i, '');
    const verSuffix = mtimeStamp ? `?v=${mtimeStamp}` : '';

    personas.push({
      avatar,
      name: displayName,
      description: String(meta.description || ''),
      title: String(meta.title || ''),
      lorebook: String(meta.lorebook || ''),
      connections: Array.isArray(meta.connections) ? meta.connections : [],
      isActive: avatar === activeAvatar,
      existsOnDisk: exists,
      thumbnailUrl: exists
        ? `/api/thumbnails/persona/${encodeURIComponent(avatar)}${verSuffix}`
        : null,
      avatarUrl: exists
        ? `/user-data/User%20Avatars/${encodeURIComponent(avatar)}${verSuffix}`
        : null,
    });
  }

  return {
    activePersonaAvatar: activeAvatar,
    personas,
  };
}

function buildUniquePersonaAvatarFilename(rawName = 'persona', ext = '.png') {
  fs.mkdirSync(USER_AVATARS_DIR, { recursive: true });
  const safeStem =
    String(rawName || 'persona')
      .replace(/[<>:"/\\|?*\x00-\x1f]/g, '_')
      .trim()
      .slice(0, 48) || 'persona';
  const cleanExt = ext.startsWith('.') ? ext.toLowerCase() : `.${ext.toLowerCase()}`;
  let candidate = `${Date.now()}-${safeStem}${cleanExt}`;
  let suffix = 1;
  while (fs.existsSync(path.join(USER_AVATARS_DIR, candidate))) {
    candidate = `${Date.now()}-${safeStem}-${suffix}${cleanExt}`;
    suffix += 1;
  }
  return candidate;
}

function removePersonaThumbnailIfExists(avatarFilename) {
  invalidateThumbnailCache('persona', avatarFilename);
}

async function createPersona({
  name = 'New Persona',
  title = '',
  description = '',
  imageBase64 = '',
  connections = [],
  setAsActive = true,
} = {}) {
  const trimmedName = String(name || '').trim() || 'New Persona';
  return withUserSettingsLock(async () => {
  const avatar = buildUniquePersonaAvatarFilename(trimmedName, '.png');
  const fullPath = path.join(USER_AVATARS_DIR, avatar);

  if (imageBase64) {
    const cleanBase64 = String(imageBase64).replace(/^data:[^,]+,/, '');
    const buf = Buffer.from(cleanBase64, 'base64');
    await writeFileAtomic(fullPath, buf);
    if (isPngBuffer(buf)) {
      await ensureThumbnailFile('persona', avatar);
    }
  }

  const res = await savePersona(avatar, {
    name: trimmedName,
    title: String(title || '').trim(),
    description: String(description || ''),
    connections: Array.isArray(connections) ? connections : [],
    setAsActive: Boolean(setAsActive),
  });

  return {
    createdPersonaAvatar: avatar,
    ...res,
  };
  });
}

async function uploadPersonaAvatar(avatarFilename, { imageBase64 } = {}) {
  const safeName = path.basename(String(avatarFilename || ''));
  if (!safeName) {
    throw new Error('Missing persona avatar filename');
  }
  const cleanBase64 = String(imageBase64 || '').replace(/^data:[^,]+,/, '');
  if (!cleanBase64) {
    throw new Error('Missing imageBase64 payload');
  }

  fs.mkdirSync(USER_AVATARS_DIR, { recursive: true });
  const buf = Buffer.from(cleanBase64, 'base64');
  const fullPath = path.join(USER_AVATARS_DIR, safeName);
  await writeFileAtomic(fullPath, buf);
  removePersonaThumbnailIfExists(safeName);
  if (isPngBuffer(buf) && safeName.toLowerCase().endsWith('.png')) {
    await ensureThumbnailFile('persona', safeName);
  }

  return listPersonas();
}

async function duplicatePersona(avatarFilename) {
  return withUserSettingsLock(async () => {
  const safeSource = path.basename(String(avatarFilename || ''));
  if (!safeSource) {
    throw new Error('Missing source persona avatar');
  }

  const settings = readUserSettings();
  const personasMap = settings?.power_user?.personas || {};
  const descMap = settings?.power_user?.persona_descriptions || {};
  const sourceName =
    personasMap[safeSource] || safeSource.replace(/\.(png|jpg|jpeg|webp)$/i, '');
  const sourceMeta = descMap[safeSource] || {};

  const ext = path.extname(safeSource) || '.png';
  const newAvatar = buildUniquePersonaAvatarFilename(`${sourceName}-copy`, ext);
  const srcPath = path.join(USER_AVATARS_DIR, safeSource);
  const dstPath = path.join(USER_AVATARS_DIR, newAvatar);

  if (fs.existsSync(srcPath)) {
    await writeFileAtomic(dstPath, fs.readFileSync(srcPath));
    if (newAvatar.toLowerCase().endsWith('.png')) {
      await ensureThumbnailFile('persona', newAvatar);
    }
  }

  const res = await savePersona(newAvatar, {
    name: `${sourceName} (Copy)`,
    title: String(sourceMeta.title || ''),
    description: String(sourceMeta.description || ''),
    lorebook: String(sourceMeta.lorebook || ''),
    connections: [],
    setAsActive: false,
  });

  return {
    createdPersonaAvatar: newAvatar,
    ...res,
  };
  });
}

async function deletePersona(avatarFilename) {
  const safeName = path.basename(String(avatarFilename || ''));
  if (!safeName) {
    throw new Error('Missing persona avatar filename');
  }

  return withUserSettingsLock(async () => {
    const current = await listPersonas();
    if (current.personas.length <= 1) {
      throw new Error('Cannot delete the only remaining persona');
    }

    const settings = readUserSettings();
    if (settings?.power_user?.personas) {
      delete settings.power_user.personas[safeName];
    }
    if (settings?.power_user?.persona_descriptions) {
      delete settings.power_user.persona_descriptions[safeName];
    }
    if (settings?.power_user?.default_persona === safeName) {
      settings.power_user.default_persona = null;
    }

    const fullPath = path.join(USER_AVATARS_DIR, safeName);
    if (fs.existsSync(fullPath)) {
      backupFileSync(fullPath, { force: true });
    }

    if (settings.user_avatar === safeName) {
      const remaining = current.personas.find((p) => p.avatar !== safeName);
      settings.user_avatar = remaining?.avatar || 'user-default.png';
    }

    await writeUserSettings(settings);
    if (fs.existsSync(fullPath)) fs.rmSync(fullPath, { force: true });
    removePersonaThumbnailIfExists(safeName);
    return listPersonas();
  });
}

async function savePersona(avatarFilename, updates = {}) {
  const safeName = path.basename(avatarFilename);
  return withUserSettingsLock(async () => {
    const settings = readUserSettings();

    if (!settings.power_user) {
      settings.power_user = {};
    }
    if (!settings.power_user.personas) {
      settings.power_user.personas = {};
    }
    if (!settings.power_user.persona_descriptions) {
      settings.power_user.persona_descriptions = {};
    }

    if (typeof updates.name === 'string' && updates.name.trim()) {
      settings.power_user.personas[safeName] = updates.name.trim();
    }

    const prevMeta = settings.power_user.persona_descriptions[safeName] || {};
    settings.power_user.persona_descriptions[safeName] = {
      ...prevMeta,
      position: 0,
      description:
        updates.description !== undefined
          ? String(updates.description)
          : String(prevMeta.description || ''),
      title:
        updates.title !== undefined
          ? String(updates.title)
          : String(prevMeta.title || ''),
      connections: Array.isArray(updates.connections)
        ? updates.connections
        : Array.isArray(prevMeta.connections)
          ? prevMeta.connections
          : [],
      lorebook:
        updates.lorebook !== undefined
          ? String(updates.lorebook || '').trim()
          : String(prevMeta.lorebook || '').trim(),
    };

    if (updates.setAsActive) {
      settings.user_avatar = safeName;
    }

    await writeUserSettings(settings);
    return listPersonas();
  });
}

async function selectActivePersona(avatarFilename) {
  const safeName = path.basename(avatarFilename);
  return withUserSettingsLock(async () => {
    const settings = readUserSettings();
    settings.user_avatar = safeName;
    await writeUserSettings(settings);
    return listPersonas();
  });
}

export { listPersonas, createPersona, uploadPersonaAvatar, duplicatePersona, deletePersona, savePersona, selectActivePersona };
