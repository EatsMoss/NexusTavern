import { respondHttpError } from '../utils/httpErrorHandler.js';
import { errorPayload } from '../../src/core/api/apiErrors.js';
import { redactSecretsForLog } from '../../src/core/security/logSecrets.js';
import { respondStoredDataError } from '../utils/storedJson.js';
import { Router } from 'express';

import {
  getApiHubState,
  updateApiHubSettings,
  createHubConnection,
  selectActiveHubModel,
  selectActiveHubModelGroup,
  updateHubConnection,
  deleteHubConnection,
  addCustomModelFamily,
  removeCustomModelFamily,
  revealConnectionKeyForCopy,
  pingAllHubConnections,
  refreshSingleConnectionTelemetry,
  createHubModelGroup,
  updateHubModelGroup,
  deleteHubModelGroup,
} from '../services/apiHubStore.js';
import { testAndFetchProviderModels, scanLocalLlmServers } from '../services/modelFetcher.js';
import { prepareChatPrompt } from '../services/promptPreparation.js';
import { streamChatGeneration } from '../services/llmStreamer.js';
import { settleGenerationReview } from '../services/generationReview.js';
import {
  createOrGetGenerationSession,
  getGenerationSession,
  pushGenerationEvent,
  finalizeGenerationSession,
  abortGenerationByRequestId,
  attachResponseToGenerationSession,
} from '../services/generationSessionHub.js';
import { recordConsoleLog } from '../services/consoleLogger.js';

export const apiHubRouter = Router();

/**
 * GET /api/hub/state
 * Returns sanitized Zero-Trust API Hub v2 state (user connections, masked keychains with dead/active status, models).
 */
apiHubRouter.get('/state', (_req, res) => {
  try {
    const state = getApiHubState();
    res.json({ ok: true, ...state });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

/**
 * GET /api/hub/local/scan
 * Fast parallel localhost probe for modern local LLM servers (Ollama, LM Studio, llama.cpp, vLLM, KoboldCpp, TabbyAPI).
 */
apiHubRouter.get('/local/scan', async (_req, res) => {
  res.set('Cache-Control', 'no-store');
  try {
    const servers = await scanLocalLlmServers();
    res.json({ ok: true, servers });
  } catch (err) {
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

apiHubRouter.patch('/settings', async (req, res) => {
  try {
    res.json({ ok: true, ...await updateApiHubSettings(req.body) });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

/**
 * POST /api/hub/select
 * Switches active connection (keeping same model when `modelId` is omitted — Scenario 1)
 * or switches active connection + model (Scenarios 2 & 3). Sending `groupId` selects a whole
 * Model Group instead: the folder becomes the active target and its lead member becomes
 * `activeModelId`, so every single-model consumer keeps working.
 */
apiHubRouter.post('/select', async (req, res) => {
  try {
    const { connectionId, providerId, modelId, groupId } = req.body || {};
    const targetId = connectionId || providerId;

    if (groupId) {
      const state = await selectActiveHubModelGroup(targetId, groupId);
      recordConsoleLog({
        category: 'change',
        level: 'info',
        scope: 'Model Picker',
        title: `Switched active target to ${state.activeProviderName || targetId} → group "${state.activeModelGroup?.label || groupId}"`,
        badges: [
          ...(state.activeProviderName ? [{ label: state.activeProviderName, tone: 'neutral' }] : []),
          ...(state.activeModelGroup?.label
            ? [{ label: state.activeModelGroup.label, tone: 'accent' }]
            : []),
        ],
      });
      return res.json({ ok: true, ...state });
    }

    const state = await selectActiveHubModel(targetId, modelId ?? null);
    recordConsoleLog({
      category: 'change',
      level: 'info',
      scope: 'Model Picker',
      title: `Switched active target to ${state.activeProviderName || targetId} → ${state.activeModelName || state.activeModelId}`,
      badges: [
        ...(state.activeProviderName ? [{ label: state.activeProviderName, tone: 'neutral' }] : []),
        ...(state.activeModelName ? [{ label: state.activeModelName, tone: 'accent' }] : []),
      ],
    });
    res.json({ ok: true, ...state });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

/**
 * POST /api/hub/connections (and `/custom` alias)
 * Creates a new connection (`custom_endpoint` | `official_api`, plus legacy `rp_proxy` / `oai_proxy` aliases)
 * with 1 or multiple keys, and automatically detects topology & fetches its live `/models` catalog unless `autoFetch: false`.
 */
async function handleCreateConnection(req, res) {
  try {
    const body = req.body || {};
    const { createdId, hub: initialHub } = await createHubConnection(body);

    if (body.autoFetch !== false) {
      try {
        const fetched = await testAndFetchProviderModels(createdId);
        return res.json({
          ok: true,
          createdId,
          fetchedCount: fetched.fetchedCount,
          elapsedMs: fetched.elapsedMs,
          hub: fetched.hub,
          ...fetched.hub,
        });
      } catch (fetchErr) {
        const latestHub = getApiHubState();
        return res.json({
          ok: true,
          createdId,
          fetchWarning: fetchErr.message,
          hub: latestHub,
          ...latestHub,
        });
      }
    }

    return res.json({ ok: true, createdId, hub: initialHub, ...initialHub });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    return respondHttpError(err, res, { fallbackStatus: 400 });
  }
}

apiHubRouter.post('/connections', handleCreateConnection);
apiHubRouter.post('/custom', handleCreateConnection);

/**
 * PATCH /api/hub/connections/:id (and `/providers/:id` alias)
 * Updates name, baseUrl, keychain (add/replace/select/delete keys), starred models (`★`), or manual models.
 */
async function handlePatchConnection(req, res) {
  try {
    const body = req.body || {};
    let state = await updateHubConnection(req.params.id, body);
    let fetchedCount = undefined;
    let fetchWarning = undefined;

    if (body.addCustomRoute && body.autoFetch !== false) {
      try {
        const fetched = await testAndFetchProviderModels(req.params.id);
        state = fetched.hub;
        fetchedCount = fetched.fetchedCount;
      } catch (fetchErr) {
        fetchWarning = fetchErr.message;
        state = getApiHubState();
      }
    }

    const conn = (state.connections || []).find((c) => c.id === req.params.id);
    const changedKeys = Object.keys(body).filter((k) => k !== 'apiKey' && k !== 'addKeys');
    if (body.apiKey || body.addKeys) changedKeys.push('keychain');
    recordConsoleLog({
      category: 'change',
      level: 'info',
      scope: 'API Hub',
      title: `Updated connection "${conn?.name || req.params.id}"`,
      summary: changedKeys.length > 0 ? `Modified: ${changedKeys.join(', ')}` : '',
    });
    res.json({
      ok: true,
      ...(fetchedCount !== undefined ? { fetchedCount } : {}),
      ...(fetchWarning ? { fetchWarning } : {}),
      ...state,
    });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
}

apiHubRouter.patch('/connections/:id', handlePatchConnection);
apiHubRouter.patch('/providers/:id', handlePatchConnection);

/**
 * DELETE /api/hub/connections/:id (and `/providers/:id` alias)
 * Deletes any connection and cleans up its isolated keys from `secrets.json`.
 */
async function handleDeleteConnection(req, res) {
  try {
    const state = await deleteHubConnection(req.params.id);
    res.json({ ok: true, ...state });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
}

apiHubRouter.delete('/connections/:id', handleDeleteConnection);
apiHubRouter.delete('/providers/:id', handleDeleteConnection);

/**
 * GET /api/hub/connections/:id/models refreshes the live catalog without caching.
 * POST /api/hub/connections/:id/fetch-models also accepts pending connection changes.
 * Runs live `/models` discovery with automatic keychain failover & dead-key marking.
 */
async function handleFetchModels(req, res) {
  const connectionId = req.params.id;
  try {
    const { apiKey, addKeys, baseUrl } = req.body || {};
    if (
      (typeof apiKey === 'string' && apiKey.trim()) ||
      addKeys !== undefined ||
      baseUrl !== undefined
    ) {
      await updateHubConnection(connectionId, {
        ...(typeof apiKey === 'string' && apiKey.trim() ? { apiKey: apiKey.trim() } : {}),
        ...(addKeys !== undefined ? { addKeys } : {}),
        ...(baseUrl !== undefined ? { baseUrl } : {}),
      });
    }

    const result = await testAndFetchProviderModels(connectionId);
    const conn = (result.hub?.connections || []).find((c) => c.id === connectionId);
    recordConsoleLog({
      category: 'system',
      level: 'success',
      scope: 'API Hub',
      title: `Fetched ${result.fetchedCount} models from "${conn?.name || connectionId}"`,
      badges: [{ label: `${result.elapsedMs}ms`, tone: 'ok' }],
    });
    res.json({
      ok: true,
      fetchedCount: result.fetchedCount,
      elapsedMs: result.elapsedMs,
      ...result.hub,
    });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    // Always include updated `hub` so newly marked `dead` keys immediately reflect in UI!
    const latestHub = getApiHubState();
    respondHttpError(err, res, { fallbackStatus: 400, extra: { hub: latestHub } });
  }
}

apiHubRouter.post('/connections/:id/fetch-models', handleFetchModels);
apiHubRouter.post('/providers/:id/fetch-models', handleFetchModels);
apiHubRouter.get('/connections/:id/models', (req, res) => {
  res.set('Cache-Control', 'no-store');
  return handleFetchModels(req, res);
});

/**
 * POST /api/hub/connections/:id/reveal-key
 * On-demand single key retrieval exclusively for user-initiated "Copy API Key" clipboard action.
 */
apiHubRouter.post('/connections/:id/reveal-key', (req, res) => {
  try {
    const rawKey = revealConnectionKeyForCopy(req.params.id, req.body?.keyId || '');
    res.json({ ok: true, apiKey: rawKey });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

/**
 * POST /api/hub/ping
 * Zero-token parallel health & latency check across all user connections (triggered on Provider Popover open).
 */
apiHubRouter.post('/ping', async (_req, res) => {
  try {
    const state = await pingAllHubConnections();
    res.json({ ok: true, ...state });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

/**
 * POST /api/hub/connections/:id/telemetry
 * Single zero-token status request (triggered on Model Popover open) to update `0 active keys` & locked context.
 */
apiHubRouter.post('/connections/:id/telemetry', async (req, res) => {
  try {
    const state = await refreshSingleConnectionTelemetry(req.params.id);
    res.json({ ok: true, ...state });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

/**
 * POST /api/hub/custom-families & DELETE /api/hub/custom-families/:id
 * Adds or removes user-defined company / family filter chips (`+` button next to All / Pinned / Claude / Gemini).
 */
apiHubRouter.post('/custom-families', async (req, res) => {
  try {
    const state = await addCustomModelFamily(req.body || {});
    res.json({ ok: true, ...state });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

apiHubRouter.delete('/custom-families/:id', async (req, res) => {
  try {
    const state = await removeCustomModelFamily(req.params.id);
    res.json({ ok: true, ...state });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

/**
 * POST   /api/hub/connections/:id/groups
 * PATCH  /api/hub/connections/:id/groups/:groupId
 * DELETE /api/hub/connections/:id/groups/:groupId
 *
 * Explicit, user-defined Model Groups: interchangeable model variants on one connection
 * that Model Failover may retry in order until one responds.
 */
apiHubRouter.post('/connections/:id/groups', async (req, res) => {
  try {
    const state = await createHubModelGroup(req.params.id, req.body || {});
    res.json({ ok: true, ...state });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

apiHubRouter.patch('/connections/:id/groups/:groupId', async (req, res) => {
  try {
    const state = await updateHubModelGroup(req.params.id, req.params.groupId, req.body || {});
    res.json({ ok: true, ...state });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

apiHubRouter.delete('/connections/:id/groups/:groupId', async (req, res) => {
  try {
    const state = await deleteHubModelGroup(req.params.id, req.params.groupId);
    res.json({ ok: true, ...state });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

/**
 * POST /api/hub/dry-run
 */
apiHubRouter.post('/dry-run', async (req, res) => {
  const controller = new AbortController();
  const cancel = () => { if (!res.writableEnded) controller.abort(); };
  res.once('close', cancel);
  try {
    const { preparedPrompt: _prepared, deferPluginPreparation: _defer, applicationToolDefinitions: _tools, imagePromptInstruction: _instruction,
      contributions: _contributions, ...options } = req.body || {};
    const compiled = await prepareChatPrompt(options, { signal: controller.signal });
    res.json({ ok: true, ...compiled });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  } finally { res.removeListener('close', cancel); }
});

/**
 * POST /api/hub/stop
 * Explicitly aborts an active generation stream by `requestId` (or all active
 * streams when omitted) so upstream proxy connections close immediately.
 */
apiHubRouter.post('/stop', (req, res) => {
  const requestId = typeof req.body?.requestId === 'string' ? req.body.requestId.trim() : '';
  const stoppedCount = abortGenerationByRequestId(requestId);
  res.json({ ok: true, stoppedCount });
});

apiHubRouter.post('/image-review', (req, res) => {
  try {
    settleGenerationReview(req.body || {});
    res.json({ ok: true });
  } catch (error) {
    if (respondStoredDataError(error, res)) return; respondHttpError(error, res, { fallbackStatus: 400 }); }
});

/**
 * POST /api/hub/generate
 * Live SSE token + Chain-of-Thought streaming endpoint (`reply` | `swipe` | `continue`)
 * with resumable cursor buffering so short-lived mobile tunnels (e.g. Serveo 10s cap
 * or Wi-Fi/LTE handoffs) seamlessly continue streaming without dropping tokens.
 */
apiHubRouter.post('/generate', async (req, res) => {
  const requestId =
    typeof req.body?.requestId === 'string' && req.body.requestId.trim()
      ? req.body.requestId.trim()
      : `gen_${Date.now()}_${Math.random().toString(36).slice(2, 8)}`;

  const { session, isNew } = createOrGetGenerationSession(requestId);
  attachResponseToGenerationSession(req, res, session, Number(req.body?.afterSeq) || 0);
  if (!isNew) return;

  try {
    session.work = streamChatGeneration({
      ...(req.body || {}),
      requestId,
      signal: session.abortCtrl.signal,
      onEvent: (evt) => pushGenerationEvent(session, evt),
    });
    await session.work;
  } catch (err) {
    if (session.abortCtrl.signal.aborted || err?.name === 'AbortError') {
      if (!session.events.some((evt) => evt?.type === 'done' || evt?.type === 'error')) {
        let hub;
        try {
          hub = getApiHubState();
        } catch {
          hub = undefined;
        }
        pushGenerationEvent(session, {
          type: 'done',
          mode: ['reply', 'swipe', 'continue', 'image_swipe'].includes(req.body?.mode)
            ? req.body.mode
            : 'reply',
          stopped: true,
          text: '',
          appendedText: '',
          reasoning: '',
          durationMs: 1,
          reasoningDurationMs: null,
          totalMessages: null,
          message: null,
          ...(hub ? { hub } : {}),
        });
      }
    } else {
      if (err?.code === 'STORED_DATA_INVALID') {
        pushGenerationEvent(session, { type: 'error', ...errorPayload(409, { code: err.code, error: err.message, line: err.line }) });
        return;
      }
      pushGenerationEvent(session, {
        type: 'error',
        ...errorPayload(500, { code: 'GENERATION_FAILED', error: redactSecretsForLog(err?.message || 'Generation failed') }),
        ...(err?.streamingTimeout ? { streamingTimeout: err.streamingTimeout } : {}),
        refusalDetected: Boolean(err?.refusalDetected),
        allModelsRefused: Boolean(err?.allModelsRefused),
        emptyResponse: Boolean(err?.emptyResponse),
        matchedPhrase: err?.matchedPhrase || '',
        proxyOffline: Boolean(err?.proxyOffline),
        connectionName: err?.connectionName || '',
        hub: getApiHubState(),
      });
    }
  } finally {
    finalizeGenerationSession(session);
  }
});

/**
 * POST /api/hub/generate/resume
 * Resumes an in-flight or recently completed generation SSE stream from `afterSeq`.
 */
apiHubRouter.post('/generate/resume', (req, res) => {
  const requestId = typeof req.body?.requestId === 'string' ? req.body.requestId.trim() : '';
  const afterSeq = Number(req.body?.afterSeq) || 0;
  const session = getGenerationSession(requestId);

  if (!session) {
    return res.status(404).json({
      ok: false,
      error: 'Generation session expired or not found',
    });
  }

  attachResponseToGenerationSession(req, res, session, afterSeq);
  return undefined;
});

