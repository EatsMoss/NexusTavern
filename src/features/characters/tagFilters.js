import { matchesSearch } from '@core/utils/searchText.js';
import { normalizeCharacterSortMode } from './gallerySort.js';

/**
 * NexusTavern — pure tag-filter engine for the character gallery.
 *
 * Reproduces the SillyTavern + BookboundUI search-tag semantics exactly, but as
 * pure functions so the rules can be unit-tested without a DOM:
 *
 *   NOT (red, "−")  every card carrying a NOT tag is dropped
 *   AND (blue)      the card must carry EVERY AND tag
 *   OR  (green, "+") when any OR tag is set, the card must carry AT LEAST ONE
 *
 * Evaluation order matters only for readability: NOT is a hard exclusion, AND is
 * a conjunction, OR is a disjunction over the remainder.
 */

export const TAG_MODES = ['or', 'and', 'not'];

/**
 * Groups the active chip map ({ tagId: 'or'|'and'|'not' }) into three id arrays.
 */
export function splitTagChips(chipState = {}) {
  const or = [];
  const and = [];
  const not = [];

  for (const [tagId, mode] of Object.entries(chipState)) {
    if (mode === 'and') and.push(String(tagId));
    else if (mode === 'not') not.push(String(tagId));
    else if (mode === 'or') or.push(String(tagId));
  }

  return { or, and, not };
}

function matchesSplitTagChips(entityTagIds, { or, and, not }) {
  if (or.length === 0 && and.length === 0 && not.length === 0) return true;

  const entitySet = new Set((entityTagIds || []).map(String));

  // NOT: a card carrying any excluded tag is dropped outright.
  for (const tagId of not) {
    if (entitySet.has(tagId)) return false;
  }

  // AND: every required tag must be present.
  for (const tagId of and) {
    if (!entitySet.has(tagId)) return false;
  }

  // OR: at least one of the optional tags must be present.
  if (or.length > 0 && !or.some((tagId) => entitySet.has(tagId))) {
    return false;
  }

  return true;
}

/**
 * Whether a card carrying `entityTagIds` satisfies the active tag chips.
 * No chips at all matches every card.
 */
export function matchesTagChips(entityTagIds = [], chipState = {}) {
  return matchesSplitTagChips(entityTagIds, splitTagChips(chipState));
}

/**
 * Whether a card matches the free-text query. The display name, any assigned
 * tag names (via `tagNameById` or embedded `card.tags`) and the creator are all
 * searchable, mirroring BookboundUI where a query hits either the name or a tag.
 */
export function matchesTextQuery(card, query = '', tagNameById = null) {
  if (!query || !String(query).trim()) return true;
  if (matchesSearch(card?.name || '', query)) return true;
  if (matchesSearch(card?.subtitle || card?.characterMeta?.subtitle || '', query)) return true;
  if ((card?.tags || []).some((tag) => matchesSearch(tag, query))) return true;
  if (tagNameById && Array.isArray(card?.tagIds)) {
    const matchedById = card.tagIds.some((tid) => {
      const tName = tagNameById.get(String(tid)) || '';
      return tName && matchesSearch(tName, query);
    });
    if (matchedById) return true;
  }
  if (matchesSearch(card?.creator || '', query)) return true;
  return false;
}

/**
 * Applies both the text query and the tag chips, returning the visible cards.
 */
export function filterCards(cards = [], { query = '', chipState = {}, tagNameById = null } = {}) {
  const trimmedQuery = String(query || '').trim();
  const parsedChips = splitTagChips(chipState);
  const hasChips =
    parsedChips.or.length > 0 ||
    parsedChips.and.length > 0 ||
    parsedChips.not.length > 0;

  if (!trimmedQuery && !hasChips) {
    return cards;
  }

  return cards.filter(
    (card) =>
      (!trimmedQuery || matchesTextQuery(card, trimmedQuery, tagNameById)) &&
      (!hasChips || matchesSplitTagChips(card.tagIds || card.tags || [], parsedChips)),
  );
}

/**
 * Filters Pinned entries (`item`, `folder`, `tag-folder`) using the exact same
 * free-text search (`matchesTextQuery`), OR/AND/NOT tag chips (`chipState`), and
 * top category filter (`characters` / `groups` / `tags` when `isSplitMode` is active).
 *
 * Returns the original `entries` reference in O(1) when no filter is active.
 */
export function filterPinnedEntries(
  entries = [],
  {
    query = '',
    chipState = {},
    entityFilter = 'characters',
    isSplitMode = false,
    tagNameById = null,
  } = {},
) {
  const trimmedQuery = String(query || '').trim();
  const parsedChips = splitTagChips(chipState);
  const hasChips =
    parsedChips.or.length > 0 ||
    parsedChips.and.length > 0 ||
    parsedChips.not.length > 0;
  const splitEntity =
    isSplitMode && (entityFilter === 'groups' || entityFilter === 'tags')
      ? entityFilter
      : 'all';

  if (!trimmedQuery && !hasChips && splitEntity === 'all') {
    return entries;
  }

  const cardMatchesConstraints = (card) => {
    if (!card) return false;
    if (splitEntity === 'groups' && !card.isGroup) return false;
    if (hasChips && !matchesSplitTagChips(card.tagIds || card.tags || [], parsedChips)) {
      return false;
    }
    return true;
  };

  const out = [];

  for (const entry of entries) {
    if (!entry) continue;

    if (entry.type === 'item') {
      if (splitEntity === 'tags') continue;
      const card = entry.card;
      if (!cardMatchesConstraints(card)) continue;
      if (trimmedQuery && !matchesTextQuery(card, trimmedQuery, tagNameById)) continue;
      out.push(entry);
      continue;
    }

    if (entry.type === 'folder') {
      if (splitEntity === 'tags') continue;
      const constrainedItems = (entry.items || []).filter(cardMatchesConstraints);
      if (constrainedItems.length === 0) continue;

      if (!trimmedQuery) {
        out.push(
          constrainedItems.length === (entry.items || []).length
            ? entry
            : { ...entry, items: constrainedItems },
        );
        continue;
      }

      if (matchesSearch(entry.name || '', trimmedQuery)) {
        out.push(
          constrainedItems.length === (entry.items || []).length
            ? entry
            : { ...entry, items: constrainedItems },
        );
        continue;
      }

      const matchedItems = constrainedItems.filter((m) =>
        matchesTextQuery(m, trimmedQuery, tagNameById),
      );
      if (matchedItems.length > 0) {
        out.push({ ...entry, items: matchedItems });
      }
      continue;
    }

    if (entry.type === 'tag-folder') {
      if (splitEntity === 'groups') continue;
      const folderTagId = String(entry.tagId ?? '');
      if (hasChips && parsedChips.not.includes(folderTagId)) continue;

      const folderNameMatches = trimmedQuery
        ? matchesSearch(entry.name || '', trimmedQuery)
        : true;

      if (splitEntity === 'tags') {
        if (folderNameMatches) {
          out.push(entry);
        } else {
          const matchedByMember = (entry.items || []).filter((m) =>
            matchesTextQuery(m, trimmedQuery, tagNameById),
          );
          if (matchedByMember.length > 0) {
            out.push({ ...entry, items: matchedByMember });
          }
        }
        continue;
      }

      const constrainedItems = hasChips
        ? (entry.items || []).filter((m) =>
            matchesSplitTagChips(m.tagIds || m.tags || [], parsedChips),
          )
        : entry.items || [];

      if (hasChips && constrainedItems.length === 0 && !parsedChips.or.includes(folderTagId) && !parsedChips.and.includes(folderTagId)) {
        continue;
      }

      if (!trimmedQuery) {
        out.push(
          constrainedItems.length === (entry.items || []).length
            ? entry
            : { ...entry, items: constrainedItems },
        );
      } else if (folderNameMatches) {
        out.push(
          constrainedItems.length === (entry.items || []).length
            ? entry
            : { ...entry, items: constrainedItems },
        );
      } else {
        const matchedItems = constrainedItems.filter((m) =>
          matchesTextQuery(m, trimmedQuery, tagNameById),
        );
        if (matchedItems.length > 0) {
          out.push({ ...entry, items: matchedItems });
        }
      }
    }
  }

  return out;
}

/**
 * Counts how many cards carry each tag, so the picker can show a badge per tag.
 * Returns a `{ [tagId]: count }` map.
 */
export function countCardsByTag(cards = []) {
  const counts = {};
  for (const card of cards) {
    for (const tagId of card.tagIds || []) {
      const key = String(tagId);
      counts[key] = (counts[key] || 0) + 1;
    }
  }
  return counts;
}

function resolveLastMessageSortMs(entity) {
  if (!entity) return 0;

  const explicitMsgCount =
    entity.latestChatMessageCount !== undefined && entity.latestChatMessageCount !== null
      ? Number(entity.latestChatMessageCount)
      : null;

  if (explicitMsgCount !== null && Number.isFinite(explicitMsgCount) && explicitMsgCount <= 0) {
    return 0;
  }

  const explicitChatsCount =
    entity.chatsCount !== undefined && entity.chatsCount !== null
      ? Number(entity.chatsCount)
      : null;
  if (explicitChatsCount !== null && Number.isFinite(explicitChatsCount) && explicitChatsCount <= 0) {
    return 0;
  }

  if (
    typeof entity.lastMessageTimestampMs === 'number' &&
    Number.isFinite(entity.lastMessageTimestampMs)
  ) {
    return entity.lastMessageTimestampMs;
  }

  if (
    typeof entity.sortTimestampMs === 'number' &&
    Number.isFinite(entity.sortTimestampMs) &&
    entity.sortTimestampMs > 0
  ) {
    return entity.sortTimestampMs;
  }

  if (entity.latestChatLastMessageAt !== undefined) {
    if (!entity.latestChatLastMessageAt) return 0;
    const parsedLast = Date.parse(entity.latestChatLastMessageAt);
    return Number.isFinite(parsedLast) && parsedLast > 0 ? parsedLast : 0;
  }

  if (entity.latestChatMtime) {
    const parsedMtime = Date.parse(entity.latestChatMtime);
    if (Number.isFinite(parsedMtime) && parsedMtime > 0) return parsedMtime;
  }

  return 0;
}

function resolveAddedSortMs(entity) {
  if (!entity) return 0;
  if (
    typeof entity.addedTimestampMs === 'number' &&
    Number.isFinite(entity.addedTimestampMs)
  ) {
    return entity.addedTimestampMs;
  }
  const added = Number(entity.dateAdded || 0);
  if (Number.isFinite(added) && added > 0) return added;
  if (entity.lastModified) {
    const parsed = Date.parse(entity.lastModified);
    if (Number.isFinite(parsed) && parsed > 0) return parsed;
  }
  return 0;
}

export { normalizeCharacterSortMode } from './gallerySort.js';

/**
 * Sorts cards/groups by last message, addition date or name in either direction:
 * - `messages` (default, also legacy `'recent'`): strictly by latest real message timestamp;
 *   cards with `0` messages always sink to the bottom (sorted there by date added, then A–Z).
 * - `added`: newest added cards first (`dateAdded` descending, then A–Z).
 * - `messages-asc` / `added-asc`: oldest first; empty chats still remain last.
 * - `az`: strict alphabetical ascending (`A–Z`).
 * - `za`: strict alphabetical descending (`Z–A`).
 */
export function sortCards(cards = [], sortMode = 'messages') {
  const mode = normalizeCharacterSortMode(sortMode);
  const ascending = mode === 'messages-asc' || mode === 'added-asc';
  const direction = ascending ? 1 : -1;
  const sorted = [...cards];

  sorted.sort((a, b) => {
    if (mode === 'az') {
      return String(a.name || '').localeCompare(String(b.name || ''));
    }

    if (mode === 'za') {
      return String(b.name || '').localeCompare(String(a.name || ''));
    }

    if (mode === 'added' || mode === 'added-asc') {
      const aAdded = resolveAddedSortMs(a);
      const bAdded = resolveAddedSortMs(b);
      if (aAdded !== bAdded) return direction * (aAdded - bAdded);
      return String(a.name || '').localeCompare(String(b.name || ''));
    }

    const aMsgTime = resolveLastMessageSortMs(a);
    const bMsgTime = resolveLastMessageSortMs(b);
    const aHasMessages = aMsgTime > 0;
    const bHasMessages = bMsgTime > 0;

    if (aHasMessages !== bHasMessages) {
      return aHasMessages ? -1 : 1;
    }

    if (aHasMessages && aMsgTime !== bMsgTime) {
      return direction * (aMsgTime - bMsgTime);
    }

    const aAdded = resolveAddedSortMs(a);
    const bAdded = resolveAddedSortMs(b);
    if (aAdded !== bAdded) return bAdded - aAdded;

    return String(a.name || '').localeCompare(String(b.name || ''));
  });

  return sorted;
}
