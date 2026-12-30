import { useEffect, useRef } from 'react';
import { fetchWorldRetrievalStatus } from '@core/worlds/worldsApi.js';

/** App-owned observer: navigation must not lose completion/error notifications. */
export function useLoreEmbeddingNotifications({ pushToast, paused = false }) {
  const notify = useRef(pushToast);
  useEffect(() => { notify.current = pushToast; }, [pushToast]);
  useEffect(() => {
    if (paused) return undefined;
    const books = new Map();
    const observingSince = Date.now();
    let globalError = ''; let unavailable = false;
    let disposed = false; let timer; let controller;
    const poll = async () => {
      if (document.visibilityState !== 'hidden') {
        controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000);
        try {
          const status = await fetchWorldRetrievalStatus({ signal: controller.signal });
          if (disposed) return;
          unavailable = false;
          const present = new Set();
          for (const book of status.books || []) {
            present.add(book.name);
            const previous = books.get(book.name);
            const error = book.state === 'degraded' ? book.lastError || 'Embedding indexing failed; progress is retained for retry.' : '';
            if (error && (error !== previous?.error || book.runId !== previous?.runId)) notify.current?.({
              variant: 'error', title: 'Lorebook embedding error',
              message: `${book.name}: ${error}`, dedupeKey: `lore-embedding-error:${book.name}`,
            });
            if (book.state === 'ready' && (previous && ['indexing', 'degraded'].includes(previous.state)
              || book.runId && book.runId !== previous?.runId && book.startedAt >= observingSince)) {
              notify.current?.({ variant: 'success', title: 'Lorebook indexed',
                message: `${book.name}: ${book.indexedChunks} / ${book.totalChunks} passages indexed.`,
                dedupeKey: `lore-embedding-ready:${book.name}`, resetCount: true });
            }
            books.set(book.name, { state: book.state, error, runId: book.runId });
          }
          for (const name of books.keys()) if (!present.has(name)) books.delete(name);
          // Book errors already have a named notification. Connection/query errors
          // are safe backend summaries, never raw provider response bodies.
          const error = status.state === 'degraded' && status.lastError
            && !(status.books || []).some((book) => book.lastError === status.lastError) ? status.lastError : '';
          if (error && error !== globalError) notify.current?.({ variant: 'error', title: 'Embedding error',
            message: error, dedupeKey: 'lore-embedding-provider-error' });
          globalError = error;
        } catch {
          if (!disposed && !unavailable) {
            unavailable = true;
            notify.current?.({ variant: 'error', title: 'Embedding status unavailable',
              message: 'Could not read embedding progress. Status checks will retry; this does not mean indexing has stopped.',
              dedupeKey: 'lore-embedding-status-error' });
          }
        } finally { clearTimeout(timeout); }
      }
      if (!disposed) timer = setTimeout(poll, 1000);
    };
    poll();
    return () => { disposed = true; clearTimeout(timer); controller?.abort(); };
  }, [paused]);
}