import { describeComfyFields, fieldKey, resolveComfySettings, validateComfySettings } from './fields.js';

export const DEFAULT_COMFY_SWIPE_OPTIONS = Object.freeze({ randomSeedOnSwipe: true, limitGeneratedImageHeight: true });

export function prepareComfySwipeConfig(config, plugin, definitions, randomInteger) {
  if (!plugin?.snapshot || !plugin.prompts) throw new Error('The image variant has no saved generation snapshot.');
  const imported = { prompt: structuredClone(plugin.snapshot) };
  const workflowSettings = plugin.bindings ? { values: {}, bindings: plugin.bindings } : resolveComfySettings(imported, null);
  const validated = validateComfySettings(imported, definitions, workflowSettings);
  if (config.randomSeedOnSwipe !== false) {
    const fields = describeComfyFields(imported, definitions).flatMap((node) => node.fields);
    for (const ref of validated.bindings.seeds) {
      const field = fields.find((item) => item.key === fieldKey(ref.nodeId, ref.inputName));
      const min = Math.max(0, Math.ceil(field.config.min ?? 0));
      const max = Math.min(4294967295, Math.floor(field.config.max ?? 4294967295));
      if (!Number.isSafeInteger(min) || !Number.isSafeInteger(max) || min > max) throw new Error('The seed binding has an unsupported range.');
      validated.values[field.key] = randomInteger(min, max + 1);
    }
  }
  return { ...config, imported, workflowSettings: validated };
}

export function forceComfyImageCall(payload, protocol) {
  if (protocol === 'openai') payload.tool_choice = { type: 'function', function: { name: 'generate_image' } };
  else if (protocol === 'anthropic') payload.tool_choice = { type: 'tool', name: 'generate_image' };
  else payload.toolConfig = { functionCallingConfig: { mode: 'ANY', allowedFunctionNames: ['generate_image'] } };
}

export function createSavedImageToolTurn(protocol, prompts) {
  const args = { positive_prompt: prompts.positive, negative_prompt: prompts.negative || '' };
  const id = 'saved-image-swipe';
  return { text: '', calls: [{ id, name: 'generate_image', arguments: args }],
    ...(protocol === 'anthropic' ? { blocks: [{ type: 'tool_use', id, name: 'generate_image', input: args }] } : {}),
    ...(protocol === 'gemini' ? { parts: [{ functionCall: { name: 'generate_image', args } }] } : {}),
  };
}