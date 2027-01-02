import React from 'react';
import { Button } from '../../atoms/Button/Button.jsx';
import { TokenCountChip } from '../TokenCountChip/TokenCountChip.jsx';
import { loreMechanismLabel } from '../../../core/lore/retrievalDiagnostics.js';
import './LoreRetrievalPreview.css';

const numeric = (value) => typeof value === 'number' && Number.isFinite(value);

/** Presentation only: all counts and passages belong to a detached scanner snapshot. */
export function LoreRetrievalPreview({ activatedEntries = [], skippedEntries = [], budgetTokens = null,
  totalTokens = null, activatedRawTokens = null, retentionPercent = null, constantTokens = null, facetConflict = '', loading = false, retrievalStats = null, mode = '', onOpenEntry }) {
  return <div className="bb-lore-preview" aria-label="Lore retrieval preview" aria-busy={loading}>
    {loading ? <p role="status">Preparing lore snapshot…</p> : <>
      <div className="bb-lore-preview__counts">
        {numeric(totalTokens) && <TokenCountChip tokens={totalTokens} label="Estimated scanner lore usage" prefix="Usage " />}
        {numeric(budgetTokens) ? <TokenCountChip tokens={budgetTokens} label="Scanner lore budget limit" prefix="Limit " /> : <span>Budget diagnostics unavailable</span>}
        {numeric(activatedRawTokens) && activatedRawTokens > 0 && <TokenCountChip tokens={activatedRawTokens} label="Activated lore before retention budget" prefix={numeric(retentionPercent) ? `Raw (${retentionPercent}%) ` : 'Raw '} />}
        {numeric(constantTokens) && <TokenCountChip tokens={constantTokens} label="Constant packing usage (before macro formatting)" prefix="Constant " />}
      </div>
      <p>{mode === 'classic' ? 'Classic scanner snapshot.' : 'Retrieval snapshot.'} Estimates are before prompt regex and final compilation; selected lore is not proof of final prompt inclusion. Refresh after scene changes.</p>
      {facetConflict === 'no-trim' && <p role="status" className="bb-lore-preview__warning">Detail preservation disables sentence compression.</p>}
      <h4>Selected entries ({activatedEntries.length})</h4>
      {!activatedEntries.length && <p>No lore entries selected.</p>}
      {activatedEntries.map((item, index) => <details key={`${item.book}-${item.uid}-${index}`}>
        <summary>{item.title || 'Untitled entry'} · {item.book || 'Lore'}
          {item.mechanism || item.strategy ? ` · ${loreMechanismLabel(item.mechanism || item.strategy)}` : ''}
          {numeric(item.score) ? ` · score ${Number(item.score.toFixed(3))}` : ''}
          {numeric(item.tokens) ? ` · ~${item.tokens} tok` : ''}</summary>
        {onOpenEntry && item.book && item.uid != null && <Button size="sm" variant="b1"
          aria-label={`Open entry ${item.title || 'Untitled entry'} in ${item.book}`}
          onClick={() => onOpenEntry(item)}>Open entry</Button>}
        {item.admittedBy && <p>Admitted by: {item.admittedBy}</p>}
        {item.matchedKey && <p>Matched key: {item.matchedKey}</p>}
        {item.wholeEntry !== undefined && <p>{item.wholeEntry ? 'Whole entry' : 'Selected passages'}{item.compressed ? ' · sentence-compressed' : ''}</p>}
        {typeof item.content === 'string' && item.content.trim().length > 0 && (
          <pre className="bb-lore-preview__content">{item.content}</pre>
        )}
        {(item.passages || []).map((passage, n) => <div className="bb-lore-preview__passage" key={passage.passageId || n}>
          <p>Passage {n + 1}{numeric(passage.score) ? ` · score ${Number(passage.score.toFixed(3))}` : ''}{numeric(passage.tokens) ? ` · ~${passage.tokens} tok` : ''}</p>
          {(passage.mechanism || numeric(passage.embeddingScore)) && <p>
            {passage.mechanism ? loreMechanismLabel(passage.mechanism) : 'Embedding'}
            {numeric(passage.embeddingScore) ? ` · Cosine ${passage.embeddingScore.toFixed(3)}` : ''}
          </p>}
          <div className="bb-lore-preview__counts">{Object.entries(passage.facets || {}).filter(([, value]) => numeric(value)).map(([key, value]) => <span className="bb-lore-preview__facet" key={key}>{key}: {Number(value.toFixed(2))}</span>)}</div>
          {passage.text && <pre>{passage.text}</pre>}
        </div>)}
      </details>)}
      <details><summary>Skipped by budget ({skippedEntries.length})</summary>
        {!skippedEntries.length && <p>No budget rejections.</p>}
        {skippedEntries.map((item, index) => <div key={`${item.book}-${item.uid}-${index}`}>
          <p>{item.title || 'Untitled entry'} · {item.book || 'Lore'} · {item.reason || 'Unknown reason'}{numeric(item.tokens) ? ` · ~${item.tokens} tok` : ''}</p>
          {onOpenEntry && item.book && item.uid != null && <Button size="sm" variant="b1"
            aria-label={`Open entry ${item.title || 'Untitled entry'} in ${item.book}`}
            onClick={() => onOpenEntry(item)}>Open entry</Button>}
        </div>)}
      </details>
      {retrievalStats && <details><summary>Retrieval diagnostics</summary>
        {numeric(retrievalStats.embeddingMinScore) && <>
          <p>Min similarity: {retrievalStats.embeddingMinScore.toFixed(2)} · Best cosine: {numeric(retrievalStats.bestEmbeddingScore) ? retrievalStats.bestEmbeddingScore.toFixed(3) : 'No positive matches'}</p>
          <p>Filtered below similarity threshold: {retrievalStats.filteredBelowMinScore ?? 0}</p>
          <p>Filtered by adaptive tail: {retrievalStats.filteredByAdaptiveTail ?? 0}
            {retrievalStats.embeddingAdaptiveCutoff > 0 ? ` · cutoff ${retrievalStats.embeddingAdaptiveCutoff.toFixed(3)}` : ''}</p>
        </>}
        <p>Gated candidates: {retrievalStats.gated ?? 0} · Phrase blocked: {retrievalStats.phraseBlocked ?? 0}</p>
        {Object.entries(retrievalStats.gatedByReason || {}).map(([reason, count]) => <p key={reason}>{reason}: {count}</p>)}
        <p>Gate counts are aggregates, not a complete rejected-entry list.</p>
      </details>}
    </>}
  </div>;
}