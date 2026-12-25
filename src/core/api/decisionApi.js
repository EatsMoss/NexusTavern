import { apiFetchJson } from './apiClient.js';

const root = '/api/hub/decisions';
const connections = `${root}/connections`;
const connection = (id) => `${connections}/${encodeURIComponent(id)}`;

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
};
