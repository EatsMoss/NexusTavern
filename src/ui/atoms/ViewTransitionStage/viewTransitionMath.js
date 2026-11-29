/**
 * Pure M3 Shared Axis & Fade-Through transition resolver for `ViewTransitionStage`.
 *
 * Variants:
 *  - `'none'`: initial mount or unchanged view key
 *  - `'tab'`: M3 fade-through + subtle vertical lift (`4px`, `150ms`) when switching peer tabs
 *  - `'drill-forward'`: M3 Shared Axis X enter from right (`+12px -> 0`, `180ms`) when navigating deeper
 *  - `'drill-back'`: M3 Shared Axis X enter from left (`-12px -> 0`, `180ms`) when returning to parent hub
 */
export function resolveViewTransitionVariant({
  prevKey,
  nextKey,
  prevDepth = 0,
  nextDepth = 0,
  mode = 'auto',
} = {}) {
  const normPrevKey = prevKey === undefined || prevKey === null ? '' : String(prevKey);
  const normNextKey = nextKey === undefined || nextKey === null ? '' : String(nextKey);
  const pDepth = Number.isFinite(Number(prevDepth)) ? Number(prevDepth) : 0;
  const nDepth = Number.isFinite(Number(nextDepth)) ? Number(nextDepth) : 0;

  if (prevKey === undefined || (normPrevKey === normNextKey && pDepth === nDepth)) {
    return 'none';
  }

  if (mode === 'tab') {
    return 'tab';
  }

  if (mode === 'drill' || pDepth !== nDepth) {
    if (nDepth > pDepth) return 'drill-forward';
    if (nDepth < pDepth) return 'drill-back';
    return 'drill-forward';
  }

  return 'tab';
}
