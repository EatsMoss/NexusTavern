import path from 'node:path';
import { DEFAULT_USER_DIR } from '../utils/paths.js';

/** Canonical paths shared by every card and persona service. */
const CHARACTERS_DIR = path.join(DEFAULT_USER_DIR, 'characters');

const CHATS_DIR = path.join(DEFAULT_USER_DIR, 'chats');

const USER_AVATARS_DIR = path.join(DEFAULT_USER_DIR, 'User Avatars');

const SETTINGS_FILE_PATH = path.join(DEFAULT_USER_DIR, 'settings.json');

export { CHARACTERS_DIR, CHATS_DIR, USER_AVATARS_DIR, SETTINGS_FILE_PATH };
