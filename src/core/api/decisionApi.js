import { apiFetchJson } from './apiClient.js';

const root = '/api/decisions-plugin';
const connections = `${root}/connections`;
const connection = (id) => `${connections}/${encodeURIComponent(id)}`;

/**
 * @param {import('../chats/decisionContract.js').DecisionRequest} body
 * @param {AbortSignal} [signal]
 * @returns {Promise<import('../chats/decisionContract.js').DecisionResult>}
 */
function decide(body, signal) {
  return apiFetchJson(`${root}/decide`, { method: 'POST', body, signal });
}

export const decisionApi = {
  status: (id, signal) => apiFetchJson(connection(id), { signal }),
  save: (id, body, signal) => apiFetchJson(id ? connection(id) : connections, {
    method: id ? 'PUT' : 'POST', body, signal,
  }),
  remove: (id, signal) => apiFetchJson(connection(id), {
    method: 'DELETE', signal,
  }),
  models: (id, draft, signal) => apiFetchJson(`${root}/models`, {
    method: 'POST', body: { ...draft, connectionId: id || undefined }, signal,
  }),
  select: (connectionId) => apiFetchJson(`${root}/select`, {
    method: 'POST', body: { connectionId },
  }),
  decide,
};
