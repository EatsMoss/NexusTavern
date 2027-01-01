import { PluginAccessError } from './errors.js';

export function pluginDataProperty(record, key, operation = 'context.chat.read', code = 'PLUGIN_CONTEXT_INVALID') {
  const invalid = () => { throw new PluginAccessError(code, operation); };
  if (!record || typeof record !== 'object' || Array.isArray(record)) invalid();
  const prototype = Object.getPrototypeOf(record);
  if (prototype !== null && prototype !== Object.prototype) invalid();
  const descriptor = Object.getOwnPropertyDescriptor(record, key);
  if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')) invalid();
  return descriptor.value;
}

/** Detached native identity and admission epoch; never a persisted content revision. */
export function projectPluginSelection(raw, operation = 'context.chat.read') {
  const revision = pluginDataProperty(raw, 'revision', operation);
  const cardId = pluginDataProperty(raw, 'cardId', operation);
  const chatFile = pluginDataProperty(raw, 'chatFile', operation);
  const identity = (value) => typeof value === 'string' && value.length > 0 && value.length <= 512
    && value === value.trim() && !/[\x00-\x1f\x7f]/.test(value);
  if (!Number.isSafeInteger(revision) || revision < 0
    || !(cardId === null && chatFile === null) && !(identity(cardId) && identity(chatFile))) {
    throw new PluginAccessError('PLUGIN_CONTEXT_INVALID', operation);
  }
  return { revision, cardId, chatFile };
}

export function assertPluginSelection(expected, current, operation = 'context.chat.read') {
  if (current.revision !== expected.revision || current.cardId !== expected.cardId || current.chatFile !== expected.chatFile) {
    throw new PluginAccessError('PLUGIN_CONTEXT_STALE', operation);
  }
}
