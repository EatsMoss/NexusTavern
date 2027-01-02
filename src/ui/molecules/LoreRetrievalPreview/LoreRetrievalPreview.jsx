import React from 'react';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { TokenCountChip } from '../TokenCountChip/TokenCountChip.jsx';
import { loreMechanismLabel } from '../../../core/lore/retrievalDiagnostics.js';
import './LoreRetrievalPreview.css';

const numeric = (value) => typeof value === 'number' && Number.isFinite(value);

function formatEntryScoreStatus(item) {
  if (!numeric(item?.score)) return null;
  if (item.score > 0) {
    return {
      text: `score ${Number(item.score.toFixed(3))}`,
      title: 'Retrieval relevance score for the current scene',
      isFallback: false,
    };
  }
  const rawMech = String(item.mechanism || item.strategy || '').toLowerCase();
  if (rawMech === 'constant' || rawMech.startsWith('constant+')) {
    return {
      text: 'Always on',
      title: 'Constant entry — always injected regardless of retrieval match',
      isFallback: true,
    };
  }
  if (rawMech === 'keyword' || item.matchedKey) {
    return {
      text: 'Keyword match',
      title: 'Triggered directly by keyword match (not scored by retrieval)',
      isFallback: true,
    };
  }
  if (rawMech === 'recursion') {
    return {
      text: 'Recursive',
      title: 'Triggered recursively by another active lore entry',
      isFallback: true,
    };
  }
  return {
    text: 'Unscored',
    title: 'Included without a retrieval relevance score',
    isFallback: true,
  };
}

/** Presentation only: all counts and passages belong to a detached scanner snapshot. */
export function LoreRetrievalPreview({
  activatedEntries = [],
  skippedEntries = [],
  budgetTokens = null,
  totalTokens = null,
  activatedRawTokens = null,
  retentionPercent = null,
  constantTokens = null,
  facetConflict = '',
  loading = false,
  retrievalStats = null,
  mode = '',
  onOpenEntry,
}) {
  return (
    <div className="bb-lore-preview" aria-label="Lore retrieval preview" aria-busy={loading}>
      {loading ? (
        <div role="status" className="bb-lore-preview__loading">
          <span className="bb-lore-preview__spinner" aria-hidden="true" />
          <span>Preparing lore snapshot…</span>
        </div>
      ) : (
        <>
          <div className="bb-lore-preview__summary-card">
            <div className="bb-lore-preview__counts">
              {numeric(totalTokens) && (
                <TokenCountChip
                  tokens={totalTokens}
                  label="Estimated scanner lore usage"
                  prefix="Usage "
                />
              )}
              {numeric(budgetTokens) ? (
                <TokenCountChip
                  tokens={budgetTokens}
                  label="Scanner lore budget limit"
                  prefix="Limit "
                />
              ) : (
                <span className="bb-lore-preview__muted-pill">Budget diagnostics unavailable</span>
              )}
              {numeric(activatedRawTokens) && activatedRawTokens > 0 && (
                <TokenCountChip
                  tokens={activatedRawTokens}
                  label="Activated lore before retention budget"
                  prefix={numeric(retentionPercent) ? `Raw (${retentionPercent}%) ` : 'Raw '}
                />
              )}
              {numeric(constantTokens) && (
                <TokenCountChip
                  tokens={constantTokens}
                  label="Constant packing usage (before macro formatting)"
                  prefix="Constant "
                />
              )}
            </div>
            <p className="bb-lore-preview__note">
              {mode === 'classic' ? 'Classic scanner snapshot.' : 'Retrieval snapshot.'} Estimates are before prompt regex and final compilation; selected lore is not proof of final prompt inclusion. Refresh after scene changes.
            </p>
          </div>

          {facetConflict === 'no-trim' && (
            <p role="status" className="bb-lore-preview__warning">
              <Icon name="warning" size={14} className="bb-lore-preview__warning-icon" />
              <span>Detail preservation disables sentence compression.</span>
            </p>
          )}

          <div className="bb-lore-preview__section">
            <h4 className="bb-lore-preview__heading">
              Selected entries ({activatedEntries.length})
            </h4>

            {!activatedEntries.length ? (
              <p className="bb-lore-preview__empty">No lore entries selected.</p>
            ) : (
              <div className="bb-lore-preview__list">
                {activatedEntries.map((item, index) => {
                  const mechanism = item.mechanism || item.strategy
                    ? loreMechanismLabel(item.mechanism || item.strategy)
                    : '';
                  const hasContent =
                    typeof item.content === 'string' && item.content.trim().length > 0;
                  const hasMetaPills =
                    Boolean(item.admittedBy) ||
                    Boolean(item.matchedKey) ||
                    item.wholeEntry !== undefined;
                  const canOpen = Boolean(onOpenEntry && item.book && item.uid != null);
                  const scoreStatus = formatEntryScoreStatus(item);

                  return (
                    <details
                      key={`${item.book}-${item.uid}-${index}`}
                      className="bb-lore-preview__entry"
                    >
                      <summary className="bb-lore-preview__summary bb-lore-preview__entry-summary">
                        <Icon
                          name="chevronRight"
                          size={14}
                          className="bb-lore-preview__chevron"
                        />
                        <span className="bb-lore-preview__entry-title">
                          {item.title || 'Untitled entry'}
                        </span>
                        <span className="bb-lore-preview__sr-sep" aria-hidden="true">
                          {' · '}
                        </span>
                        <span className="bb-lore-preview__entry-book">
                          {item.book || 'Lore'}
                        </span>
                        {mechanism && (
                          <>
                            <span className="bb-lore-preview__sr-sep" aria-hidden="true">
                              {' · '}
                            </span>
                            <span className="bb-lore-preview__entry-badge">
                              <Badge size="xs" variant="tonal">
                                {mechanism}
                              </Badge>
                            </span>
                          </>
                        )}

                        {(scoreStatus || numeric(item.tokens)) && (
                          <span className="bb-lore-preview__summary-meta">
                            {scoreStatus && (
                              <Tooltip content={scoreStatus.title}>
                                <span
                                  className={`bb-lore-preview__stat${scoreStatus.isFallback ? ' is-status' : ''}`}
                                >
                                  {scoreStatus.text}
                                </span>
                              </Tooltip>
                            )}
                            {scoreStatus && numeric(item.tokens) && (
                              <span className="bb-lore-preview__sep" aria-hidden="true">
                                ·
                              </span>
                            )}
                            {numeric(item.tokens) && (
                              <span className="bb-lore-preview__stat">~{item.tokens} tok</span>
                            )}
                          </span>
                        )}
                      </summary>

                      <div className="bb-lore-preview__entry-body">
                        {(hasMetaPills || canOpen) && (
                          <div className="bb-lore-preview__entry-toolbar">
                            <div className="bb-lore-preview__meta-pills">
                              {item.admittedBy && (
                                <span className="bb-lore-preview__meta-pill">
                                  Admitted by: {item.admittedBy}
                                </span>
                              )}
                              {item.matchedKey && (
                                <span className="bb-lore-preview__meta-pill">
                                  Matched key: {item.matchedKey}
                                </span>
                              )}
                              {item.wholeEntry !== undefined && (
                                <span className="bb-lore-preview__meta-pill">
                                  {item.wholeEntry ? 'Whole entry' : 'Selected passages'}
                                  {item.compressed ? ' · sentence-compressed' : ''}
                                </span>
                              )}
                            </div>

                            {canOpen && (
                              <Button
                                size="xs"
                                variant="b1"
                                emphasis="outlined"
                                icon="externalLink"
                                aria-label={`Open entry ${item.title || 'Untitled entry'} in ${item.book}`}
                                onClick={() => onOpenEntry(item)}
                              >
                                Open entry
                              </Button>
                            )}
                          </div>
                        )}

                        {hasContent && (
                          <pre className="bb-lore-preview__content">{item.content}</pre>
                        )}

                        {(item.passages || []).length > 0 && (
                          <div className="bb-lore-preview__passages">
                            {item.passages.map((passage, n) => {
                              const facets = Object.entries(passage.facets || {}).filter(
                                ([, value]) => numeric(value),
                              );
                              return (
                                <div
                                  className="bb-lore-preview__passage"
                                  key={passage.passageId || n}
                                >
                                  <div className="bb-lore-preview__passage-head">
                                    <span className="bb-lore-preview__passage-title">
                                      Passage {n + 1}
                                      {numeric(passage.score)
                                        ? ` · score ${Number(passage.score.toFixed(3))}`
                                        : ''}
                                      {numeric(passage.tokens) ? ` · ~${passage.tokens} tok` : ''}
                                    </span>
                                    {(passage.mechanism || numeric(passage.embeddingScore)) && (
                                      <span className="bb-lore-preview__passage-mech">
                                        {passage.mechanism
                                          ? loreMechanismLabel(passage.mechanism)
                                          : 'Embedding'}
                                        {numeric(passage.embeddingScore)
                                          ? ` · Cosine ${passage.embeddingScore.toFixed(3)}`
                                          : ''}
                                      </span>
                                    )}
                                  </div>

                                  {facets.length > 0 && (
                                    <div className="bb-lore-preview__counts">
                                      {facets.map(([key, value]) => (
                                        <span className="bb-lore-preview__facet" key={key}>
                                          {key}: {Number(value.toFixed(2))}
                                        </span>
                                      ))}
                                    </div>
                                  )}

                                  {passage.text && (
                                    <pre className="bb-lore-preview__passage-text">
                                      {passage.text}
                                    </pre>
                                  )}
                                </div>
                              );
                            })}
                          </div>
                        )}
                      </div>
                    </details>
                  );
                })}
              </div>
            )}
          </div>

          <details className="bb-lore-preview__panel">
            <summary className="bb-lore-preview__summary">
              <span className="bb-lore-preview__summary-main">
                <Icon name="chevronRight" size={14} className="bb-lore-preview__chevron" />
                <span className="bb-lore-preview__panel-title">
                  Skipped by budget ({skippedEntries.length})
                </span>
              </span>
            </summary>
            <div className="bb-lore-preview__panel-body">
              {!skippedEntries.length ? (
                <p className="bb-lore-preview__panel-empty">No budget rejections.</p>
              ) : (
                <div className="bb-lore-preview__skipped-list">
                  {skippedEntries.map((item, index) => (
                    <div
                      key={`${item.book}-${item.uid}-${index}`}
                      className="bb-lore-preview__skipped-row"
                    >
                      <span className="bb-lore-preview__skipped-text">
                        {item.title || 'Untitled entry'} · {item.book || 'Lore'} ·{' '}
                        {item.reason || 'Unknown reason'}
                        {numeric(item.tokens) ? ` · ~${item.tokens} tok` : ''}
                      </span>
                      {onOpenEntry && item.book && item.uid != null && (
                        <Button
                          size="xs"
                          variant="b1"
                          emphasis="outlined"
                          icon="externalLink"
                          aria-label={`Open entry ${item.title || 'Untitled entry'} in ${item.book}`}
                          onClick={() => onOpenEntry(item)}
                        >
                          Open entry
                        </Button>
                      )}
                    </div>
                  ))}
                </div>
              )}
            </div>
          </details>

          {retrievalStats && (
            <details className="bb-lore-preview__panel">
              <summary className="bb-lore-preview__summary">
                <span className="bb-lore-preview__summary-main">
                  <Icon name="chevronRight" size={14} className="bb-lore-preview__chevron" />
                  <span className="bb-lore-preview__panel-title">Retrieval diagnostics</span>
                </span>
              </summary>
              <div className="bb-lore-preview__panel-body">
                <div className="bb-lore-preview__diag-list">
                  {numeric(retrievalStats.embeddingMinScore) && (
                    <>
                      <p className="bb-lore-preview__diag-row">
                        Min similarity: {retrievalStats.embeddingMinScore.toFixed(2)} · Best cosine:{' '}
                        {numeric(retrievalStats.bestEmbeddingScore)
                          ? retrievalStats.bestEmbeddingScore.toFixed(3)
                          : 'No positive matches'}
                      </p>
                      <p className="bb-lore-preview__diag-row">
                        Filtered below similarity threshold:{' '}
                        {retrievalStats.filteredBelowMinScore ?? 0}
                      </p>
                      <p className="bb-lore-preview__diag-row">
                        Filtered by adaptive tail: {retrievalStats.filteredByAdaptiveTail ?? 0}
                        {retrievalStats.embeddingAdaptiveCutoff > 0
                          ? ` · cutoff ${retrievalStats.embeddingAdaptiveCutoff.toFixed(3)}`
                          : ''}
                      </p>
                    </>
                  )}
                  <p className="bb-lore-preview__diag-row">
                    Gated candidates: {retrievalStats.gated ?? 0} · Phrase blocked:{' '}
                    {retrievalStats.phraseBlocked ?? 0}
                  </p>
                  {Object.entries(retrievalStats.gatedByReason || {}).map(([reason, count]) => (
                    <p key={reason} className="bb-lore-preview__diag-row">
                      {reason}: {count}
                    </p>
                  ))}
                </div>
                <p className="bb-lore-preview__diag-footnote">
                  Gate counts are aggregates, not a complete rejected-entry list.
                </p>
              </div>
            </details>
          )}
        </>
      )}
    </div>
  );
}
