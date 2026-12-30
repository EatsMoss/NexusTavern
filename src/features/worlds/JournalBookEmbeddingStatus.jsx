import React, { useEffect, useRef, useState } from 'react';
import { Button, SettingsCard } from '@ui/index.js';
import { fetchWorldEmbeddingStatus, startWorldEmbeddingIndex } from '@core/worlds/worldsApi.js';

const LABELS = { idle: 'Not fully indexed', indexing: 'Indexing', ready: 'Ready',
  degraded: 'Degraded', disabled: 'Embeddings disabled' };

export function JournalBookEmbeddingStatus({ bookDoc, loading = false, onNotifyToast }) {
  const name = bookDoc?.name;
  const [snapshot, setSnapshot] = useState(null);
  const [busy, setBusy] = useState(false);
  const [revision, setRevision] = useState(0);
  const action = useRef(null);
  useEffect(() => {
    setBusy(false);
    return () => { action.current?.abort(); action.current = null; };
  }, [name]);
  useEffect(() => {
    if (!name || loading) return undefined;
    let disposed = false; let timer; let controller;
    const poll = async () => {
      if (document.visibilityState !== 'hidden') {
        controller = new AbortController();
        const timeout = setTimeout(() => controller.abort(), 10000);
        try {
          const value = await fetchWorldEmbeddingStatus(name, { signal: controller.signal });
          if (!disposed) setSnapshot({ name, value });
        } catch {
          if (!disposed) setSnapshot({ name, failed: true });
        } finally { clearTimeout(timeout); }
      }
      if (!disposed) timer = setTimeout(poll, 1000);
    };
    poll();
    return () => { disposed = true; clearTimeout(timer); controller?.abort(); };
  }, [name, bookDoc?.entries, loading, revision]);
  const current = snapshot?.name === name ? snapshot : null;
  const status = current?.value;
  const start = async () => {
    if (action.current || !name) return;
    const controller = new AbortController(); action.current = controller; setBusy(true);
    const timeout = setTimeout(() => controller.abort(), 10000);
    try {
      const value = await startWorldEmbeddingIndex(name, { signal: controller.signal });
      if (!controller.signal.aborted) { setSnapshot({ name, value }); setRevision((value) => value + 1); }
    } catch {
      if (action.current === controller) {
        setSnapshot({ name, failed: true });
        onNotifyToast?.(`Could not start embedding indexing for “${name}”. Check the connection and saved Embeddings settings, then check status before retrying.`, 'error');
      }
    } finally {
      clearTimeout(timeout);
      if (action.current === controller) { action.current = null; setBusy(false); }
    }
  };
  const cooling = status?.retryAt > Date.now();
  const label = current?.failed ? 'Status unavailable' : LABELS[status?.state] || 'Checking status';
  const progress = status ? `${status.indexedChunks} / ${status.totalChunks} passages. ` : '';
  const batches = status?.totalBatches > 0
    ? `${status.indexedBatches} / ${status.totalBatches} batches committed in this run. ` : '';
  return <div role="status" aria-label="Lorebook embedding status">
    <SettingsCard title={`Embedding index · ${label}`}
      description={`${progress}${batches}${current?.failed ? 'Could not read or start indexing. Check status before trying again.'
        : status?.lastError || 'Only this saved lorebook is checked. Ready means vectors are cached, not that they were used in a message.'}`}
      control={<Button variant="b1" size="sm" icon="database" onClick={start}
        disabled={loading || busy || (!status && !current?.failed) || cooling || ['disabled', 'indexing', 'ready'].includes(status?.state)}>
        {busy ? 'Starting…' : status?.state === 'indexing' ? 'Indexing…' : status?.state === 'ready' ? 'Indexed' : 'Index lorebook'}
      </Button>} />
    <SettingsCard title="Indexing privacy & cost"
      description="Progress refreshes every second. Batches count committed groups in this run, not previously cached passages or individual HTTP requests. Indexing sends enabled saved passages to your provider and may incur charges. Existing vectors are reused. Opening this book only reads status. Set requests per minute (default: 30) or fixed delay (default: 2 s) in Scan & Budget Rules → Embeddings before starting." />
  </div>;
}