/** Selected-message action boundary. IDs/revisions must be supplied by the message owner,
 * never inferred from a list index or accepted as authority from a plugin. */
export const PLUGIN_MESSAGE_ACTION_MAX_TEXT_BYTES = 256 * 1024;

const fail = (code) => { throw Object.assign(new Error('Plugin message action is invalid or stale.'), { code }); };
const fields = ['id', 'role', 'text', 'variantId', 'revision'];
const identity = (value) => typeof value === 'string' && value.length > 0 && value.length <= 256
  && value === value.trim() && !/[\x00-\x1f\x7f]/.test(value);

/** Strict detached projection; attachments, metadata, reasoning and history are not part of the operation. */
export function validatePluginSelectedMessage(raw) {
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)
    || ![Object.prototype, null].includes(Object.getPrototypeOf(raw))) fail('PLUGIN_MESSAGE_ACTION_INVALID');
  const keys = Object.keys(raw);
  if (keys.length !== fields.length || fields.some((field) => !keys.includes(field))) fail('PLUGIN_MESSAGE_ACTION_INVALID');
  const result = {};
  for (const field of fields) {
    const descriptor = Object.getOwnPropertyDescriptor(raw, field);
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) fail('PLUGIN_MESSAGE_ACTION_INVALID');
    result[field] = descriptor.value;
  }
  if (!identity(result.id) || !identity(result.variantId)
    || !['user', 'assistant', 'system'].includes(result.role)
    || typeof result.text !== 'string' || !Number.isSafeInteger(result.revision) || result.revision < 0) {
    fail('PLUGIN_MESSAGE_ACTION_INVALID');
  }
  if (new TextEncoder().encode(result.text).length > PLUGIN_MESSAGE_ACTION_MAX_TEXT_BYTES) fail('PLUGIN_MESSAGE_ACTION_LIMIT');
  return result;
}

/** Final admission check, including text as defense against a missed owner revision update. */
export function assertPluginMessageActionCurrent(expected, current) {
  const before = validatePluginSelectedMessage(expected);
  const after = validatePluginSelectedMessage(current);
  if (fields.some((field) => before[field] !== after[field])) fail('PLUGIN_MESSAGE_ACTION_STALE');
}