import React, { useEffect, useState } from 'react';
import { SettingsSubRow } from '@ui/index.js';
import { fetchWorldRetrievalStatus } from '@core/worlds/worldsApi.js';

const COPY = {
  idle: ['Idle', 'Indexing starts during prompt preparation for active lorebooks, not when opening settings.'],
  indexing: ['Indexing', 'Partial books do not participate in vector ranking. BM25 and any available Router continue.'],
  ready: ['Ready', 'Indexed books can participate in vector ranking. Activation rules and the hard lore budget still apply.'],
  degraded: ['Degraded', 'Embeddings are unavailable or incomplete. BM25 and any available Router continue; progress is retained for retry.'],
};

export function JournalEmbeddingStatus({ settingsKey, paused = false }) {
  const [snapshot, setSnapshot] = useState(null);
  useEffect(() => {
    if (paused) return undefined;
    let disposed = false;
    let timer;
    let controller;
    let nextDelay = 15000;
    const poll = async () => {
      if (document.visibilityState !== 'hidden') {
        controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000);
        try {
          const value = await fetchWorldRetrievalStatus({ signal: controller.signal });
          if (!disposed) {
            setSnapshot({ key: settingsKey, value });
            nextDelay = value?.state === 'indexing' ? 2000 : 15000;
          }
        } catch {
          if (!disposed) {
            setSnapshot({ key: settingsKey, failed: true });
            nextDelay = 15000;
          }
        } finally { clearTimeout(timeout); }
      }
      if (!disposed && document.visibilityState !== 'hidden') timer = setTimeout(poll, nextDelay);
    };
    const onVisibilityChange = () => {
      if (disposed) return;
      clearTimeout(timer);
      if (document.visibilityState !== 'hidden') {
        controller?.abort();
        poll();
      }
    };
    document.addEventListener('visibilitychange', onVisibilityChange);
    poll();
    return () => {
      disposed = true;
      clearTimeout(timer);
      controller?.abort();
      document.removeEventListener('visibilitychange', onVisibilityChange);
    };
  }, [settingsKey, paused]);

  const current = !paused && snapshot?.key === settingsKey ? snapshot : null;
  const status = current?.value;
  const copy = COPY[status?.state];
  const title = paused ? 'Status paused' : current?.failed ? 'Status unavailable' : copy?.[0] || 'Checking status';
  return <div role="status" aria-label="Embedding index status"
    className={status?.state === 'degraded' || current?.failed ? 'bb-journal-retrieval__warning' : ''}>
    <SettingsSubRow title={title} description={paused ? 'Settings are saving or could not be saved. Status will resume after a successful save.' : current?.failed
      ? 'Could not read indexing status. This does not establish whether retrieval is working; polling will retry.'
       : copy?.[1] || 'Reading server status only. No provider request or indexing is started here.'} />
    {copy && <SettingsSubRow title={`${status.indexedChunks} / ${status.totalChunks} passages indexed`}
      description="Status covers books retained by the server, not every book in the library." />}
    {copy && status.books?.map((book) => <SettingsSubRow key={book.name} title={book.name}
      description={`${COPY[book.state]?.[0] || 'Idle'} · ${book.indexedChunks} / ${book.totalChunks} passages`} />)}
  </div>;
}