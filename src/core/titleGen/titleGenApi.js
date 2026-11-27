import { apiFetchJson } from '@core/api/apiClient.js';

export async function fetchTitleGenConfig() {
  return apiFetchJson('/api/title-generator');
}

export async function updateTitleGenConfig(patch = {}) {
  return apiFetchJson('/api/title-generator', {
    method: 'PUT',
    body: patch,
  });
}

export async function resetTitleGenConfig(body = {}) {
  return apiFetchJson('/api/title-generator/reset', {
    method: 'POST',
    body,
  });
}

export async function requestGeneratedChatTitle({
  avatar,
  file,
  kind = 'branch',
  previousTitle = '',
  isGroup = false,
} = {}) {
  return apiFetchJson('/api/title-generator/generate', {
    method: 'POST',
    body: {
      avatar,
      file,
      kind,
      previousTitle,
      isGroup: Boolean(isGroup),
    },
  });
}
