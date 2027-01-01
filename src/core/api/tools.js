import { apiFetchJson } from './apiClient.js';

export const fetchToolsConfig = (signal) => apiFetchJson('/api/tools', { signal });
export const updateToolsConfig = (enabled, signal) => apiFetchJson('/api/tools', {
  method: 'PUT', body: { enabled }, signal,
});