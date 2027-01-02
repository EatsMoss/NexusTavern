import { apiFetchJson } from '@core/api/apiClient.js';

export async function undoAssistantAgentAction(undoPayload) {
  return apiFetchJson('/api/assistant/undo-action', {
    method: 'POST',
    body: { undo: undoPayload },
  });
}
