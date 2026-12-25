import { useCallback, useSyncExternalStore } from 'react';
import { apiFetchJson } from '@core/api/apiClient.js';

const endpoint = '/api/ephemeral-prompts';
const emptyPrompts = [];
const initialSnapshot = {
  prompts: emptyPrompts,
  loading: true,
  saving: false,
  error: '',
};
const stores = new Map();

export function ephemeralPromptsKey(characterAvatar, chatFileName) {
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
  let snapshot = initialSnapshot;
  let read = null;
  let refreshPending = false;

  function publish(patch) {
    snapshot = { ...snapshot, ...patch };
    listeners.forEach((listener) => listener());
  }

  async function refresh(join = false) {
    if (snapshot.saving) {
      if (!join) refreshPending = true;
      return;
    }
    if (!listeners.size || (join && read)) return;

    read?.abort();
    const request = new AbortController();
    read = request;
    publish({ loading: true, error: '' });

    let prompts = emptyPrompts;
    let error = '';
    try {
      const data = await apiFetchJson(`${endpoint}?${query}`, {
        signal: request.signal,
      });
      prompts = activePrompts(data);
    } catch (err) {
      error = err?.message || 'Could not load ephemeral prompts.';
    }

    if (read !== request) return;
    read = null;
    publish({ prompts, error, loading: false });
  }

  function subscribe(listener) {
    listeners.add(listener);
    void refresh(true);

    return () => {
      listeners.delete(listener);
      if (listeners.size) return;

      read?.abort();
      read = null;
      if (!snapshot.saving) onIdle();
    };
  }

  async function write({ method, id, prompt }) {
    if (snapshot.loading || snapshot.saving || snapshot.error) {
      throw new Error('Wait for the prompt list to update.');
    }

    const path = id == null ? endpoint : `${endpoint}/${encodeURIComponent(id)}`;
    publish({ saving: true });

    try {
      const data = method === 'DELETE'
        ? await apiFetchJson(`${path}?${query}`, { method })
        : await apiFetchJson(path, { method, body: { ...chat, prompt } });
      const prompts = activePrompts(data);
      if (!refreshPending) publish({ prompts });
    } catch (error) {
      refreshPending = true;
      throw error;
    } finally {
      const reload = refreshPending;
      refreshPending = false;
      publish({ saving: false, loading: reload });
      if (!listeners.size) onIdle();
      else if (reload) void refresh();
    }
  }

  return { characterAvatar, getSnapshot: () => snapshot, subscribe, refresh, write };
}

export function useEphemeralPrompts(characterAvatar, chatFileName) {
  const key = ephemeralPromptsKey(characterAvatar, chatFileName);
  const getSnapshot = useCallback(
    () => stores.get(key)?.getSnapshot() ?? initialSnapshot,
    [key],
  );
  const subscribe = useCallback((listener) => {
    let store = stores.get(key);
    if (!store) {
      store = createStore(characterAvatar, chatFileName, () => stores.delete(key));
      stores.set(key, store);
    }
    return store.subscribe(listener);
  }, [key, characterAvatar, chatFileName]);

  return useSyncExternalStore(subscribe, getSnapshot);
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

export async function writeEphemeralPrompt(characterAvatar, chatFileName, action) {
  const store = stores.get(ephemeralPromptsKey(characterAvatar, chatFileName));
  if (!store) throw new Error('Open a chat to change its prompts.');
  await store.write(action);
}
