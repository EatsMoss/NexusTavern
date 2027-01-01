import { validateComfyWorkflow } from './workflow.js';

export const fieldKey = (nodeId, inputName) => JSON.stringify([nodeId, inputName]);
export const isComfyLink = (value, prompt) => Array.isArray(value) && value.length === 2 && typeof value[0] === 'string' && Number.isInteger(value[1]) && Object.hasOwn(prompt, value[0]);

export function describeComfyFields(imported, definitions = {}) {
  const prompt = imported?.prompt || {};
  return Object.entries(prompt).map(([nodeId, node]) => {
    const schema = Object.hasOwn(definitions, node.class_type) ? definitions[node.class_type] : null;
    const inputs = { ...schema?.input?.required, ...schema?.input?.optional };
    return {
      nodeId,
      title: node._meta?.title || schema?.display_name || node.class_type,
      classType: node.class_type,
      fields: Object.entries(node.inputs).map(([inputName, value]) => {
        const definition = inputs[inputName];
        const type = definition?.[0];
        const options = Array.isArray(type) ? type : type === 'COMBO' ? definition[1]?.options : null;
        const config = definition?.[1] || {};
        let kind = 'readonly';
        if (isComfyLink(value, prompt)) kind = 'link';
        else if (Array.isArray(options) && options.every((item) => ['string', 'number', 'boolean'].includes(typeof item)) && !config.multiselect) kind = 'combo';
        else if (type === 'STRING' && typeof value === 'string') kind = config.multiline ? 'textarea' : 'text';
        else if (['INT', 'FLOAT'].includes(type) && typeof value === 'number') kind = type === 'INT' && !Number.isSafeInteger(value) ? 'readonly' : 'number';
        else if (type === 'BOOLEAN' && typeof value === 'boolean') kind = 'boolean';
        return { key: fieldKey(nodeId, inputName), nodeId, inputName, value, type, kind, options, config };
      }),
    };
  });
}

export function inferComfyBindings(imported) {
  const prompt = imported?.prompt || {};
  const samplers = Object.entries(prompt).filter(([, node]) => ['KSampler', 'KSamplerAdvanced'].includes(node.class_type));
  const result = { positive: null, negative: null, seeds: [] };
  if (samplers.length !== 1) return result;
  const [nodeId, sampler] = samplers[0];
  for (const role of ['positive', 'negative']) {
    const link = sampler.inputs[role];
    if (isComfyLink(link, prompt) && link[1] === 0 && prompt[link[0]].class_type === 'CLIPTextEncode' && typeof prompt[link[0]].inputs.text === 'string') {
      result[role] = { nodeId: link[0], inputName: 'text' };
    }
  }
  const inputName = sampler.class_type === 'KSamplerAdvanced' ? 'noise_seed' : 'seed';
  if (Number.isSafeInteger(sampler.inputs[inputName])) result.seeds = [{ nodeId, inputName }];
  return result;
}

export function resolveComfySettings(imported, settings) {
  return settings || { values: {}, bindings: inferComfyBindings(imported) };
}

export function parseComfyFieldValue(field, raw) {
  let value = raw;
  if (field.kind === 'number') {
    if (typeof raw === 'string' && !raw.trim()) throw new Error('Enter a number.');
    value = Number(raw);
    if (!Number.isFinite(value)) throw new Error('Enter a finite number.');
    if (field.type === 'INT' && !Number.isSafeInteger(value)) throw new Error('Enter a safe integer (up to 9007199254740991).');
    if (typeof field.config.min === 'number' && value < field.config.min) throw new Error(`Minimum: ${field.config.min}.`);
    if (typeof field.config.max === 'number' && value > field.config.max) throw new Error(`Maximum: ${field.config.max}.`);
  } else if (field.kind === 'combo') {
    if (!field.options.some((option) => option === value)) throw new Error('This value is not available in ComfyUI.');
  } else if (['text', 'textarea'].includes(field.kind)) {
    if (typeof value !== 'string' || value.length > 1000000) throw new Error('Enter text no longer than 1,000,000 characters.');
  } else if (field.kind === 'boolean') {
    if (typeof value !== 'boolean') throw new Error('Enter a boolean value.');
  } else throw new Error('This input is read-only. Node links and custom values cannot be replaced.');
  return value;
}

export function validateComfySettings(imported, definitions, settings) {
  if (!imported?.prompt) throw new Error('An executable workflow is required.');
  if (!settings || typeof settings !== 'object' || !settings.values || Array.isArray(settings.values) || typeof settings.values !== 'object') throw new Error('Invalid workflow settings.');
  const fields = describeComfyFields(imported, definitions).flatMap((node) => node.fields);
  const byKey = new Map(fields.map((field) => [field.key, field]));
  const values = Object.fromEntries(Object.entries(settings.values).map(([key, value]) => {
    const field = byKey.get(key);
    if (!field) throw new Error('The workflow field no longer exists.');
    const parsed = parseComfyFieldValue(field, value);
    if (parsed !== value) throw new Error('Workflow values must use their declared types.');
    return [key, parsed];
  }));
  const bindings = settings.bindings;
  if (!bindings || typeof bindings !== 'object' || !Array.isArray(bindings.seeds) || bindings.seeds.length > fields.length) throw new Error('Invalid workflow bindings.');
  function validateBinding(ref, role) {
    if (ref === null && role !== 'seed') return null;
    if (!ref || typeof ref.nodeId !== 'string' || typeof ref.inputName !== 'string') throw new Error('Invalid field binding.');
    const field = byKey.get(fieldKey(ref.nodeId, ref.inputName));
    if (!field || (role === 'seed' ? field.kind !== 'number' || field.type !== 'INT' : !['text', 'textarea'].includes(field.kind))) throw new Error(`Choose an editable ${role === 'seed' ? 'integer' : 'text'} field for ${role}.`);
    return { nodeId: ref.nodeId, inputName: ref.inputName };
  }
  const positive = validateBinding(bindings.positive, 'positive');
  const negative = validateBinding(bindings.negative, 'negative');
  if (positive && negative && fieldKey(positive.nodeId, positive.inputName) === fieldKey(negative.nodeId, negative.inputName)) throw new Error('Positive and negative must use different fields.');
  const seeds = bindings.seeds.map((ref) => validateBinding(ref, 'seed'));
  if (new Set(seeds.map((ref) => fieldKey(ref.nodeId, ref.inputName))).size !== seeds.length) throw new Error('Duplicate seed bindings.');
  const result = { values, bindings: { positive, negative, seeds } };
  if (JSON.stringify(result).length > 8 * 1024 * 1024) throw new Error('Workflow settings exceed the 8 MB limit.');
  return result;
}

export function buildComfySnapshot(imported, definitions, settings) {
  const validated = validateComfySettings(imported, definitions, settings);
  const prompt = structuredClone(imported.prompt);
  for (const [key, value] of Object.entries(validated.values)) {
    const [nodeId, inputName] = JSON.parse(key);
    Object.defineProperty(prompt[nodeId].inputs, inputName, { value, enumerable: true, configurable: true, writable: true });
  }
  // Imported image descriptions are never used as the next generation prompt.
  for (const node of Object.values(prompt)) {
    if (/TextEncode/.test(node.class_type)) {
      for (const [name, value] of Object.entries(node.inputs)) {
        if (typeof value === 'string' && /^(text|text_g|text_l|prompt)$/.test(name)) node.inputs[name] = '';
      }
    }
  }
  for (const role of ['positive', 'negative']) {
    const ref = validated.bindings[role];
    if (ref) prompt[ref.nodeId].inputs[ref.inputName] = '';
  }
  validateComfyWorkflow({ prompt });
  return prompt;
}