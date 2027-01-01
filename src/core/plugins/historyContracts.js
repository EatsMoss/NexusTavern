import { PLUGIN_HISTORY_MAX_MESSAGES } from './resourceLimits.js';

/** Persistent JSONL identity metadata; content revisions are computed by the server. */
export function assignPluginHistoryIdentity(messages, makeId) {
  const seen = new Set();
  return messages.map((raw) => {
    const message = structuredClone(raw);
    message.extra ??= {};
    message.extra.nexustavern ??= {};
    const meta = message.extra.nexustavern;
    if (typeof meta.messageId !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(meta.messageId) || seen.has(meta.messageId)) meta.messageId = makeId();
    seen.add(meta.messageId);
    const count = Math.max(1, Array.isArray(message.swipes) ? message.swipes.length : 0);
    const old = Array.isArray(meta.pluginVariantIds) ? meta.pluginVariantIds : [];
    const variants = new Set();
    meta.pluginVariantIds = Array.from({ length: count }, (_, index) => {
      let id = old[index];
      if (typeof id !== 'string' || !/^[a-zA-Z0-9_-]{1,80}$/.test(id) || variants.has(id)) id = makeId();
      variants.add(id); return id;
    });
    return message;
  });
}

export const PLUGIN_HISTORY_CAPABILITIES = Object.freeze(['history.read', 'history.write', 'context.card.read', 'context.persona.read', 'context.lore.read', 'events.chat.read']);

export class PluginHistoryError extends Error {
  constructor(code) {
    const definitions = {
      PLUGIN_HISTORY_INVALID: [400, 'Invalid selected history request.'],
      PLUGIN_HISTORY_DENIED: [403, 'Selected history operation is not permitted.'],
      PLUGIN_HISTORY_STALE: [409, 'Selected history revision changed. Read the current snapshot.'],
      PLUGIN_HISTORY_LIMIT: [413, 'Selected history page exceeds the bounded response budget.'],
      PLUGIN_HISTORY_UNAVAILABLE: [409, 'Selected history is unavailable.'],
    };
    if (!Object.hasOwn(definitions, code)) throw new TypeError('Invalid history diagnostic.');
    super(definitions[code][1]); this.code = code; this.status = definitions[code][0];
  }
  toJSON() { return { ok: false, code: this.code, error: this.message }; }
}

export function validatePluginHistoryPage(raw) {
  const fail = () => { throw new PluginHistoryError('PLUGIN_HISTORY_INVALID'); };
  if (!raw || Object.getPrototypeOf(raw) !== Object.prototype
    || Reflect.ownKeys(raw).some((key) => !['limit', 'before', 'revision'].includes(key))) fail();
  for (const key of Object.keys(raw)) if (!Object.hasOwn(Object.getOwnPropertyDescriptor(raw, key), 'value')) fail();
  if (!Number.isSafeInteger(raw.limit) || raw.limit < 1 || raw.limit > PLUGIN_HISTORY_MAX_MESSAGES
    || raw.before !== undefined && (!Number.isSafeInteger(raw.before) || raw.before < 0)
    || raw.revision !== undefined && (typeof raw.revision !== 'string' || !/^[a-f0-9]{64}$/.test(raw.revision))) fail();
  return { ...raw };
}
export function validatePluginContextSelection(raw) {
  const fail = () => { throw new PluginHistoryError('PLUGIN_HISTORY_INVALID'); };
  if (!raw || Object.getPrototypeOf(raw) !== Object.prototype || Object.keys(raw).some((key) => !['last', 'card', 'persona', 'lore', 'revision'].includes(key))) fail();
  for (const key of Object.keys(raw)) if (!Object.hasOwn(Object.getOwnPropertyDescriptor(raw, key), 'value')) fail();
  if (!Number.isSafeInteger(raw.last) || raw.last < 0 || raw.last > PLUGIN_HISTORY_MAX_MESSAGES
    || ['card', 'persona', 'lore'].some((key) => raw[key] !== undefined && typeof raw[key] !== 'boolean')
    || raw.revision !== undefined && (typeof raw.revision !== 'string' || !/^[a-f0-9]{64}$/.test(raw.revision))) fail();
  return { ...raw };
}