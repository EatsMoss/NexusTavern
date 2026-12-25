import { useCallback, useSyncExternalStore } from 'react';
import { apiFetchJson } from '@core/api/apiClient.js';

const endpoint = '/api/ephemeral-prompts';
const initialSnapshot = { prompts: [], loading: true, saving: false, error: '' };
const stores = new Map();

function ephemeralPromptsKey(characterAvatar, chatFileName) {
  return JSON.stringify([characterAvatar, chatFileName]);
}

function activePrompts(data) {
  if (!Array.isArray(data?.prompts)) {
    throw new Error('The server did not return a prompt list.');
  }
  return data.prompts.filter((prompt) => prompt.ttl > 0);
}

function createStore(characterAvatar, chatFileName, onIdle) {
  const chat = { characterAvatar, chatFileName };
  const query = new URLSearchParams(chat);
  const listeners = new Set();
  let snapshot = { ...initialSnapshot, refresh, write };
  let read = null;
  let refreshPending = false;

  function publish(patch) {
    snapshot = { ...snapshot, ...patch };
    listeners.forEach((listener) => listener());
  }

  async function refresh() {
    if (!listeners.size) return;
    if (snapshot.saving) {
      refreshPending = true;
      return;
    }

    read?.abort();
    const request = new AbortController();
    read = request;
    publish({ loading: true, error: '' });

    let result;
    try {
      const data = await apiFetchJson(`${endpoint}?${query}`, { signal: request.signal });
      result = { prompts: activePrompts(data) };
    } catch (err) {
      result = { prompts: [], error: err?.message || 'Could not load ephemeral prompts.' };
    }
    if (read !== request) return;
    read = null;
    publish({ ...result, loading: false });
  }

  function subscribe(listener) {
    listeners.add(listener);
    if (!read && !snapshot.saving) void refresh();

    return () => {
      listeners.delete(listener);
      if (listeners.size) return;

      read?.abort();
      read = null;
      if (!snapshot.saving) onIdle();
    };
  }

  async function write({ method, id, prompt }) {
    if (!listeners.size || snapshot.loading || snapshot.saving || snapshot.error) {
      throw new Error('Wait for the prompt list to update.');
    }

    const path = id == null ? endpoint : `${endpoint}/${encodeURIComponent(id)}`;
    publish({ saving: true });

    let prompts;
    try {
      const data = method === 'DELETE'
        ? await apiFetchJson(`${path}?${query}`, { method })
        : await apiFetchJson(path, { method, body: { ...chat, prompt } });
      prompts = activePrompts(data);
    } finally {
      const reload = refreshPending || !prompts;
      refreshPending = false;
      publish({ saving: false, loading: reload, ...(!reload && { prompts }) });
      if (!listeners.size) onIdle();
      else if (reload) void refresh();
    }
  }

  return { characterAvatar, getSnapshot: () => snapshot, subscribe, refresh };
}

export function useEphemeralPrompts(characterAvatar, chatFileName) {
  const key = ephemeralPromptsKey(characterAvatar, chatFileName);
  const getSnapshot = () => stores.get(key)?.getSnapshot() ?? initialSnapshot;
  const subscribe = useCallback((listener) => {
    let store = stores.get(key);
    if (!store) {
      store = createStore(characterAvatar, chatFileName, () => stores.delete(key));
      stores.set(key, store);
    }
    return store.subscribe(listener);
  }, [key, characterAvatar, chatFileName]);

  const state = useSyncExternalStore(subscribe, getSnapshot);
  return { key, state };
}

export function refreshEphemeralPrompts(characterAvatar, chatFileName) {
  if (!characterAvatar) return;
  if (chatFileName) {
    void stores.get(ephemeralPromptsKey(characterAvatar, chatFileName))?.refresh();
    return;
  }

  // A generation call can create the chat before it saves the first message.
  for (const store of stores.values()) {
    if (store.characterAvatar === characterAvatar) void store.refresh();
  }
}
