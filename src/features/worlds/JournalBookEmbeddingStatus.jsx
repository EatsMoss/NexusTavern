import React, { useEffect, useRef, useState } from 'react';
import { Button, Tooltip } from '@ui/index.js';
import './JournalBookEmbeddingStatus.css';
import { fetchWorldEmbeddingStatus, startWorldEmbeddingIndex } from '@core/worlds/worldsApi.js';

const LABELS = {
  idle: 'Not indexed',
  indexing: 'Indexing…',
  ready: 'Indexed',
  degraded: 'Degraded',
  disabled: 'Embeddings off',
};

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
  const stateKey = current?.failed ? 'error' : status?.state || 'loading';
  const isReady = stateKey === 'ready';
  const statusNotice = current?.failed
    ? 'Unavailable'
    : isReady
      ? ''
      : LABELS[status?.state] || 'Checking…';
  const showCounts = Boolean(status && status.state !== 'disabled' && typeof status.totalChunks === 'number');
  const countText = showCounts ? `${status.indexedChunks} / ${status.totalChunks}` : '';
  const detailTooltip = status && status.state !== 'disabled'
    ? `${status.indexedChunks} / ${status.totalChunks} passages indexed${
        status.totalBatches > 0 ? ` · ${status.indexedBatches} / ${status.totalBatches} batches committed` : ''
      }`
    : current?.failed
      ? 'Could not read or start indexing. Check connection and Embeddings settings.'
      : `Embedding index: ${statusNotice || 'Ready'}`;
  const isDisabledBtn = loading || busy || (!status && !current?.failed) || cooling || ['disabled', 'indexing', 'ready'].includes(status?.state);
  const buttonLabel = busy ? 'Starting…' : status?.state === 'indexing' ? 'Indexing…' : status?.state === 'ready' ? 'Indexed' : 'Index';

  return (
    <div role="status" aria-label="Lorebook embedding status" className={`bb-journal-index is-${stateKey}`}>
      <Tooltip content={detailTooltip}>
        <div className="bb-journal-index__summary">
          <span className="bb-journal-index__label">Embeddings</span>
          {countText && (
            <span className="bb-journal-index__progress">{countText}</span>
          )}
          {statusNotice && (
            <span className={`bb-journal-index__notice is-${stateKey}`}>
              {statusNotice}
            </span>
          )}
        </div>
      </Tooltip>
      <Button
        variant={status?.state === 'ready' || status?.state === 'disabled' ? 'b2' : 'b1'}
        emphasis={status?.state === 'ready' || status?.state === 'disabled' ? undefined : 'tonal'}
        size="sm"
        icon="database"
        className="bb-journal-index__btn"
        onClick={start}
        disabled={isDisabledBtn}
      >
        {buttonLabel}
      </Button>
      {(current?.failed || status?.lastError) && (
        <span className="bb-journal-index__error">
          {current?.failed ? 'Could not read or start indexing. Check status before trying again.' : status.lastError}
        </span>
      )}
    </div>
  );
}