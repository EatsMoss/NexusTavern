/** Reorders visible entries without removing or modifying entries outside the view. */
export function reorderWorldEntries(entries, fromIndex, toIndex, visibleEntries = entries) {
  const visible = [...visibleEntries];
  if (
    !Number.isInteger(fromIndex) || !Number.isInteger(toIndex) ||
    fromIndex < 0 || toIndex < 0 ||
    fromIndex >= visible.length || toIndex >= visible.length || fromIndex === toIndex
  ) return entries;

  const visibleUids = new Set(visible.map((entry) => Number(entry.uid)));
  const slots = entries.filter((entry) => visibleUids.has(Number(entry.uid)));
  if (slots.length !== visible.length || visibleUids.size !== visible.length) return entries;

  const [moved] = visible.splice(fromIndex, 1);
  visible.splice(toIndex, 0, moved);
  let index = 0;
  return entries.map((entry) => {
    if (!visibleUids.has(Number(entry.uid))) return entry;
    const next = visible[index];
    const slot = slots[index++];
    return { ...next, displayIndex: slot.displayIndex, order: slot.order };
  });
}