import { useSyncExternalStore } from 'react';

/**
 * Lightweight reactive external store holding the currently active Regex stack
 * for client-side Display (`markdownOnly`) message & Chain-of-Thought rendering.
 *
 * Avoids prop-drilling through AppShell -> ChatViewport -> ChatMessageCard -> MessageDecorator
 * while re-rendering visible messages in a single frame whenever a rule is toggled or edited.
 */

let snapshot = {
  masterEnabled: true,
  globalScripts: [],
  combinedScripts: [],
  version: 0,
};

const listeners = new Set();

function emitChange() {
  for (const fn of listeners) {
    try {
      fn();
    } catch {
      // ignore listener errors
    }
  }
}

export function subscribeRegexDisplayStore(listener) {
  listeners.add(listener);
  return () => listeners.delete(listener);
}

export function getRegexDisplaySnapshot() {
  return snapshot;
}

export function setRegexDisplayState(patch = {}) {
  const nextMaster =
    typeof patch.masterEnabled === 'boolean' ? patch.masterEnabled : snapshot.masterEnabled;
  const nextGlobal = Array.isArray(patch.globalScripts)
    ? patch.globalScripts
    : snapshot.globalScripts;
  const combinedScripts = nextMaster
    ? nextGlobal
    : [];

  snapshot = {
    masterEnabled: nextMaster,
    globalScripts: nextGlobal,
    combinedScripts,
    version: snapshot.version + 1,
  };
  emitChange();
}

export function useRegexDisplayStore() {
  return useSyncExternalStore(
    subscribeRegexDisplayStore,
    getRegexDisplaySnapshot,
    getRegexDisplaySnapshot,
  );
}
