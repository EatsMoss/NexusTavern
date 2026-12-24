import { apiFetchJson } from './apiClient.js';

/** @import { SystemOneRequest, SystemOneResult, Questions, TypeSafeClientConfig } from '@typesafe-ai/sdk' */
/** @typedef {Pick<TypeSafeClientConfig, 'baseURL' | 'defaultModel' | 'apiKey'>} Draft */

export const typeSafeApi = {
  status: (signal) => apiFetchJson('/api/typesafe/status', { signal }),
  /** @param {Draft} body @param {AbortSignal} [signal] */
  save: (body, signal) => apiFetchJson('/api/typesafe/config', {
    method: 'PUT', body, signal,
  }),
  remove: (signal) => apiFetchJson('/api/typesafe/config', {
    method: 'DELETE', signal,
  }),
  /** @param {Draft} body @param {AbortSignal} [signal] */
  models: (body, signal) => apiFetchJson('/api/typesafe/models', {
    method: 'POST', body, signal,
  }),
  /**
   * @template {Questions} Q
   * @param {Pick<SystemOneRequest<Q>, 'state' | 'questions'>} body
   * @param {AbortSignal} [signal]
   * @returns {Promise<SystemOneResult<Q>>}
   */
  decide: (body, signal) => apiFetchJson('/api/typesafe/decide', {
    method: 'POST', body, signal,
  }),
};
