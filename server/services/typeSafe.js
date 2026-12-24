import { TypeSafeClient } from '@typesafe-ai/sdk';
import { readTypeSafeTarget } from './apiHubStore.js';

/** @import { Questions, SystemOneRequest, TypeSafeClientConfig } from '@typesafe-ai/sdk' */
/** @typedef {Pick<TypeSafeClientConfig, 'baseURL' | 'apiKey' | 'defaultModel'>} Target */

export class InputError extends Error {}

/** @param {Partial<Target> | null} draft @param {Target | null} saved */
export function resolveTarget(draft, saved, discovery = false) {
  const url = draft?.baseURL && URL.parse(draft.baseURL);
  if (!url || !['https:', 'http:'].includes(url.protocol) ||
      url.username || url.password || url.search || url.hash) {
    throw new InputError('Use an HTTP(S) root without credentials, query or fragment.');
  }

  const baseURL = url.href;
  const apiKey = draft.apiKey?.trim() ||
    (saved?.baseURL === baseURL && saved.apiKey);
  if (!apiKey) throw new InputError('Enter a key for this endpoint.');

  const defaultModel = draft.defaultModel?.trim();
  if (!discovery && !defaultModel) throw new InputError('Select a model.');
  return { baseURL, apiKey, defaultModel };
}

function clientFor(target) {
  return new TypeSafeClient({
    ...target,
    logLevel: 'off',
    fetch: (url, init) => fetch(url, { ...init, redirect: 'error' }),
  });
}

export async function listModels(draft, saved, signal) {
  const client = clientFor(resolveTarget(draft, saved, true));
  const models = await client.models.list({ signal });
  return models.map(({ name }) => name);
}

/**
 * @template {Questions} Q
 * @param {Omit<SystemOneRequest<Q>, 'model'>} request
 * @param {AbortSignal} [signal]
 * @param {Target | null} [target]
 */
export function decide(request, signal, target = readTypeSafeTarget()) {
  const client = clientFor(resolveTarget(target, null));
  const { state, questions, assets } = request;
  return client.systemOne({ state, questions, assets }, { signal });
}
