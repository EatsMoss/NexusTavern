import { apiFetchJson } from './apiClient.js';

const paths = {
  typesafe: '/api/typesafe',
  gemini: '/api/hub/decisions/gemini',
  openai: '/api/hub/decisions/openai',
};

export const decisionApi = {
  status: (provider, signal) =>
    apiFetchJson(`${paths[provider]}/status`, { signal }),
  save: (provider, body, signal) =>
    apiFetchJson(`${paths[provider]}/config`, { method: 'PUT', body, signal }),
  remove: (provider, signal) =>
    apiFetchJson(`${paths[provider]}/config`, { method: 'DELETE', signal }),
  models: (provider, body, signal) =>
    apiFetchJson(`${paths[provider]}/models`, { method: 'POST', body, signal }),
};
