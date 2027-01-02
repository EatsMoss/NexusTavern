/**
 * Isomorphic sorting & SillyTavern-compatible tie-breaking for World Info (Lorebook) entries.
 *
 * Used in two places:
 * 1. `worldInfoEngine.js` — deterministic prompt insertion order when entries share the same `order`.
 * 2. `JournalBookView.jsx` — visual list sorting without mutating `entry.order` or `treeOrder`.
 */

import { WI_POSITION, estimateLoreTokens } from './worldInfoModel.js';

/** Canonical prompt placement rank (top of prompt -> bottom of prompt). */
const POSITION_PROMPT_RANK = Object.freeze({
  [WI_POSITION.BEFORE_CHAR]: 0,
  [WI_POSITION.AFTER_CHAR]: 1,
  [WI_POSITION.EM_TOP]: 2,
  [WI_POSITION.EM_BOTTOM]: 3,
  [WI_POSITION.AN_TOP]: 4,
  [WI_POSITION.AN_BOTTOM]: 5,
  [WI_POSITION.AT_DEPTH]: 6,
  [WI_POSITION.OUTLET]: 7,
});

function toFiniteNumber(value, fallback = 0) {
  const num = Number(value);
  return Number.isFinite(num) ? num : fallback;
}

export function getPositionPromptRank(position) {
  const pos = toFiniteNumber(position, WI_POSITION.BEFORE_CHAR);
  return Object.prototype.hasOwnProperty.call(POSITION_PROMPT_RANK, pos)
    ? POSITION_PROMPT_RANK[pos]
    : 99;
}

/**
 * Compares two entries by prompt insertion location (position slot, then @Depth descending
 * so deeper/earlier history entries come first, then role, then outlet name).
 */
export function compareEntryPlacement(a, b) {
  const rankDiff = getPositionPromptRank(a?.position) - getPositionPromptRank(b?.position);
  if (rankDiff !== 0) return rankDiff;

  const posA = toFiniteNumber(a?.position, WI_POSITION.BEFORE_CHAR);
  if (posA === WI_POSITION.AT_DEPTH) {
    const depthDiff = toFiniteNumber(b?.depth, 4) - toFiniteNumber(a?.depth, 4);
    if (depthDiff !== 0) return depthDiff;
    const roleDiff = toFiniteNumber(a?.role, 0) - toFiniteNumber(b?.role, 0);
    if (roleDiff !== 0) return roleDiff;
  } else if (posA === WI_POSITION.OUTLET) {
    const outletDiff = String(a?.outletName || '').localeCompare(String(b?.outletName || ''), undefined, {
      sensitivity: 'base',
    });
    if (outletDiff !== 0) return outletDiff;
  }

  return 0;
}

/**
 * Deterministic SillyTavern-compatible insertion order comparator for two normalized entries:
 * 1. `order` ascending (higher order = injected later / closer to generation point)
 * 2. `constant` first (constant entries precede conditional entries on tied order)
 * 3. Insertion placement (`position` rank, `@Depth` descending, `role` ascending, `outletName`)
 * 4. `uid` ascending
 */
export function compareWorldEntriesByOrder(a, b) {
  const orderDiff = toFiniteNumber(a?.order, 100) - toFiniteNumber(b?.order, 100);
  if (orderDiff !== 0) return orderDiff;

  const constDiff = (b?.constant ? 1 : 0) - (a?.constant ? 1 : 0);
  if (constDiff !== 0) return constDiff;

  const placementDiff = compareEntryPlacement(a, b);
  if (placementDiff !== 0) return placementDiff;

  return toFiniteNumber(a?.uid, 0) - toFiniteNumber(b?.uid, 0);
}

/**
 * Engine wrapper for activated items `{ entry, bookName }`.
 * Keeps `order` primary, then constant -> placement -> uid -> bookName.
 */
export function compareActivatedWorldEntries(a, b) {
  const entryDiff = compareWorldEntriesByOrder(a?.entry, b?.entry);
  if (entryDiff !== 0) return entryDiff;
  return String(a?.bookName || '').localeCompare(String(b?.bookName || ''), undefined, {
    sensitivity: 'base',
  });
}

/**
 * Prompt-order comparator for the UI "Prompt Priority" view:
 * Groups by actual prompt slot (position / depth / role), then `order`, then constant, then `uid`.
 */
export function compareWorldEntriesByPromptPriority(a, b) {
  const placementDiff = compareEntryPlacement(a, b);
  if (placementDiff !== 0) return placementDiff;
  return compareWorldEntriesByOrder(a, b);
}

export function getEffectiveEntryProbability(entry) {
  if (!entry || entry.useProbability === false) return 100;
  return Math.max(0, Math.min(100, toFiniteNumber(entry.probability, 100)));
}

export const WORLD_ENTRY_SORT_OPTIONS = Object.freeze([
  { id: 'manual', label: 'Manual', defaultDir: 'asc', description: 'Custom folders & drag order' },
  { id: 'order', label: 'Order', defaultDir: 'asc', description: 'Priority Order (insertion queue)' },
  { id: 'priority', label: 'Prompt Slot', defaultDir: 'asc', description: 'Actual prompt position, depth & order' },
  { id: 'title', label: 'Title', defaultDir: 'asc', description: 'Alphabetical by entry title' },
  { id: 'tokens', label: 'Tokens', defaultDir: 'desc', description: 'Estimated token size' },
  { id: 'uid', label: 'UID', defaultDir: 'asc', description: 'Entry numeric UID' },
  { id: 'probability', label: 'Probability', defaultDir: 'desc', description: 'Trigger probability (%)' },
]);

export function getDefaultSortDirection(sortId) {
  const found = WORLD_ENTRY_SORT_OPTIONS.find((opt) => opt.id === sortId);
  return found?.defaultDir || 'asc';
}

/**
 * Returns a new sorted array of entries for visual display.
 * Never mutates input entries or their `order` / `displayIndex`.
 */
export function sortWorldEntries(entries = [], sortId = 'manual', direction = 'asc') {
  const list = Array.isArray(entries) ? [...entries] : [];
  if (sortId === 'manual' || list.length <= 1) return list;

  const dir = direction === 'desc' ? -1 : 1;

  if (sortId === 'tokens') {
    const tokenCache = new Map(list.map((entry) => [entry, estimateLoreTokens(entry?.content)]));
    return list.sort((a, b) => {
      const diff = (tokenCache.get(a) - tokenCache.get(b)) * dir;
      return diff !== 0 ? diff : compareWorldEntriesByOrder(a, b);
    });
  }

  if (sortId === 'title') {
    const resolveSortTitle = (entry) => {
      const cleanTitle = String(entry?.comment || '').trim();
      if (cleanTitle) return cleanTitle;
      const keys = Array.isArray(entry?.key)
        ? entry.key.map((k) => String(k || '').trim()).filter(Boolean)
        : [];
      if (keys.length > 0) return keys.slice(0, 3).join(', ');
      return `Entry #${toFiniteNumber(entry?.uid, 0)}`;
    };
    const titleCache = new Map(list.map((entry) => [entry, resolveSortTitle(entry)]));
    return list.sort((a, b) => {
      const diff =
        titleCache.get(a).localeCompare(titleCache.get(b), undefined, {
          sensitivity: 'base',
          numeric: true,
        }) * dir;
      return diff !== 0 ? diff : toFiniteNumber(a?.uid, 0) - toFiniteNumber(b?.uid, 0);
    });
  }

  return list.sort((a, b) => {
    if (sortId === 'order') {
      return compareWorldEntriesByOrder(a, b) * dir;
    }
    if (sortId === 'priority') {
      return compareWorldEntriesByPromptPriority(a, b) * dir;
    }
    if (sortId === 'uid') {
      return (toFiniteNumber(a?.uid, 0) - toFiniteNumber(b?.uid, 0)) * dir;
    }
    if (sortId === 'probability') {
      const probDiff = (getEffectiveEntryProbability(a) - getEffectiveEntryProbability(b)) * dir;
      return probDiff !== 0 ? probDiff : compareWorldEntriesByOrder(a, b);
    }
    return 0;
  });
}
