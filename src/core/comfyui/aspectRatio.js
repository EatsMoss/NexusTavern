import { describeComfyFields, fieldKey, parseComfyFieldValue, resolveComfySettings, validateComfySettings } from './fields.js';

export function normalizeComfyAspectRatio(value) {
  if (value === 'auto') return value;
  if (typeof value !== 'string' || value.length > 32 || !/^[1-9]\d{0,3}:[1-9]\d{0,3}$/.test(value)) throw new Error('Invalid image aspect ratio.');
  const [width, height] = value.split(':').map(Number);
  const gcd = (a, b) => b ? gcd(b, a % b) : a;
  const divisor = gcd(width, height);
  return `${width / divisor}:${height / divisor}`;
}

/** Only a single verified resolution selector feeding latent dimensions is eligible. */
export function describeComfyAspectRatio(imported, definitions = {}) {
  const prompt = imported?.prompt || {};
  const sources = new Set(Object.values(prompt).filter((node) => node.class_type === 'EmptyLatentImage')
    .flatMap((node) => {
      const { width, height } = node.inputs;
      return Array.isArray(width) && Array.isArray(height) && width[0] === height[0]
        && width[1] === 0 && height[1] === 1 && prompt[width[0]]?.class_type === 'ResolutionSelector' ? [width[0]] : [];
    }));
  if (sources.size !== 1) return null;
  const nodeId = [...sources][0];
  const field = describeComfyFields(imported, definitions).find((node) => node.nodeId === nodeId)
    ?.fields.find((item) => item.inputName === 'aspect_ratio' && item.kind === 'combo');
  if (!field) return null;
  const options = field.options.flatMap((option) => {
    const match = /^(\d+:\d+)(?:\s|$)/.exec(String(option));
    if (!match) return [];
    try { return [{ value: normalizeComfyAspectRatio(match[1]), label: String(option), workflowValue: option }]; }
    catch { return []; }
  }).filter((option, index, all) => all.findIndex((item) => item.value === option.value) === index);
  return options.length ? { nodeId, inputName: 'aspect_ratio', options } : null;
}

export function applyComfyAspectRatio(config, definitions, requestedRatio) {
  const manual = normalizeComfyAspectRatio(config.generationAspectRatio || 'auto');
  const ratio = manual !== 'auto' ? manual : requestedRatio ? normalizeComfyAspectRatio(requestedRatio) : 'auto';
  if (ratio === 'auto') return config;
  const capability = describeComfyAspectRatio(config.imported, definitions);
  const option = capability?.options.find((item) => item.value === ratio);
  if (!option) throw new Error('The requested aspect ratio is not supported by this workflow. Reconnect or choose Auto.');
  const settings = resolveComfySettings(config.imported, config.workflowSettings);
  const field = describeComfyFields(config.imported, definitions).find((node) => node.nodeId === capability.nodeId)
    .fields.find((item) => item.inputName === capability.inputName);
  const value = parseComfyFieldValue(field, option.workflowValue);
  const workflowSettings = validateComfySettings(config.imported, definitions, { ...settings,
    values: { ...settings.values, [fieldKey(capability.nodeId, capability.inputName)]: value } });
  return { ...config, workflowSettings };
}