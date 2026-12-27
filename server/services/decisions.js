import {
  checkProvider, DecisionError, decisionProviders,
} from '../../src/core/api/decisionContract.js';
import { StoreError } from '../utils/safeWriteFile.js';
import { readDecisionTarget } from './decisionsStore.js';
import {
  chatDecisionTarget, chatModels, decideWithChat,
} from './chatDecisions.js';
import {
  recordConsoleLog, resolveStreamingLogState, updateConsoleLog,
} from './consoleLogger.js';
import { gemini, normalizeAnswers, openAi, systemOne } from './decisionAdapters.js';
import {
  buildHeadersForProtocol, CONNECT_TIMEOUT_MS, NON_STREAM_CONNECT_TIMEOUT_MS,
  resolveRequestUrlForTarget,
} from './llmProviderAdapters.js';

// Chat uses the generation pipeline instead of a native decision endpoint.
const encode = { typesafe: systemOne, gemini, openai: openAi };

// Validate drafts at save or discovery. Execution uses the saved target only.
export function resolveTarget(draft = {}, saved, discovery = false) {
  const provider = saved?.provider ?? draft?.provider;
  if (!saved) checkProvider(provider);
  const name = draft.name ?? saved?.name;
  if (provider === 'chat') {
    const chatConnectionId = draft.chatConnectionId ?? saved?.chatConnectionId ?? '';
    const defaultModel = draft.defaultModel ?? saved?.defaultModel ?? '';
    if (!discovery && Boolean(chatConnectionId) !== Boolean(defaultModel)) {
      throw new DecisionError('Select both a chat connection and a model.');
    }
    return { provider, name, chatConnectionId, defaultModel };
  }

  const url = typeof draft.baseURL === 'string' && URL.parse(draft.baseURL);
  if (!url || !['https:', 'http:'].includes(url.protocol) ||
      url.username || url.password || url.search || url.hash) {
    throw new DecisionError('Use an HTTP(S) root without credentials, query or fragment.');
  }
  // Never forward a stored credential to a different endpoint.
  const baseURL = url.href;
  const apiKey = (typeof draft.apiKey === 'string' && draft.apiKey.trim()) ||
    (saved?.baseURL === baseURL && saved.apiKey);
  if (!apiKey) throw new DecisionError('Enter a key for this endpoint.');
  const defaultModel = typeof draft.defaultModel === 'string'
    ? draft.defaultModel.trim() : '';
  if (!discovery && !defaultModel) throw new DecisionError('Select a model.');
  return { provider, name, baseURL, apiKey, defaultModel };
}

// Keep raw exceptions for callers. Provider bodies and parser messages can
// contain private input, so expose only local diagnostics and transport codes.
export function decisionFailure(error) {
  if (error instanceof DecisionError || error instanceof StoreError) return error;
  if (error instanceof AggregateError && error.errors.length) {
    return decisionFailure(error.errors[0]);
  }
  const status = error.httpStatus ?? error.cause?.httpStatus;
  if (status) {
    return new DecisionError(`Chat provider returned HTTP ${status}.`,
      status === 429 ? 429 : 502);
  }
  if (status === 0 || error.name === 'TimeoutError') {
    return new DecisionError('The provider request timed out.', 504);
  }
  if (error instanceof SyntaxError) {
    return new DecisionError('Invalid JSON in the provider response.', 502);
  }
  const code = error.cause?.code ?? error.code;
  if (code) return new DecisionError(`Decision request failed: ${code}.`,
    error.syscall && error.path ? 500 : 502);
  if (error.proxyOffline) return new DecisionError('Chat proxy offline.', 502);
  return new DecisionError(`Unexpected ${error.name} in the decision request.`, 500);
}

function endpoint({ baseURL }, path) {
  // A root such as /proxy must survive relative URL resolution.
  return new URL(path, baseURL.endsWith('/') ? baseURL : `${baseURL}/`);
}

async function request(target, url, signal, payload) {
  const headers = buildHeadersForProtocol(
    { protocol: target.provider, connectionType: 'official_api' },
    target.apiKey, { stream: false },
  );
  if (payload?.assets) headers['TypeSafe-Danger-Zone-Images'] = 'true';
  const timeout = payload ? NON_STREAM_CONNECT_TIMEOUT_MS : CONNECT_TIMEOUT_MS;
  const deadline = AbortSignal.timeout(timeout);
  const response = await fetch(url, {
    method: payload ? 'POST' : 'GET', headers, redirect: 'error',
    body: JSON.stringify(payload),
    signal: signal ? AbortSignal.any([signal, deadline]) : deadline,
  });
  if (response.ok) return response.json();
  await response.body?.cancel();
  throw new DecisionError(`The decision server returned HTTP ${response.status}.`,
    response.status === 429 ? 429 : 502);
}

export async function listModels(target, signal) {
  const { provider } = target;
  if (provider === 'chat') return chatModels(target.chatConnectionId);
  const path = provider === 'gemini' ? 'v1beta/models' : 'v1/models';
  const url = endpoint(target, path);
  try {
    const names = [];
    for (;;) {
      const page = await request(target, url, signal);
      const field = provider === 'openai' ? 'data' : 'models';
      if (!Array.isArray(page?.[field])) {
        throw new DecisionError(`Expected a ${field} array in the model response.`, 502);
      }
      if (provider === 'openai') return page.data.map(({ id }) => id);
      if (provider === 'typesafe') return page.models.map(({ name }) => name);
      // Only Gemini prefixes IDs and paginates this endpoint.
      names.push(...page.models.map(({ name }) => name.replace(/^models\//, '')));
      if (!page.nextPageToken) return names;
      url.searchParams.set('pageToken', page.nextPageToken);
    }
  } catch (error) {
    signal?.throwIfAborted();
    const scope = decisionProviders[provider].label;
    const failure = decisionFailure(error);
    recordConsoleLog({
      category: 'error', level: 'error', scope,
      title: `${scope} model discovery failed`, summary: failure.message,
      details: { status: failure.status, code: error.cause?.code },
    });
    throw error;
  }
}

function logStatus(status, label) {
  const streaming = resolveStreamingLogState({
    clientStream: false, upstreamStream: false, status,
  });
  return { status, streaming: {
    ...streaming, statusText: `decision request ${label.toLowerCase()}`,
  } };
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
  signal?.throwIfAborted();
  const saved = readDecisionTarget(body?.connectionId, body?.provider);
  const { provider } = saved;
  const { questions, input, selection, headers } = body ?? {};
  if (!questions || typeof questions !== 'object' || Array.isArray(questions)) {
    throw new DecisionError('Provide a question map.');
  }
  if (typeof input !== 'string' && !Array.isArray(input)) {
    throw new DecisionError('Provide text or a list of input blocks.');
  }
  const chat = provider === 'chat';
  if (!chat && !saved.apiKey) throw new DecisionError('Missing saved API key.');
  const target = chat ? chatDecisionTarget(saved, selection) : saved;
  const requestedModel = chat ? target.upstreamModelId : target.defaultModel;
  const connectionName = chat ? target.connectionName : saved.name;
  const protocol = chat ? target.protocol : provider;
  const route = `${connectionName} → ${requestedModel}`;
  const count = Object.keys(questions).length;
  const native = chat ? null : encode[provider](body);
  const url = chat
    ? new URL(resolveRequestUrlForTarget(target, { _upstreamStream: false }))
    : endpoint(target, native.path);
  const details = {
    mode: 'decision', provider, protocol, requestedModel, connectionName,
    decisionConnection: saved.name, endpoint: url.origin + url.pathname,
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
  // Update the prompt and link its outcome without copying the input.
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
    if (chat) {
      result = await decideWithChat(target, input, questions, signal, headers);
    } else {
      const response = await request(target, url, signal, {
        model: requestedModel, ...native.body,
      });
      result = { answers: normalizeAnswers(provider, response?.answers) };
    }
  } catch (error) {
    const stopped = signal?.aborted || error.name === 'AbortError';
    const scope = decisionProviders[provider].label;
    const operation = provider === 'typesafe' ? 'SystemOne' : 'decision';
    recordConsoleLog(stopped ? {
      category: 'output', level: 'warn', scope: 'Decision Output',
      title: `Stopped DECISION from ${route}`, summary: 'Decision stopped.',
      ...finish('stopped', 'STOPPED', 'warn'),
    } : {
      category: 'error', level: 'error', scope,
      title: `${scope} ${operation} failed: ${route}`,
      summary: decisionFailure(error).message,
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
