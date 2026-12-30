import { validateToolSchema, validateToolArguments } from '../tools/schema.js';
import { validatePluginContextSelection } from './historyContracts.js';
import { PLUGIN_GENERATION_INPUT_MAX_BYTES, PLUGIN_GENERATION_MAX_MESSAGES } from './resourceLimits.js';

const definitions = {
  PLUGIN_GENERATION_SCHEMA_INVALID: [422, 'The completed response does not satisfy the requested JSON schema. No automatic retry is performed.'],
  PLUGIN_GENERATION_INVALID: [400, 'Invalid independent generation request. Unsupported parameters are not accepted.'],
  PLUGIN_GENERATION_UNSUPPORTED: [400, 'The selected model does not support the requested parameters.'],
  PLUGIN_GENERATION_NO_CONNECTION: [503, 'No permitted API Hub connection and model is available.'],
  PLUGIN_GENERATION_DENIED: [403, 'Independent generation is not permitted.'],
  PLUGIN_GENERATION_LIMIT: [429, 'Independent generation memory, task or concurrency safeguard reached.'],
  PLUGIN_GENERATION_CONTEXT: [413, 'The request exceeds the allowed context budget.'],
  PLUGIN_GENERATION_PROVIDER_LIMIT: [429, 'The provider rejected the request due to its limits.'],
  PLUGIN_GENERATION_TIMEOUT: [504, 'Independent generation timed out.'],
  PLUGIN_GENERATION_INTERRUPTED: [502, 'The provider response was interrupted or invalid. Partial output is not a successful answer.'],
  PLUGIN_GENERATION_CANCELLED: [409, 'Independent generation was cancelled. Sent requests may still be charged.'],
};
export class PluginGenerationError extends Error {
  constructor(code) {
    const definition = Object.hasOwn(definitions, code) && definitions[code];
    if (!definition) throw new TypeError('Invalid generation diagnostic.');
    super(definition[1]); this.code = code; this.status = definition[0];
  }
  toJSON() { return { ok: false, code: this.code, error: this.message }; }
}
export const generationFail = (code) => { throw new PluginGenerationError(code); };
export function validatePluginGenerationRequest(raw) {
  const allowed = ['requestId', 'instruction', 'messages', 'maxTokens', 'temperature', 'stop', 'stream', 'connectionId', 'modelId', 'target', 'structured', 'context'];
  if (!raw || Object.getPrototypeOf(raw) !== Object.prototype
    || Reflect.ownKeys(raw).some((key) => !allowed.includes(key))) generationFail('PLUGIN_GENERATION_INVALID');
  const copy = {};
  for (const key of Object.keys(raw)) {
    const descriptor = Object.getOwnPropertyDescriptor(raw, key);
    if (!Object.hasOwn(descriptor, 'value')) generationFail('PLUGIN_GENERATION_INVALID');
    copy[key] = descriptor.value;
  }
  if (Object.hasOwn(copy, 'target')) {
    if (Object.hasOwn(copy, 'connectionId') || Object.hasOwn(copy, 'modelId')) generationFail('PLUGIN_GENERATION_INVALID');
    const target = copy.target;
    if (target !== 'active') {
      if (!target || Object.getPrototypeOf(target) !== Object.prototype
        || Reflect.ownKeys(target).length !== 2 || !['connectionId', 'modelId'].every((key) => {
          const descriptor = Object.getOwnPropertyDescriptor(target, key);
          return descriptor && Object.hasOwn(descriptor, 'value') && typeof descriptor.value === 'string'
            && descriptor.value.trim().length > 0 && descriptor.value.length <= 256;
        })) generationFail('PLUGIN_GENERATION_INVALID');
      copy.connectionId = target.connectionId; copy.modelId = target.modelId;
    }
    // One canonical representation for bridge/server validation and idempotent retries.
    delete copy.target;
  }
  if (typeof copy.requestId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(copy.requestId)
    || typeof copy.instruction !== 'string' || !Array.isArray(copy.messages) || copy.messages.length < (copy.context ? 0 : 1) || copy.messages.length > PLUGIN_GENERATION_MAX_MESSAGES
    || !Number.isSafeInteger(copy.maxTokens) || copy.maxTokens < 1
    || typeof copy.stream !== 'boolean'
    || copy.temperature !== undefined && (!Number.isFinite(copy.temperature) || copy.temperature < 0 || copy.temperature > 2)
    || copy.stop !== undefined && (!Array.isArray(copy.stop) || copy.stop.length > 4
      || copy.stop.some((value) => typeof value !== 'string' || value.length < 1 || value.length > 128))
    || ['connectionId', 'modelId'].some((key) => copy[key] !== undefined && (typeof copy[key] !== 'string' || copy[key].length > 256))) {
    generationFail('PLUGIN_GENERATION_INVALID');
  }
  copy.messages = copy.messages.map((message) => {
    if (!message || Object.getPrototypeOf(message) !== Object.prototype || Object.keys(message).length !== 2
      || !Object.hasOwn(Object.getOwnPropertyDescriptor(message, 'role') || {}, 'value')
      || !Object.hasOwn(Object.getOwnPropertyDescriptor(message, 'content') || {}, 'value')) generationFail('PLUGIN_GENERATION_INVALID');
    if (!['system', 'user', 'assistant'].includes(message.role) || typeof message.content !== 'string') generationFail('PLUGIN_GENERATION_INVALID');
    return { role: message.role, content: message.content };
  });
  if (copy.context !== undefined) {
    try { copy.context = validatePluginContextSelection(copy.context); }
    catch { generationFail('PLUGIN_GENERATION_INVALID'); }
  }
  if (copy.structured !== undefined) {
    const value = copy.structured;
    if (!value || Object.getPrototypeOf(value) !== Object.prototype || Object.keys(value).sort().join(',') !== 'mode,schema'
      || !Object.hasOwn(Object.getOwnPropertyDescriptor(value, 'mode') ?? {}, 'value')
      || !Object.hasOwn(Object.getOwnPropertyDescriptor(value, 'schema') ?? {}, 'value')
      || !['native', 'validate-text'].includes(value.mode)) generationFail('PLUGIN_GENERATION_INVALID');
    try {
      // Copy through JSON only after checking descriptors throughout the schema.
      const inspect = (item, depth = 0) => {
        if (depth > 16) throw new Error();
        if (!item || typeof item !== 'object') return;
        if (Object.getPrototypeOf(item) !== (Array.isArray(item) ? Array.prototype : Object.prototype)) throw new Error();
        for (const key of Reflect.ownKeys(item)) {
          if (Array.isArray(item) && key === 'length') continue;
          const descriptor = Object.getOwnPropertyDescriptor(item, key);
          if (typeof key !== 'string' || !Object.hasOwn(descriptor, 'value')) throw new Error();
          inspect(descriptor.value, depth + 1);
        }
      };
      inspect(value.schema);
      copy.structured = { mode: value.mode, schema: validateToolSchema(value.schema) };
      if (new TextEncoder().encode(JSON.stringify(copy.structured)).length > 2048) generationFail('PLUGIN_GENERATION_CONTEXT');
    } catch (error) { if (error instanceof PluginGenerationError) throw error; generationFail('PLUGIN_GENERATION_INVALID'); }
  }
  const bytes = new TextEncoder().encode(copy.instruction + copy.messages.map((m) => m.content).join('')).length;
  if (bytes > PLUGIN_GENERATION_INPUT_MAX_BYTES) generationFail('PLUGIN_GENERATION_CONTEXT');
  return { ...copy, ...(copy.stop ? { stop: [...copy.stop] } : {}) };
}

export function validatePluginStructuredResult(request, text, finishReason) {
  if (!request.structured) return;
  if (!['stop', 'end_turn', 'STOP'].includes(finishReason)) generationFail('PLUGIN_GENERATION_SCHEMA_INVALID');
  try { return validateToolArguments(request.structured.schema, JSON.parse(text)); }
  catch { generationFail('PLUGIN_GENERATION_SCHEMA_INVALID'); }
}