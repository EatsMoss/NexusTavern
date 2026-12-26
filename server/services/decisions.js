import {
  checkProvider, DecisionError, decisionProviders,
} from '../../src/core/api/decisionContract.js';
import { readDecisionTarget } from './decisionsStore.js';
import {
  chatDecisionTarget, chatModels, decideWithChat,
} from './chatDecisions.js';
import {
  recordConsoleLog, resolveStreamingLogState, updateConsoleLog,
} from './consoleLogger.js';
import {
  decisionAdapters, normalizeAnswers,
} from './decisionAdapters.js';
import {
  buildHeadersForProtocol, CONNECT_TIMEOUT_MS, NON_STREAM_CONNECT_TIMEOUT_MS,
  resolveRequestUrlForTarget,
} from './llmProviderAdapters.js';

export function resolveTarget(draft, saved, discovery = false) {
  const provider = saved?.provider ?? draft?.provider;
  checkProvider(provider, draft?.provider);
  const name = draft?.name ?? saved?.name;
  if (provider === 'chat') {
    const chatConnectionId = draft.chatConnectionId ?? saved?.chatConnectionId ?? '';
    const defaultModel = draft.defaultModel ?? saved?.defaultModel ?? '';
    if (!discovery && Boolean(chatConnectionId) !== Boolean(defaultModel)) {
      throw new DecisionError('Select both a chat connection and a model.');
    }
    return { provider, name, chatConnectionId, defaultModel };
  }
  const url = typeof draft?.baseURL === 'string' && URL.parse(draft.baseURL);
  if (!url || !['https:', 'http:'].includes(url.protocol) ||
      url.username || url.password || url.search || url.hash) {
    throw new DecisionError('Use an HTTP(S) root without credentials, query or fragment.');
  }
  const baseURL = url.href;
  const apiKey = (typeof draft.apiKey === 'string' && draft.apiKey.trim()) ||
    (saved?.baseURL === baseURL && saved.apiKey);
  if (!apiKey) throw new DecisionError('Enter a key for this endpoint.');

  const defaultModel = typeof draft.defaultModel === 'string'
    ? draft.defaultModel.trim() : '';
  if (!discovery && !defaultModel) throw new DecisionError('Select a model.');
  return { provider, name, baseURL, apiKey, defaultModel };
}

function decisionUrl(target, path) {
  const url = new URL(target.baseURL);
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  return new URL(path, url);
}

function logEndpoint(provider, target) {
  if (provider !== 'chat') {
    return decisionUrl(target, decisionAdapters[provider].path).href;
  }
  const url = URL.parse(resolveRequestUrlForTarget(target, {
    _upstreamStream: false,
  }));
  return url ? url.origin + url.pathname : '';
}

function logStatus(status, label) {
  const streaming = resolveStreamingLogState({
    clientStream: false, upstreamStream: false, status,
  });
  return { status, streaming: {
    ...streaming, statusText: `decision request ${label.toLowerCase()}`,
  } };
}

async function request(provider, target, path, signal, payload) {
  const headers = buildHeadersForProtocol(
    { protocol: provider, connectionType: 'official_api' },
    target.apiKey, { stream: false },
  );
  if (payload?.assets) headers['TypeSafe-Danger-Zone-Images'] = 'true';
  const timeout = payload ? NON_STREAM_CONNECT_TIMEOUT_MS : CONNECT_TIMEOUT_MS;
  const deadline = AbortSignal.timeout(timeout);
  try {
    const response = await fetch(decisionUrl(target, path), {
      method: payload ? 'POST' : 'GET', headers, redirect: 'error',
      body: JSON.stringify(payload),
      signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
    });
    if (response.ok) return await response.json();
    await response.body?.cancel();
    throw new DecisionError(`The decision server returned HTTP ${response.status}.`,
      response.status === 429 ? 429 : 502);
  } catch (err) {
    signal?.throwIfAborted();
    // Provider bodies and transport messages can contain credentials or input.
    const failure = err instanceof DecisionError ? err : deadline.aborted
      ? new DecisionError(`Decision request timed out after ${timeout} ms.`, 504)
      : new DecisionError('Could not read the decision server response.', 502);
    if (payload) throw failure;
    const scope = decisionProviders[provider].label;
    recordConsoleLog({
      category: 'error', level: 'error', scope,
      title: `${scope} model discovery failed`, summary: failure.message,
      details: { status: failure.status, code: err.cause?.code },
    });
    throw failure;
  }
}

export async function listModels(target, signal) {
  const { provider } = target;
  if (provider === 'chat') return chatModels(target.chatConnectionId);
  const adapter = decisionAdapters[provider];
  const names = [];
  let path = adapter.models;
  do {
    const page = await request(provider, target, path, signal);
    names.push(...adapter.names(page));
    path = provider === 'gemini' && page.nextPageToken
      ? `${adapter.models}?${new URLSearchParams({ pageToken: page.nextPageToken })}`
      : null;
  } while (path);
  return names;
}

async function nativeDecision(provider, target, input, questions, signal) {
  const adapter = decisionAdapters[provider];
  const { answers } = await request(provider, target, adapter.path, signal, {
    model: target.defaultModel, ...adapter.encode(input, questions),
  });
  return { answers: normalizeAnswers(provider, answers) };
}

function logState(input) {
  if (typeof input === 'string') return input;
  return input.map(({ type, text, value, mimeType }) => {
    if (type === 'text') return { type, text };
    if (type === 'json') return { type, value };
    return { type, mimeType };
  });
}

/**
 * @param {import('../../src/core/api/decisionContract.js').DecisionRequest} body
 * @param {AbortSignal} [signal]
 * @returns {Promise<import('../../src/core/api/decisionContract.js').DecisionResult>}
 */
export async function decide(body, signal) {
  const saved = readDecisionTarget(body?.connectionId, body?.provider);
  const { provider } = saved;
  const { questions, input, selection, headers } = body;
  signal?.throwIfAborted();
  const chat = provider === 'chat';
  const target = chat ? chatDecisionTarget(saved, selection) : resolveTarget(saved);
  const requestedModel = chat ? target.upstreamModelId : target.defaultModel;
  const connectionName = chat ? target.connectionName : saved.name;
  const protocol = chat ? target.protocol : provider;
  const route = `${connectionName} → ${requestedModel}`;
  const count = Object.keys(questions).length;
  const details = {
    mode: 'decision', provider, protocol, requestedModel, connectionName,
    decisionConnection: saved.name, endpoint: logEndpoint(provider, target),
  };
  const badges = [{ label: protocol.toUpperCase(), tone: 'neutral' }];
  const entry = recordConsoleLog({
    category: 'prompt', scope: 'Decision Request',
    title: `Evaluating DECISION via ${route}`,
    summary: `${count} question${count === 1 ? '' : 's'}` +
      (chat ? ` via ${saved.name}` : ''),
    badges: [...badges, { label: 'IN PROGRESS', tone: 'accent' }],
    details: {
      ...details, ...logStatus('in_progress', 'IN PROGRESS'),
      decision: { state: logState(input), questions },
    },
  });
  const start = performance.now();
  const finish = (status, label, tone) => {
    const durationMs = Math.round(performance.now() - start);
    const final = { ...logStatus(status, label), durationMs, requestId: entry.id };
    const timed = [...badges, { label: `${durationMs} ms` }];
    updateConsoleLog(entry.id, {
      badges: [...timed, { label, tone }], detailsPatch: final,
    });
    return { badges: timed, details: { ...details, ...final } };
  };

  let result;
  try {
    result = chat ? await decideWithChat(target, input, questions, signal, headers)
      : await nativeDecision(provider, target, input, questions, signal);
  } catch (error) {
    const stopped = signal?.aborted || error?.name === 'AbortError';
    const scope = decisionProviders[provider].label;
    const operation = provider === 'typesafe' ? 'SystemOne' : 'decision';
    recordConsoleLog(stopped ? {
      category: 'output', level: 'warn', scope: 'Decision Output',
      title: `Stopped DECISION from ${route}`, summary: 'Decision stopped.',
      ...finish('stopped', 'STOPPED', 'warn'),
    } : {
      category: 'error', level: 'error', scope,
      title: `${scope} ${operation} failed: ${route}`,
      summary: error instanceof DecisionError ? error.message : 'Decision failed.',
      ...finish('error', 'FAILED', 'danger'),
    });
    throw error;
  }

  const completed = finish('finished', 'FINISHED', 'ok');
  recordConsoleLog({
    category: 'output', level: 'success', scope: 'Decision Output',
    title: `Completed DECISION from ${route}`, badges: completed.badges,
    details: { ...completed.details, decision: result },
  });
  return result;
}
