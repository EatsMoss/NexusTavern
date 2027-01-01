import { useMemo, useSyncExternalStore } from 'react';

const emptyTransform = () => null;

/** Null with an empty registry: ordinary rendering adds no asynchronous display work. */
export function usePluginDisplayTransform(owner, chatContext) {
  const transform = useSyncExternalStore(owner.subscribe, owner.getDisplayTransform, emptyTransform);
  const selection = chatContext.getSelection();
  // Same-pair owner replacement must invalidate already displayed projections too.
  return useMemo(() => {
    if (!transform) return null;
    const expected = { revision: selection.revision, cardId: selection.cardId, chatFile: selection.chatFile };
    return (...args) => {
      const current = chatContext.getSelection();
      if (expected.revision !== current.revision || expected.cardId !== current.cardId || expected.chatFile !== current.chatFile) {
        return Promise.reject(new Error('Display selection changed'));
      }
      return transform(...args);
    };
  }, [transform, chatContext, selection.revision, selection.cardId, selection.chatFile]);
}
