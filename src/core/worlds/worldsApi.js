import { apiFetchJson } from '@core/api/apiClient.js';
import { downloadZipResponse } from '@core/utils/downloadZip.js';

export async function downloadAllWorldBooksZip() {
  const response = await apiFetchJson('/api/worlds/export-zip', { method: 'POST' });
  return downloadZipResponse(response, 'lorebooks.zip');
}

export async function fetchWorldsOverview() {
  return apiFetchJson('/api/worlds');
}

/** Read-only: never starts indexing or requests an embedding from a provider. */
export async function fetchWorldRetrievalStatus({ name = '', signal } = {}) {
  const query = name ? `?name=${encodeURIComponent(name)}` : '';
  return apiFetchJson(`/api/worlds/retrieval-status${query}`, { signal, cache: 'no-store' });
}

export async function fetchWorldBook(worldName) {
  return apiFetchJson(`/api/worlds/${encodeURIComponent(worldName)}`);
}

export function fetchWorldEmbeddingStatus(worldName, { signal } = {}) {
  return apiFetchJson(`/api/worlds/${encodeURIComponent(worldName)}/embedding-status`, { signal, cache: 'no-store' });
}

export function startWorldEmbeddingIndex(worldName, { signal } = {}) {
  return apiFetchJson(`/api/worlds/${encodeURIComponent(worldName)}/embedding-index`, { method: 'POST', signal });
}

export async function createWorldBook({
  name,
  entries = [],
  libraryFolder = '',
  coverImage = '',
} = {}) {
  return apiFetchJson('/api/worlds', {
    method: 'POST',
    body: { name, entries, libraryFolder, coverImage },
  });
}

export async function saveWorldBook(worldName, { entries, rawBookExtra } = {}) {
  return apiFetchJson(`/api/worlds/${encodeURIComponent(worldName)}`, {
    method: 'PUT',
    body: { entries, rawBookExtra },
  });
}

export async function patchWorldBookOrganization(worldName, orgPatch = {}) {
  return apiFetchJson(`/api/worlds/${encodeURIComponent(worldName)}/organization`, {
    method: 'PATCH',
    body: orgPatch,
  });
}

export async function mutateWorldLibraryFolder({
  action = 'rename',
  folderName = '',
  newFolderName = '',
} = {}) {
  return apiFetchJson('/api/worlds/library-folders', {
    method: 'POST',
    body: { action, folderName, newFolderName },
  });
}

export async function reorderWorldLibrary(updates = []) {
  return apiFetchJson('/api/worlds/reorder-library', {
    method: 'POST',
    body: { updates },
  });
}

export async function renameWorldBook(worldName, newName) {
  return apiFetchJson(`/api/worlds/${encodeURIComponent(worldName)}/rename`, {
    method: 'POST',
    body: { newName },
  });
}

export async function duplicateWorldBook(worldName, newName = '') {
  return apiFetchJson(`/api/worlds/${encodeURIComponent(worldName)}/duplicate`, {
    method: 'POST',
    body: { newName },
  });
}

export async function deleteWorldBook(worldName) {
  return apiFetchJson(`/api/worlds/${encodeURIComponent(worldName)}`, {
    method: 'DELETE',
  });
}

export async function importWorldBooks(items = [], { overwrite = false } = {}) {
  return apiFetchJson('/api/worlds/import', {
    method: 'POST',
    body: { items, overwrite },
  });
}

export async function updateWorldScanSettings(patch = {}) {
  return apiFetchJson('/api/worlds/settings', {
    method: 'PUT',
    body: patch,
  });
}

export async function transferEntriesBetweenWorlds({
  sourceWorld,
  targetWorld,
  entryUids = [],
  mode = 'copy', // 'copy' | 'move'
} = {}) {
  return apiFetchJson('/api/worlds/transfer-entries', {
    method: 'POST',
    body: { sourceWorld, targetWorld, entryUids, mode },
  });
}
