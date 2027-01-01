import { apiFetchJson } from './apiClient.js';
import { COMFY_PNG_LIMIT, COMFY_METADATA_LIMIT } from '../comfyui/workflow.js';
import { parseComfyApiJson } from '../comfyui/jsonImport.js';

export const fetchComfyConfig = (signal) => apiFetchJson('/api/comfyui', { signal });
export const selectComfyImageSwipe = (body, signal) => apiFetchJson('/api/comfyui/image-variant', { method: 'POST', body, signal });
export const updateComfyImagePrompt = (body, signal) => apiFetchJson('/api/comfyui/image-prompt', { method: 'PUT', body, signal });
export const updateComfyConfig = (body, signal) => apiFetchJson('/api/comfyui', { method: 'PUT', body, signal });
export const connectComfyServer = (address, signal) => apiFetchJson('/api/comfyui/connect', { method: 'POST', body: { address }, signal });
export const saveComfyWorkflow = (importedAt, settings, signal) => apiFetchJson('/api/comfyui/workflow', { method: 'PUT', body: { importedAt, settings }, signal });

export async function importComfyFile(file, signal) {
  if (!file || typeof file.name !== 'string') throw new Error('Choose an original ComfyUI PNG or API Format JSON file.');
  if (file.name.toLowerCase().endsWith('.json')) {
    if (file.size > COMFY_METADATA_LIMIT) throw new Error('Workflow JSON files must be no larger than 8 MB.');
    const jsonText = await file.text();
    parseComfyApiJson(jsonText);
    return apiFetchJson('/api/comfyui/import', { method: 'POST', body: { filename: file.name, jsonText }, signal });
  }
  if (file.size > COMFY_PNG_LIMIT || !file.name.toLowerCase().endsWith('.png')) throw new Error('Choose an original PNG (up to 20 MB) or API Format JSON (up to 8 MB).');
  const bytes = new Uint8Array(await file.arrayBuffer());
  let binary = '';
  for (let offset = 0; offset < bytes.length; offset += 16384) binary += String.fromCharCode(...bytes.subarray(offset, offset + 16384));
  return apiFetchJson('/api/comfyui/import', { method: 'POST', body: { filename: file.name, pngBase64: btoa(binary) }, signal });
}