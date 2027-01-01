/** Trusted reference only. No internal imports, owner controllers, storage or grant authority. */
export function createSelectedChatStopPlugin({ onReady } = {}) {
  if (typeof onReady !== 'function') throw new TypeError('Supply a trusted reference observer.');
  return Object.freeze({ activate(context) {
    context.onDispose(() => onReady(null));
    return onReady(Object.freeze({
      read: () => context.context.getSelectedChat(),
      stop: (snapshot) => context.commands.stopSelectedChatGeneration({
        target: snapshot.chat ? { cardId: snapshot.chat.cardId, chatFile: snapshot.chat.chatFile } : null,
        selectionRevision: snapshot.selectionRevision,
      }),
    }));
  } });
}
