import { apiFetchJson } from '@core/api/apiClient.js';

export async function fetchMediaFolders({ scenarioFolder = '', signal } = {}) {
  const qs = scenarioFolder ? `?scenarioFolder=${encodeURIComponent(scenarioFolder)}` : '';
  const data = await apiFetchJson(`/api/media/folders${qs}`, { signal });
  return Array.isArray(data?.folders) ? data.folders : [];
}

export async function createMediaFolder(name) {
  const data = await apiFetchJson('/api/media/folders', {
    method: 'POST',
    body: { name },
  });
  return data?.folder || null;
}

export async function fetchMediaItems(folder, { sort = 'dateDesc', signal } = {}) {
  const params = new URLSearchParams({
    folder: String(folder || ''),
    sort: String(sort || 'dateDesc'),
  });
  const data = await apiFetchJson(`/api/media/items?${params.toString()}`, { signal });
  return {
    folder: data?.folder || folder,
    items: Array.isArray(data?.items) ? data.items : [],
  };
}

export async function uploadMediaItems(folder, items) {
  return apiFetchJson('/api/media/upload', {
    method: 'POST',
    body: { folder, items },
  });
}

export async function deleteMediaItems(folder, files) {
  return apiFetchJson('/api/media/items', {
    method: 'DELETE',
    body: { folder, files: Array.isArray(files) ? files : [files] },
  });
}

export async function moveMediaItems(fromFolder, toFolder, files) {
  return apiFetchJson('/api/media/move', {
    method: 'POST',
    body: { fromFolder, toFolder, files: Array.isArray(files) ? files : [files] },
  });
}

export function readFileAsDataUrl(file) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader();
    reader.onload = () => resolve(String(reader.result || ''));
    reader.onerror = () => reject(new Error(`Failed to read "${file?.name || 'file'}"`));
    reader.readAsDataURL(file);
  });
}
