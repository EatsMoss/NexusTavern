import { apiFetchJson } from '@core/api/apiClient.js';

export function fetchRegexWorkspace() {
  return apiFetchJson('/api/regex');
}

export function saveRegexScripts({ scripts = [], masterEnabled } = {}) {
  return apiFetchJson('/api/regex/scripts', {
    method: 'PUT',
    body: { scripts, ...(typeof masterEnabled === 'boolean' ? { masterEnabled } : {}) },
  });
}

export function patchRegexMasterSwitch(masterEnabled) {
  return apiFetchJson('/api/regex/master', {
    method: 'PATCH', body: { masterEnabled: Boolean(masterEnabled) },
  });
}

export function saveRegexFoldersMeta({ folders = [], assignments = {} } = {}) {
  return apiFetchJson('/api/regex/folders', { method: 'PUT', body: { folders, assignments } });
}

export function toggleRegexRuleBinding({ scriptId, type, target }) {
  return apiFetchJson('/api/regex/bindings', { method: 'PATCH', body: { scriptId, type, target } });
}

export function executeRegexOnBackend(payload = {}) {
  return apiFetchJson('/api/regex/execute', {
    method: 'POST',
    body: payload,
  });
}