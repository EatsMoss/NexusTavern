import { useSyncExternalStore } from 'react';
import { normalizePrivacyMode, PRIVACY_STORAGE_KEY } from './privacyMode.js';

let mode = 'off';
const listeners = new Set();

function publishMode(value) {
  mode = normalizePrivacyMode(value);
  if (typeof document !== 'undefined') {
    document.documentElement.dataset.privacyMode = mode;
  }
  listeners.forEach((listener) => listener());
}

export function setPrivacyMode(value) {
  publishMode(value);
  try {
    window.localStorage.setItem(PRIVACY_STORAGE_KEY, mode);
  } catch {
    // Privacy remains available when browser storage is unavailable.
  }
}

export function bootPrivacyModeEarly() {
  try {
    publishMode(window.localStorage.getItem(PRIVACY_STORAGE_KEY));
  } catch {
    publishMode('off');
  }
  window.addEventListener('storage', (event) => {
    if (event.storageArea === window.localStorage && (event.key === PRIVACY_STORAGE_KEY || event.key === null)) {
      try {
        publishMode(window.localStorage.getItem(PRIVACY_STORAGE_KEY));
      } catch {
        publishMode('off');
      }
    }
  });
}

function subscribe(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function usePrivacyMode() {
  return useSyncExternalStore(subscribe, () => mode, () => 'off');
}