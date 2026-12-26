import { useCallback, useEffect, useMemo, useSyncExternalStore } from 'react';
import { apiFetchJson } from '@core/api/apiClient.js';
import {
  advancePromptTurn, promptRows, refreshPromptList, updatePromptPreview,
} from '@core/chats/ephemeralPrompts.js';

const endpoint = '/api/ephemeral-prompts';
const initialSnapshot = {
  prompts: [], expiredPrompts: [], loading: true, saving: false, error: '',
};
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
      result = refreshPromptList(snapshot, activePrompts(data));
    } catch (err) {
      result = { error: err?.message || 'Could not load ephemeral prompts.' };
    }
    if (read !== request) return;
    read = null;
    publish({ ...result, loading: false });
  }

  function subscribe(listener) {
    listeners.add(listener);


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
      const deletedId = method === 'DELETE' && prompts ? id : undefined;
      const next = refreshPromptList(
        snapshot, reload ? snapshot.prompts : prompts, deletedId,
      );
      publish({ saving: false, loading: reload, ...next });
      if (!listeners.size) onIdle();
      else if (reload) void refresh();
    }
  }

  function preview(requestId, event) {
    const next = updatePromptPreview(snapshot.preview, requestId, event);
    if (next !== snapshot.preview) publish({ preview: next });
    // Interrupted streams and edits can finish without a new message count.
    if (event?.type !== 'decision_prompt' && !event?.totalMessages) void refresh();
  }

  function advance(expiredPrompts) {
    publish(advancePromptTurn(snapshot, expiredPrompts));
  }

  return { getSnapshot: () => snapshot, subscribe, refresh, advance, preview };
}

export function previewEphemeralPrompts(
  characterAvatar, chatFileName, requestId, event,
) {
  const key = ephemeralPromptsKey(characterAvatar, chatFileName);
  stores.get(key)?.preview(requestId, event);
}

export function advanceEphemeralPrompts(
  characterAvatar, chatFileName, expiredPrompts,
) {
  const key = ephemeralPromptsKey(characterAvatar, chatFileName);
  stores.get(key)?.advance(expiredPrompts);
}

export function useEphemeralPrompts(characterAvatar, chatFileName, messages, stats) {
  const key = ephemeralPromptsKey(characterAvatar, chatFileName);
  const getSnapshot = () => stores.get(key)?.getSnapshot() ?? initialSnapshot;
  const subscribe = useCallback((listener) => {
    if (!characterAvatar || !chatFileName) return () => {};
    let store = stores.get(key);
    if (!store) {
      store = createStore(characterAvatar, chatFileName, () => stores.delete(key));
      stores.set(key, store);
    }
    return store.subscribe(listener);
  }, [key, characterAvatar, chatFileName]);

  const state = useSyncExternalStore(subscribe, getSnapshot);
  // Chat saves change the stats. Stream tokens only change the messages.
  useEffect(() => { void stores.get(key)?.refresh(); }, [key, stats]);

  const tail = messages.at(-1);
  const end = tail?.index == null ? messages.length : tail.index + 1;
  const mode = tail?.isStreaming ? tail.streamMode : null;
  const rows = useMemo(() => promptRows(state, end, mode), [state, end, mode]);
  return { key, state, rows, end };
}
