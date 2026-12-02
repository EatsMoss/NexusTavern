/**
 * Pure helpers for chat message bulk multi-select ("avalanche" from the latest
 * selectable message up to the chosen target message) and message editor
 * keyboard shortcut resolution inherited from the composer send bar.
 */

/**
 * Computes the avalanche selection array for entering multi-select on `targetIndex`:
 * selects every selectable message from `targetIndex` through the latest message.
 *
 * @param {number[]} selectableIndices - Sorted ascending list of selectable message indices
 * @param {number} targetIndex - Message index where multi-select was triggered
 * @returns {number[]}
 */
export function computeAvalancheSelectionFrom(selectableIndices = [], targetIndex) {
  if (!Array.isArray(selectableIndices) || selectableIndices.length === 0) {
    return [];
  }
  const pos = selectableIndices.indexOf(targetIndex);
  if (pos === -1) {
    return [];
  }
  return selectableIndices.slice(pos);
}

/**
 * Computes the next avalanche selection when clicking/toggling `targetIndex`:
 * - Always keeps the selection as a contiguous suffix `[k .. last]` (from the
 *   latest message back to the chosen boundary), or `[]` when cleared.
 * - Clicking an unselected message extends the avalanche to `[targetIndex .. last]`.
 * - Clicking an already-selected message shrinks the avalanche below `targetIndex`
 *   (i.e. keeps messages strictly after `targetIndex`), or clears if `targetIndex`
 *   is the latest message.
 *
 * @param {number[]} selectableIndices - Sorted ascending list of selectable message indices
 * @param {number[]} currentSelected - Currently selected message indices
 * @param {number} targetIndex - Clicked/toggled message index
 * @returns {number[]}
 */
export function toggleAvalancheSelection(
  selectableIndices = [],
  currentSelected = [],
  targetIndex,
) {
  if (!Array.isArray(selectableIndices) || selectableIndices.length === 0) {
    return [];
  }
  const pos = selectableIndices.indexOf(targetIndex);
  if (pos === -1) {
    return Array.isArray(currentSelected) ? [...currentSelected] : [];
  }
  const selectedSet = new Set(Array.isArray(currentSelected) ? currentSelected : []);
  if (selectedSet.has(targetIndex)) {
    return selectableIndices.slice(pos + 1);
  }
  return selectableIndices.slice(pos);
}

/**
 * Resolves whether a `keydown` event inside the inline message editor should
 * trigger saving the edit, matching the active composer send-bar mode.
 *
 * @param {KeyboardEvent | { key?: string, shiftKey?: boolean, ctrlKey?: boolean, metaKey?: boolean, altKey?: boolean, isComposing?: boolean }} event
 * @param {'enter' | 'ctrl-enter' | 'button-only'} enterMode
 * @param {{ isMobile?: boolean }} [options]
 * @returns {boolean}
 */
export function shouldSubmitMessageEditOnKeyDown(
  event,
  enterMode = 'enter',
  { isMobile = false } = {},
) {
  if (!event || event.key !== 'Enter') return false;
  if (event.isComposing || event.altKey) return false;
  if (enterMode === 'button-only') return false;
  if (enterMode === 'ctrl-enter') {
    return Boolean(event.ctrlKey || event.metaKey);
  }
  return !event.shiftKey && !event.ctrlKey && !event.metaKey && !isMobile;
}
