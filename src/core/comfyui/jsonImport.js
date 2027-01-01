import { COMFY_METADATA_LIMIT, validateComfyWorkflow } from './workflow.js';

export function parseComfyApiJson(text) {
  if (typeof text !== 'string' || !text.trim()) throw new Error('Choose a non-empty ComfyUI API Format JSON file.');
  if (text.length > COMFY_METADATA_LIMIT || new TextEncoder().encode(text).length > COMFY_METADATA_LIMIT) {
    throw new Error('Workflow JSON files must be no larger than 8 MB.');
  }
  let prompt;
  try { prompt = JSON.parse(text.replace(/^\uFEFF/, '')); }
  catch { throw new Error('Invalid workflow JSON. Export the workflow in API Format from ComfyUI.'); }
  if (!prompt || typeof prompt !== 'object' || Array.isArray(prompt)) throw new Error('Invalid executable ComfyUI graph. Export the workflow in API Format.');
  if (prompt && typeof prompt === 'object' && (Array.isArray(prompt.nodes) || Object.hasOwn(prompt, 'workflow'))) {
    throw new Error('This is an editor workflow JSON. Export the workflow in API Format from ComfyUI, or import an original generated PNG.');
  }
  return validateComfyWorkflow({ prompt });
}