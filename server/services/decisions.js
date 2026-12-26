import { decisionProviders } from '../../src/core/api/decisionContract.js';
import { getDecisionState, readDecisionTarget } from './apiHubStore.js';
import { chatDecisionSettings, chatModels, decideWithChat } from './chatDecisions.js';
import { recordConsoleLog } from './consoleLogger.js';
import { decisionAdapters, normalizeAnswers } from './decisionAdapters.js';
import { DecisionError, decisionInput, decisionQuestions } from './decisionInput.js';
import {
  buildHeadersForProtocol, CONNECT_TIMEOUT_MS, NON_STREAM_CONNECT_TIMEOUT_MS,
} from './llmProviderAdapters.js';

export { DecisionError };

export function checkProvider(provider, requested = provider) {
  if (typeof provider !== 'string' || !Object.hasOwn(decisionProviders, provider)) {
    throw new DecisionError('Select a decision provider.');
  }
  if (requested !== provider) {
    throw new DecisionError('The connection uses a different provider.');
  }
}

export function byProvider(provider) {
  checkProvider(provider);
  const matches = getDecisionState().decisionConnections
    .filter((item) => item.provider === provider);
  if (matches.length > 1) {
    throw new DecisionError('Specify a decision connection ID.', 409);
  }
  return matches.length ? readDecisionTarget(matches[0].id) : null;
}

export function byId(id, provider) {
  const saved = readDecisionTarget(id);
  if (!saved) throw new DecisionError('Decision connection not found.', 404);
  checkProvider(saved.provider, provider);
  return saved;
}

export function resolveTarget(draft, saved, discovery = false) {
  if ((saved?.provider ?? draft?.provider) === 'chat') {
    return chatDecisionSettings(draft, saved, discovery);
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
  return { baseURL, apiKey, defaultModel };
}

async function request(provider, target, path, signal, payload) {
  const headers = buildHeadersForProtocol(
    { protocol: provider, connectionType: 'official_api' },
    target.apiKey, { stream: false },
  );
  if (payload?.assets) headers['TypeSafe-Danger-Zone-Images'] = 'true';
  const timeout = payload ? NON_STREAM_CONNECT_TIMEOUT_MS : CONNECT_TIMEOUT_MS;
  const deadline = AbortSignal.timeout(timeout);
  const url = new URL(target.baseURL);
  if (!url.pathname.endsWith('/')) url.pathname += '/';
  try {
    const response = await fetch(new URL(path, url), {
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
    const scope = decisionProviders[provider].label;
    const operation = !payload ? 'model discovery'
      : provider === 'typesafe' ? 'SystemOne' : 'request';
    recordConsoleLog({
      category: 'error', level: 'error', scope,
      title: `${scope} ${operation} failed`, summary: failure.message,
      details: { status: failure.status, code: err.cause?.code },
    });
    throw failure;
  }
}

export async function listModels(provider, target, signal) {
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

/**
 * @param {import('../../src/core/api/decisionContract.js').DecisionRequest} body
 * @param {AbortSignal} [signal]
 * @param {ReturnType<typeof import('./apiHubStore.js').resolveActiveGenerationTarget>} [chatTarget]
 * @returns {Promise<import('../../src/core/api/decisionContract.js').DecisionResult>}
 */
export async function decide(body, signal, chatTarget) {
  const saved = body?.connectionId !== undefined
    ? byId(body.connectionId, body.provider)
    : body?.provider !== undefined ? byProvider(body.provider)
      : readDecisionTarget(getDecisionState().activeDecisionConnectionId);
  if (!saved) throw new DecisionError('Select a decision connection first.');
  const { provider } = saved;
  const questions = decisionQuestions(body?.questions);
  const input = await decisionInput(provider, body.input);
  if (provider === 'chat') {
    return decideWithChat(saved, chatTarget, input, questions, signal);
  }
  const target = resolveTarget(saved);
  const adapter = decisionAdapters[provider];
  const { answers } = await request(provider, target, adapter.path, signal, {
    model: target.defaultModel, ...adapter.encode(input, questions),
  });
  return { answers: normalizeAnswers(provider, answers) };
}
