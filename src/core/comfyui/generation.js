import { buildComfySnapshot, resolveComfySettings, validateComfySettings } from './fields.js';
import { normalizeComfyPrefixes } from './presentation.js';
import { GENERATE_IMAGE_TOOL } from '../tools/imageTool.js';

export const MAX_FINAL_PROMPT_LENGTH = 1016001;

export function validateComfyFinalPrompts(prompts) {
  for (const role of ['positive', 'negative']) {
    if (typeof prompts?.[role] !== 'string' || prompts[role].length > MAX_FINAL_PROMPT_LENGTH) throw new Error('Invalid final image prompt.');
  }
  if (!prompts.positive.trim()) throw new Error('The final positive prompt must not be empty.');
}

// Preparation applies prefixes once; reviewed prompts are already final values.
export function prepareComfyPrompts(args, prefixes = {}) {
  if (!args || typeof args !== 'object' || Array.isArray(args)) throw new Error('Tool arguments must be an object.');
  GENERATE_IMAGE_TOOL.validateArguments(args);
  const normalized = normalizeComfyPrefixes(prefixes);
  const combine = (prefix, prompt) => [prefix.trim(), prompt.trim()].filter(Boolean).join('\n');
  return {
    positive: combine(normalized.positive, args.positive_prompt),
    negative: combine(normalized.negative, args.negative_prompt || ''),
  };
}

export function buildComfyGenerationSnapshot(imported, definitions, settings, prompts) {
  const validated = validateComfySettings(imported, definitions, resolveComfySettings(imported, settings));
  if (!validated.bindings.positive) throw new Error('Choose a positive prompt binding before generation.');
  validateComfyFinalPrompts(prompts);
  const snapshot = buildComfySnapshot(imported, definitions, validated);
  for (const role of ['positive', 'negative']) {
    const ref = validated.bindings[role];
    if (ref) snapshot[ref.nodeId].inputs[ref.inputName] = prompts[role];
  }
  return snapshot;
}