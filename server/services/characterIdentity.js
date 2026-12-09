import path from 'node:path';

/** Native card bindings accept the avatar filename or its storage stem, never a display name. */
export function matchesCharacterStorageName(value, avatarFilename) {
  const avatar = path.basename(String(avatarFilename || ''));
  if (!avatar || typeof value !== 'string') return false;
  return value === avatar || value === avatar.replace(/\.(png|json)$/i, '');
}

export function findCharacterLoreBinding(charLore, avatarFilename) {
  if (!Array.isArray(charLore)) return null;
  // Prefer the explicit filename when imported data also contains a stem alias.
  return charLore.find((item) => item?.name === avatarFilename) ||
    charLore.find((item) => matchesCharacterStorageName(item?.name, avatarFilename)) || null;
}

export function matchesCharacterConnection(connection, avatarFilename) {
  if (!connection || typeof connection !== 'object') return false;
  // A stored identifier is authoritative; descriptive labels cannot override it.
  if (connection.id) return matchesCharacterStorageName(connection.id, avatarFilename);
  if (connection.avatar) return matchesCharacterStorageName(connection.avatar, avatarFilename);
  return matchesCharacterStorageName(connection.name, avatarFilename);
}