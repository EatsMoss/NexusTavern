/**
 * Stable public card/persona service API. Implementations have independent owners.
 * All writers share fileMutation locks; this facade holds no caches or write queues.
 */
export { CHARACTERS_DIR, CHATS_DIR, USER_AVATARS_DIR, SETTINGS_FILE_PATH } from './cardPaths.js';
export { hydratePersistentIndexSnapshot, serializePersistentIndexSnapshot, flushPersistentIndexCache, cancelScheduledPersistentIndexSave, invalidateChatFolderCacheByChatFile, invalidateCardStoreCaches } from './cardIndexCache.js';
export { withUserSettingsLock, readUserSettings, writeUserSettings } from './userSettingsStore.js';
export { getCharacterChatStats } from './cardChatStats.js';
export { loadCharacterCardByFilename, getFullCharacterCard, saveCharacterCard } from './characterCardFiles.js';
export { listCharacterWorldRefsSync, listCharacterCards } from './characterCardIndex.js';
export { createCharacterCard } from './characterCardCreation.js';
export { importCharacterCards, replaceCharacterCardFromFile, importEmbeddedTagsForCard, exportCharacterCard, exportCharacterCardsZip } from './characterCardTransfer.js';
export { backupOriginalCardPortraitIfNeeded, replaceCharacterCardAvatar, applyGalleryPortraitAsMainAvatar, convertCharacterCardToPersona } from './characterCardPortraits.js';
export { duplicateCharacterCard, deleteCharacterCards } from './characterCardLibrary.js';
export { listPersonas, createPersona, uploadPersonaAvatar, duplicatePersona, deletePersona, savePersona, selectActivePersona } from './personaStore.js';
