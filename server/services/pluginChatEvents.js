import { randomUUID } from 'node:crypto';

/** No content in events; publication occurs only after canonical persistence succeeds. */
export function createPluginChatEventJournal({ limit = 512 } = {}) {
  if (!Number.isSafeInteger(limit) || limit < 1 || limit > 512) throw new TypeError('Invalid event journal limit.');
  const journals = new Map();
  const epochs = new Map();
  return Object.freeze({
    publish(key, type, revision, source = { type: 'app' }, messageIds) {
      const items = journals.get(key) ?? [];
      const event = { id: randomUUID(), sequence: (items.at(-1)?.sequence ?? 0) + 1, type, revision, source: structuredClone(source) };
      if (messageIds) event.messageIds = [...messageIds];
      items.push(event); if (items.length > limit) items.shift();
      journals.delete(key); journals.set(key, items);
      if (!epochs.has(key)) epochs.set(key, randomUUID());
      while (journals.size > 128) { const oldest = journals.keys().next().value; journals.delete(oldest); epochs.delete(oldest); }
      return structuredClone(event);
    },
    read(key, after = 0, epoch) {
      const items = journals.get(key) ?? [];
      const currentEpoch = epochs.get(key) ?? null;
      const reset = epoch !== undefined && epoch !== currentEpoch;
      return { epoch: currentEpoch, events: structuredClone(items.filter((item) => item.sequence > (reset ? 0 : after)).slice(0, 32)),
        gap: reset || after > (items.at(-1)?.sequence ?? 0) || items.length > 0 && after > 0 && after < items[0].sequence - 1 };
    },
  });
}
export const pluginChatEvents = createPluginChatEventJournal();