export const PRIVACY_MODES = ['off', 'messages', 'all'];
export const PRIVACY_STORAGE_KEY = 'nexustavern_privacy_mode';

export function normalizePrivacyMode(value) {
  return PRIVACY_MODES.includes(value) ? value : 'off';
}

export function nextPrivacyMode(value) {
  return PRIVACY_MODES[(PRIVACY_MODES.indexOf(normalizePrivacyMode(value)) + 1) % PRIVACY_MODES.length];
}