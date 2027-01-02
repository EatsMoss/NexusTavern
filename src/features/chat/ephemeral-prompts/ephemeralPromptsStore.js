import { useMemo, useSyncExternalStore } from 'react';
import { advancePromptTurn, promptRows } from '@core/chats/ephemeralPrompts.js';

const chats = new Map();
let nextId = 0;
// The viewport and generation code share one in-memory store per chat.
export function chatPrompts(avatar, file) {
  const key = JSON.stringify([avatar, file]);
  if (chats.has(key)) return chats.get(key);
  // React compares snapshots by reference. Only updates replace state.
  const listeners = new Set();
  let state = { prompts: [], expiredPrompts: [], preview: null };
  function update(patch) {
    state = { ...state, ...patch };
    listeners.forEach((listener) => listener());
  }

  const store = {
    key,
    subscribe(listener) {
      listeners.add(listener);
      return () => listeners.delete(listener);
    },
    snapshot: () => state,
    save(prompt) {
      const prompts = prompt.id == null
        ? [...state.prompts, { ...prompt, id: ++nextId }]
        : state.prompts.map((p) => p.id === prompt.id ? prompt : p);
      update({ prompts });
    },
    remove(id) {
      update({ prompts: state.prompts.filter((p) => p.id !== id) });
    },
    preview(requestId, prompts) {
      update({ preview: { requestId, prompts } });
    },
    finish(requestId, done, manual, used) {
      if (state.preview && state.preview.requestId !== requestId) return;
      const pending = done?.message && !done.stopped ? state.preview?.prompts ?? [] : [];
      if (!done?.message || done.mode !== 'reply') {
        update({ prompts: state.prompts.concat(pending), preview: null });
        return;
      }
      // `includes` checks object identity, so edits keep their full lifetime.
      const current = state.prompts.filter((p) => manual.includes(p));
      const later = state.prompts.filter((p) => !manual.includes(p));
      // Only the first `used` previews contributed to this reply.
      const turn = advancePromptTurn({ prompts: current.concat(pending.slice(0, used)) });
      update({ ...turn, prompts: turn.prompts.concat(later, pending.slice(used)), preview: null });
    },
    advance() {
      update(advancePromptTurn(state));
    },
  };
  chats.set(key, store);
  return store;
}

export function useEphemeralPrompts(avatar, file, messages) {
  const store = chatPrompts(avatar, file);
  const state = useSyncExternalStore(store.subscribe, store.snapshot);
  const tail = messages.at(-1);
  const end = tail?.index == null ? messages.length : tail.index + 1;
  const mode = tail?.isStreaming ? tail.streamMode : null;
  const rows = useMemo(() => promptRows(state, end, mode), [state, end, mode]);
  return { key: store.key, state: { ...state, save: store.save, remove: store.remove }, rows, end };
}
