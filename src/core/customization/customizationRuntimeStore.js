/**
 * Lightweight external store for runtime customization flags read by leaf UI
 * molecules (such as `MessageDecorator`) and hooks without prop-drilling through
 * memoized chat lists.
 */

import { DEFAULT_CUSTOMIZATION_CONFIG } from './customizationDefaults.js';
import { COMPLETION_CHIME_NOTES, ERROR_CHIME_NOTES, playNotificationNotes } from './notificationAudio.js';

let currentSnapshot = DEFAULT_CUSTOMIZATION_CONFIG;
const listeners = new Set();

export function publishCustomizationRuntime(nextConfig) {
  if (!nextConfig || nextConfig === currentSnapshot) return;
  currentSnapshot = nextConfig;
  listeners.forEach((fn) => fn());
}

export function getCustomizationRuntimeSnapshot() {
  return currentSnapshot;
}

export function subscribeCustomizationRuntime(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

/**
 * Plays a bright, harmonic two-tone bell using the Web Audio API (zero external
 * audio asset files). Respects `soundOnlyWhenUnfocused`.
 */
export function maybePlayCompletionChime(chatAndAi) {
  if (!chatAndAi?.playCompletionSound || typeof window === 'undefined') return;
  if (
    chatAndAi.soundOnlyWhenUnfocused &&
    typeof document !== 'undefined' &&
    document.hasFocus?.() &&
    document.visibilityState === 'visible'
  ) {
    return;
  }

  playNotificationNotes(COMPLETION_CHIME_NOTES);
}

export function maybePlayGenerationErrorChime(chatAndAi) {
  if (!chatAndAi?.playErrorSound || typeof window === 'undefined') return;
  playNotificationNotes(ERROR_CHIME_NOTES);
}
