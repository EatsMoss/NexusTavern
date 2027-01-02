import { PLUGIN_TRANSPORT_MAX_BYTES } from './resourceLimits.js';

/** Internal wire v1: JSON strings only; channel identity is assigned by the host, never by plugin metadata. */
export const PLUGIN_RPC_VERSION = 1;
export const PLUGIN_RPC_MAX_BYTES = PLUGIN_TRANSPORT_MAX_BYTES;

/** Standalone so the exact validator can also be embedded in the isolated worker bootstrap. */
export function parsePluginRpcMessage(raw, maxBytes = 16 * 1024 * 1024) {
  if (typeof raw !== 'string' || raw.length > maxBytes || new TextEncoder().encode(raw).length > maxBytes) {
    throw new Error('PLUGIN_RPC_SIZE_INVALID');
  }
  let message;
  try { message = JSON.parse(raw); } catch { throw new Error('PLUGIN_RPC_MESSAGE_INVALID'); }
  const keys = {
    ready: ['v', 'channel', 'type'],
    request: ['v', 'channel', 'type', 'id', 'method', 'params'],
    response: ['v', 'channel', 'type', 'id', 'ok', 'value'],
    event: ['v', 'channel', 'type', 'event'],
  };
  if (message?.type === 'event' && ['storageChanged', 'runtimeMessage', 'modalChanged', 'chatMessage'].includes(message.event)) keys.event = [...keys.event, 'value'];
  if (!message || typeof message !== 'object' || Array.isArray(message)
    || !Object.hasOwn(keys, message.type) || message.v !== 1
    || typeof message.channel !== 'string' || !/^[a-f0-9]{64}$/.test(message.channel)
    || Object.keys(message).length !== keys[message.type].length
    || keys[message.type].some((key) => !Object.hasOwn(message, key))) throw new Error('PLUGIN_RPC_MESSAGE_INVALID');
  if (['request', 'response'].includes(message.type)
    && (!Number.isSafeInteger(message.id) || message.id < 1)) throw new Error('PLUGIN_RPC_MESSAGE_INVALID');
  if (message.type === 'request' && (typeof message.method !== 'string' || message.method.length > 80
    || !Array.isArray(message.params))) throw new Error('PLUGIN_RPC_MESSAGE_INVALID');
  if (message.type === 'response' && typeof message.ok !== 'boolean') throw new Error('PLUGIN_RPC_MESSAGE_INVALID');
  if (message.type === 'event' && !['selectedChat', 'theme', 'storageChanged', 'runtimeMessage', 'modalChanged', 'buttonQueued', 'rendererQueued', 'chatMessage'].includes(message.event)) throw new Error('PLUGIN_RPC_MESSAGE_INVALID');
  return message;
}
