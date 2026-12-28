/** Trusted development example, not an external loader entry or a published SDK. */
export function createSelectedChatStatusPlugin({ onUpdate } = {}) {
  if (typeof onUpdate !== 'function') throw new TypeError('Supply a selected chat status observer.');
  return Object.freeze({
    async activate({ context, events, signal, onDispose }) {
      // Every activation owns independent work; never retain a lifecycle API in the factory.
      let closed = signal.aborted;
      let dirty = false;
      let task = null;
      let unsubscribe;
      const close = () => {
        closed = true; dirty = false;
        signal.removeEventListener('abort', close);
        const cleanup = unsubscribe;
        unsubscribe = undefined;
        cleanup?.();
      };
      const refresh = () => {
        if (closed) return Promise.resolve();
        dirty = true;
        if (task) return task;
        // Serialize the explicit initial read and invalidations, including asynchronous observers.
        task = Promise.resolve().then(async () => {
          while (!closed && dirty) {
            dirty = false;
            let update;
            try { update = { state: 'ready', snapshot: await context.getSelectedChat() }; }
            catch { update = { state: 'unavailable', snapshot: null }; }
            // A change received during the read requires a fresh read, not stale presentation.
            if (!closed && !dirty) await onUpdate(update);
          }
        }).finally(() => {
          task = null;
          if (!closed && dirty) return refresh();
        });
        return task;
      };
      onDispose(async () => {
        close();
        // The host bounds cleanup; this explicitly includes an already-running observer.
        await task?.catch(() => {});
      });
      signal.addEventListener('abort', close, { once: true });
      try {
        unsubscribe = events.subscribeSelectedChat(refresh);
        if (closed) close();
        await refresh(); // Subscribing alone does not promise an initial notification.
      } catch {
        close();
        throw new Error('Selected chat status activation failed.');
      }
    },
  });
}
