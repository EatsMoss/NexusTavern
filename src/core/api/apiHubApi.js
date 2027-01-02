import { apiFetchJson, apiFetchSse } from '@core/api/apiClient.js';

let inFlightHubStatePromise = null;

export async function fetchApiHubState() {
  if (!inFlightHubStatePromise) {
    inFlightHubStatePromise = apiFetchJson('/api/hub/state').finally(() => {
      inFlightHubStatePromise = null;
    });
  }
  return inFlightHubStatePromise;
}

export async function scanLocalLlmServers({ signal } = {}) {
  return apiFetchJson('/api/hub/local/scan', {
    method: 'GET',
    cache: 'no-store',
    signal,
  });
}

export async function patchApiHubSettings(patch) {
  return apiFetchJson('/api/hub/settings', { method: 'PATCH', body: patch });
}

export async function selectApiHubModel(connectionId, modelId = null) {
  return apiFetchJson('/api/hub/select', {
    method: 'POST',
    body: { connectionId, modelId },
  });
}

/**
 * Selects a whole Model Group as the active target. The server still resolves a concrete
 * `activeModelId` (the group's lead member) so single-model consumers keep working.
 */
export async function selectApiHubModelGroup(connectionId, groupId) {
  return apiFetchJson('/api/hub/select', {
    method: 'POST',
    body: { connectionId, groupId },
  });
}

export async function createApiHubConnection(payload) {
  return apiFetchJson('/api/hub/connections', {
    method: 'POST',
    body: payload,
  });
}

export async function patchApiHubConnection(connectionId, patch) {
  return apiFetchJson(`/api/hub/connections/${encodeURIComponent(connectionId)}`, {
    method: 'PATCH',
    body: patch,
  });
}

export async function deleteApiHubConnection(connectionId) {
  return apiFetchJson(`/api/hub/connections/${encodeURIComponent(connectionId)}`, {
    method: 'DELETE',
  });
}

export async function fetchConnectionModelsLive(connectionId, pendingPatch = {}) {
  if (Object.keys(pendingPatch).length === 0) {
    return apiFetchJson(`/api/hub/connections/${encodeURIComponent(connectionId)}/models`, {
      method: 'GET',
      cache: 'no-store',
    });
  }
  return apiFetchJson(`/api/hub/connections/${encodeURIComponent(connectionId)}/fetch-models`, {
    method: 'POST',
    body: pendingPatch,
  });
}

export async function revealApiHubConnectionKey(connectionId, keyId = '') {
  return apiFetchJson(`/api/hub/connections/${encodeURIComponent(connectionId)}/reveal-key`, {
    method: 'POST',
    body: { keyId },
  });
}

export async function pingApiHubConnections() {
  return apiFetchJson('/api/hub/ping', { method: 'POST' });
}

export async function fetchConnectionTelemetry(connectionId) {
  return apiFetchJson(`/api/hub/connections/${encodeURIComponent(connectionId)}/telemetry`, {
    method: 'POST',
  });
}

export async function addApiHubCustomFamily(payload) {
  return apiFetchJson('/api/hub/custom-families', {
    method: 'POST',
    body: payload,
  });
}

export async function createApiHubModelGroup(connectionId, payload = {}) {
  return apiFetchJson(`/api/hub/connections/${encodeURIComponent(connectionId)}/groups`, {
    method: 'POST',
    body: payload,
  });
}

export async function updateApiHubModelGroup(connectionId, groupId, patch = {}) {
  return apiFetchJson(
    `/api/hub/connections/${encodeURIComponent(connectionId)}/groups/${encodeURIComponent(groupId)}`,
    { method: 'PATCH', body: patch },
  );
}

export async function deleteApiHubModelGroup(connectionId, groupId) {
  return apiFetchJson(
    `/api/hub/connections/${encodeURIComponent(connectionId)}/groups/${encodeURIComponent(groupId)}`,
    { method: 'DELETE' },
  );
}

export async function deleteApiHubCustomFamily(familyId) {
  return apiFetchJson(`/api/hub/custom-families/${encodeURIComponent(familyId)}`, {
    method: 'DELETE',
  });
}

export async function compilePromptDryRun(payload = {}, { signal } = {}) {
  return apiFetchJson('/api/hub/dry-run', {
    method: 'POST',
    body: payload,
    signal,
  });
}

export const submitImageReview = (body, signal) => apiFetchJson('/api/hub/image-review', { method: 'POST', body, signal });

export async function streamApiHubGeneration(payload = {}, { signal, onEvent } = {}) {
  const requestId =
    typeof payload?.requestId === 'string' && payload.requestId.trim()
      ? payload.requestId.trim()
      : `gen_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const bodyWithId = { ...payload, requestId };

  let lastSeq = 0;
  let reachedTerminal = false;
  let stalledErrors = 0;
  let attempt = 0;
  const maxResumes = 45;

  const handleEvent = (evt) => {
    if (!evt || typeof evt !== 'object') return;
    if (Number.isInteger(evt._seq)) {
      if (evt._seq <= lastSeq) return;
      lastSeq = evt._seq;
    }
    if (evt.type === 'done' || evt.type === 'error') {
      reachedTerminal = true;
    }
    onEvent?.(evt);
  };

  while (!reachedTerminal && !signal?.aborted && attempt <= maxResumes) {
    const seqBeforeAttempt = lastSeq;
    const isInitial = attempt === 0;
    attempt += 1;

    try {
      await apiFetchSse(isInitial ? '/api/hub/generate' : '/api/hub/generate/resume', {
        body: isInitial ? bodyWithId : { requestId, afterSeq: lastSeq },
        signal,
        onEvent: handleEvent,
      });

      if (signal?.aborted) throw signal.reason;
      if (reachedTerminal) {
        return;
      }

      // Stream closed cleanly by an intermediary proxy (e.g. Serveo 10s cap) before `done`:
      // reconnect immediately from `lastSeq`.
      stalledErrors = lastSeq > seqBeforeAttempt ? 0 : stalledErrors + 1;
      if (stalledErrors > 6) {
        throw new Error('Generation stream interrupted before completion');
      }
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') {
        throw err;
      }
      // Fatal HTTP errors (401 Unauthorized, 404 session missing on initial call, 400 bad request)
      if (err?.status === 400 || err?.status === 401 || err?.status === 403) {
        throw err;
      }
      if (!isInitial && err?.status === 404) {
        throw err;
      }

      stalledErrors = lastSeq > seqBeforeAttempt ? 0 : stalledErrors + 1;
      if (stalledErrors > 4) {
        throw err;
      }
      await new Promise((resolve, reject) => {
        const onAbort = () => { clearTimeout(timer); signal?.removeEventListener('abort', onAbort); reject(signal.reason); };
        const timer = setTimeout(() => { signal?.removeEventListener('abort', onAbort); resolve(); }, 250 * stalledErrors);
        if (signal?.aborted) onAbort();
        else signal?.addEventListener('abort', onAbort, { once: true });
      });
    }
  }
  if (signal?.aborted) throw signal.reason;
  if (!reachedTerminal) throw new Error('Generation stream interrupted before completion');
}

export async function stopApiHubGeneration(requestId = '') {
  return apiFetchJson('/api/hub/stop', {
    method: 'POST',
    body: requestId ? { requestId } : {},
  });
}

// Legacy aliases kept until UI transition finishes
export const patchApiHubProvider = patchApiHubConnection;
export const fetchProviderModelsLive = fetchConnectionModelsLive;
export const createCustomApiHubProvider = createApiHubConnection;
export const removeCustomApiHubProvider = deleteApiHubConnection;
