export const COMFY_PARAMETER_ORDER = [
  'aspect_ratio', 'megapixels', 'scheduler', 'sampler_name', 'cfg', 'steps', 'seed', 'noise_seed', 'denoise', 'batch_size',
];

export const COMFY_PARAMETER_LABELS = {
  aspect_ratio: 'Ratio', megapixels: 'Megapixels', scheduler: 'Scheduler', sampler_name: 'Sampler',
  cfg: 'CFG', steps: 'Steps', seed: 'Seed', noise_seed: 'Seed', denoise: 'Denoise', batch_size: 'Batch size',
};

export function groupComfyControls(nodes) {
  const fields = nodes.flatMap((node) => node.fields.map((field) => ({ ...field, title: node.title, classType: node.classType })));
  const parameters = COMFY_PARAMETER_ORDER.flatMap((name) => fields.filter((field) => field.inputName === name && !['link', 'readonly'].includes(field.kind)));
  const used = new Set(parameters.map((field) => field.key));
  const models = fields.filter((field) => !used.has(field.key) && /Loader$|LoraLoader/.test(field.classType) && !['link', 'readonly'].includes(field.kind));
  models.forEach((field) => used.add(field.key));
  // Text encoders belong to the generation pipeline, not the settings editor.
  const additional = fields.filter((field) => !used.has(field.key) && !['link', 'readonly'].includes(field.kind)
    && !(field.type === 'STRING' && (/TextEncode/.test(field.classType) || field.kind === 'textarea'))
    && !['width', 'height'].includes(field.inputName));
  return { parameters, models, additional };
}

function roundToEven(value) {
  const floor = Math.floor(value);
  return value - floor === 0.5 ? (floor % 2 === 0 ? floor : floor + 1) : Math.round(value);
}

export function calculateComfyResolution(ratio, megapixels, multiple) {
  const match = /^(\d+):(\d+)(?:\s|$)/.exec(String(ratio));
  const mp = Number(megapixels);
  const step = Number(multiple);
  if (!match || !Number.isFinite(mp) || mp <= 0 || !Number.isSafeInteger(step) || step <= 0) return null;
  const w = Number(match[1]);
  const h = Number(match[2]);
  if (!w || !h) return null;
  const scale = Math.sqrt(mp * 1024 * 1024 / (w * h));
  return { width: roundToEven(w * scale / step) * step, height: roundToEven(h * scale / step) * step };
}

export function resolveComfyDimensions(imported, values = {}) {
  const prompt = imported?.prompt || {};
  const read = (id, name) => Object.hasOwn(values, JSON.stringify([id, name])) ? values[JSON.stringify([id, name])] : prompt[id]?.inputs[name];
  return Object.entries(prompt).filter(([, node]) => node.class_type === 'EmptyLatentImage').map(([id]) => {
    const width = read(id, 'width');
    const height = read(id, 'height');
    if (Array.isArray(width) && Array.isArray(height) && width[0] === height[0] && width[1] === 0 && height[1] === 1
      && prompt[width[0]]?.class_type === 'ResolutionSelector') {
      const source = width[0];
      return { nodeId: id, ...calculateComfyResolution(read(source, 'aspect_ratio'), read(source, 'megapixels'), read(source, 'multiple')) };
    }
    return { nodeId: id, width: typeof width === 'number' ? width : null, height: typeof height === 'number' ? height : null };
  });
}

export function normalizeComfyPrefixes(value = {}) {
  const result = {};
  for (const role of ['positive', 'negative']) {
    const text = value[role] ?? '';
    if (typeof text !== 'string' || text.length > 1000000) throw new Error('Prefixes must be text no longer than 1,000,000 characters.');
    result[role] = text;
  }
  return result;
}