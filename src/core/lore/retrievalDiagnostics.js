/** Scanner snapshot, deliberately separate from persisted message metadata. */
export function buildLoreRetrievalDiagnostics(scan = {}) {
  return {
    activatedEntries: scan.activatedEntries || [],
    skippedEntries: scan.skippedEntries || [],
    totalTokens: scan.totalTokens ?? null,
    budgetTokens: scan.budgetTokens ?? null,
    constantTokens: scan.constantTokens ?? null,
    retrievalStats: scan.retrievalStats || null,
    facetConflict: scan.retrievalStats?.facetConflict || '',
    mode: scan.retrievalStats ? 'retrieval' : 'classic',
  };
}

export function loreMechanismLabel(value = '') {
  return ({ bm25: 'BM25', 'keyword+bm25': 'Keyword+BM25', keyword: 'Key', constant: 'Constant',
    router: 'Router', embedding: 'Embedding' })[value] || value;
}