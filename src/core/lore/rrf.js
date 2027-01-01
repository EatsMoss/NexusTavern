/** Pure weighted Reciprocal Rank Fusion. Inputs are already ranked. */
export function fuseRankedLists(lists = [], { k = 60 } = {}) {
  const offset = Number.isFinite(k) && k >= 0 ? k : 60;
  const fused = new Map();
  for (const list of Array.isArray(lists) ? lists : []) {
    if (!Number.isFinite(list?.weight) || list.weight <= 0 || !Array.isArray(list.items)) continue;
    const seen = new Set();
    list.items.forEach((item, rank) => {
      if (!item || !['string', 'number'].includes(typeof item.id)
        || (typeof item.id === 'number' && !Number.isFinite(item.id)) || seen.has(item.id)) return;
      seen.add(item.id);
      let row = fused.get(item.id);
      if (!row) {
        row = { id: item.id, score: 0, order: fused.size };
        fused.set(item.id, row);
      }
      row.score += list.weight / (offset + rank + 1);
    });
  }
  return [...fused.values()].sort((a, b) => b.score - a.score || a.order - b.order)
    .map(({ id, score }) => ({ id, score }));
}