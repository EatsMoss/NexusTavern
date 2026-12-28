/** Session-local opaque identity. Not a persisted history ID or list position. */
export function createPluginMessageIdentity() {
  const records = new Map(); let scope = '';
  return Object.freeze({
    update(messages, selectionKey) {
      if (selectionKey !== scope) { records.clear(); scope = selectionKey; }
      const present = new Set();
      for (const message of messages) {
        present.add(message.id);
        let record = records.get(message.id);
        if (!record) { record = { id: globalThis.crypto.randomUUID(), revision: 0, variants: new Map() }; records.set(message.id, record); }
        const signature = JSON.stringify([message.text, message.swipeId, message.index, message.isUser, message.isSystem, message.time]);
        // Equivalent reconciliation normally retains its object. Conservatively
        // invalidate an identical replacement too; equal text is not equal identity.
        if (record.signature !== undefined && (record.signature !== signature || record.source !== message)) record.revision += 1;
        record.signature = signature; record.source = message;
        const variant = message.swipeId ?? 0;
        if (!record.variants.has(variant)) record.variants.set(variant, globalThis.crypto.randomUUID());
        record.variantId = record.variants.get(variant);
      }
      for (const key of records.keys()) if (!present.has(key)) records.delete(key);
    },
    read(ownerId) {
      const record = records.get(ownerId);
      if (!record || record.source.isStreaming || record.source.image || record.source.plugin) throw new Error('Selected message unavailable.');
      return { id: record.id, role: record.source.isSystem ? 'system' : record.source.isUser ? 'user' : 'assistant',
        text: String(record.source.text || ''), variantId: record.variantId, revision: record.revision };
    },
  });
}