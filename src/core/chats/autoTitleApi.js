import { apiFetchJson } from '@core/api/apiClient.js';

export async function fetchAutoTitleState() {
  return apiFetchJson('/api/auto-title');
}

export async function updateAutoTitleState(patch = {}) {
  return apiFetchJson('/api/auto-title', {
    method: 'PUT',
    body: patch,
  });
}

export async function resetAutoTitleState({ enabled } = {}) {
  return apiFetchJson('/api/auto-title/reset', {
    method: 'POST',
    body: typeof enabled === 'boolean' ? { enabled } : {},
  });
}
