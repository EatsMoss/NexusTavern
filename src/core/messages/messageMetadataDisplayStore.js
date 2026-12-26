export const MESSAGE_METADATA_DISPLAY_STORAGE_KEY = 'nexustavern_last_commit_message_metadata_v1';

const DISPLAY_MODES = ['time', 'time-tokens', 'time-tokens-duration'];
const listeners = new Set();
let currentDisplay = 'time';
let initialized = false;

function normalizeDisplay(value) {
  return DISPLAY_MODES.includes(value) ? value : 'time';
}

function readStoredDisplay() {
  try {
    return normalizeDisplay(window.localStorage.getItem(MESSAGE_METADATA_DISPLAY_STORAGE_KEY));
  } catch {
    return null;
  }
}

function publishDisplay(value) {
  const next = normalizeDisplay(value);
  if (next === currentDisplay) return;
  currentDisplay = next;
  listeners.forEach((listener) => listener());
}

/** Share the committed preview's display preference without changing customization settings. */
export function getMessageMetadataDisplaySnapshot() {
  if (!initialized && typeof window !== 'undefined') {
    currentDisplay = readStoredDisplay() ?? 'time';
    initialized = true;
  }
  return currentDisplay;
}

export function getMessageMetadataDisplayServerSnapshot() {
  return 'time';
}

export function cycleMessageMetadataDisplay() {
  const current = getMessageMetadataDisplaySnapshot();
  const next = DISPLAY_MODES[(DISPLAY_MODES.indexOf(current) + 1) % DISPLAY_MODES.length];
  publishDisplay(next);
  try {
    window.localStorage.setItem(MESSAGE_METADATA_DISPLAY_STORAGE_KEY, next);
  } catch {
    // The shared in-memory preference still works when browser storage is unavailable.
  }
}

function refreshStoredDisplay(event) {
  if (event.key !== MESSAGE_METADATA_DISPLAY_STORAGE_KEY && event.key !== null) return;
  try {
    if (event.storageArea && event.storageArea !== window.localStorage) return;
  } catch {
    return;
  }
  const stored = readStoredDisplay();
  if (stored !== null) publishDisplay(stored);
}

export function subscribeMessageMetadataDisplay(listener) {
  listeners.add(listener);
  if (listeners.size === 1 && typeof window !== 'undefined') {
    if (initialized) publishDisplay(readStoredDisplay() ?? currentDisplay);
    else getMessageMetadataDisplaySnapshot();
    window.addEventListener('storage', refreshStoredDisplay);
  }
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && typeof window !== 'undefined') {
      window.removeEventListener('storage', refreshStoredDisplay);
    }
  };
}