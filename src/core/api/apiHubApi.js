import { apiFetchJson, apiFetchSse } from '@core/api/apiClient.js';

export async function fetchApiHubState() {
  return apiFetchJson('/api/hub/state');
}

export async function selectApiHubModel(connectionId, modelId = null) {
  return apiFetchJson('/api/hub/select', {
    method: 'POST',
    body: { connectionId, modelId },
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

export async function deleteApiHubCustomFamily(familyId) {
  return apiFetchJson(`/api/hub/custom-families/${encodeURIComponent(familyId)}`, {
    method: 'DELETE',
  });
}

export async function compilePromptDryRun(payload = {}) {
  return apiFetchJson('/api/hub/dry-run', {
    method: 'POST',
    body: payload,
  });
}

export async function streamApiHubGeneration(payload = {}, { signal, onEvent } = {}) {
  const requestId =
    typeof payload?.requestId === 'string' && payload.requestId.trim()
      ? payload.requestId.trim()
      : `gen_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;
  const bodyWithId = { ...payload, requestId };

  let lastSeq = 0;
  let reachedTerminal = false;
  let stalledErrors = 0;
  let initialError;
  const maxResumes = 45;

  const handleEvent = (evt) => {
    if (!evt || typeof evt !== 'object') return;
    if (Number.isInteger(evt._seq)) {
      if (evt._seq <= lastSeq) return;
      lastSeq = evt._seq;
    }
    if (evt.type === 'done' || evt.type === 'error') reachedTerminal = true;
    onEvent?.(evt);
  };

  for (let attempt = 0; attempt <= maxResumes; attempt++) {
    if (reachedTerminal || signal?.aborted) return;
    const seqBeforeAttempt = lastSeq;
    const isInitial = attempt === 0;

    try {
      await apiFetchSse(isInitial ? '/api/hub/generate' : '/api/hub/generate/resume', {
        body: isInitial ? bodyWithId : { requestId, afterSeq: lastSeq },
        signal,
        onEvent: handleEvent,
      });

      if (reachedTerminal || signal?.aborted) return;

      // Resume from the last event if a proxy closed the stream early.
      stalledErrors = lastSeq > seqBeforeAttempt ? 0 : stalledErrors + 1;
      if (stalledErrors > 6) {
        throw new Error('Generation stream interrupted before completion');
      }
    } catch (err) {
      if (signal?.aborted || err?.name === 'AbortError') throw err;
      if ([400, 401, 403].includes(err?.status)) throw err;
      // A failed start can leave no session for the resume request.
      if (isInitial) initialError = err;
      else if (err?.status === 404) {
        if (lastSeq > 0) return;
        throw initialError ?? err;
      }

      stalledErrors = lastSeq > seqBeforeAttempt ? 0 : stalledErrors + 1;
      if (stalledErrors > 4) throw err;
      await new Promise((resolve) => setTimeout(resolve, 250 * stalledErrors));
    }
  }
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
