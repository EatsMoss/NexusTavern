

/** Pure card summary and tag projection rules. */
function extractCardSummaryCore(card) {
  const greetingsCount = 1 + (card.alternate_greetings?.length || 0);
  const loreEntriesCount = Array.isArray(card.character_book?.entries)
    ? card.character_book.entries.length
    : card.character_book?.entries && typeof card.character_book.entries === 'object'
      ? Object.keys(card.character_book.entries).length
      : 0;

  return {
    avatar: card.avatar,
    name: card.name,
    creator: card.creator,
    character_version: card.character_version,
    spec: card.spec,
    spec_version: card.spec_version,
    hasCcv3Chunk: Boolean(card.hasCcv3Chunk),
    hasCharaChunk: Boolean(card.hasCharaChunk),
    fav: Boolean(card.fav),
    tags: Array.isArray(card.tags) ? card.tags : [],
    chat: card.chat || '',
    descriptionPreview: String(card.description || '').slice(0, 220),
    firstMesPreview: String(card.first_mes || '').slice(0, 220),
    creatorNotesPreview: String(card.creator_notes || '').slice(0, 180),
    greetingsCount,
    hasLorebook: loreEntriesCount > 0,
    loreEntriesCount,
    primaryWorld: String(card.extensions?.world || '').trim(),
    fileSize: card.fileSize,
    lastModified: card.lastModified,
  };
}

function resolveMergedTags(card, settings, prebuiltTagById = null) {
  const tagMap = settings?.tag_map || {};
  const tagById =
    prebuiltTagById ||
    new Map((Array.isArray(settings?.tags) ? settings.tags : []).map((t) => [t.id, t.name]));

  const mappedIds = Array.isArray(tagMap[card.avatar]) ? tagMap[card.avatar] : [];
  const mappedNames = mappedIds.map((id) => tagById.get(id)).filter(Boolean);

  const merged = new Set([...(card.tags || []), ...mappedNames]);
  return Array.from(merged);
}

function resolveMappedTagIds(card, settings) {
  const tagMap = settings?.tag_map || {};
  const mapped = tagMap[card.avatar];
  return Array.isArray(mapped) ? mapped.map(String) : [];
}

export { extractCardSummaryCore, resolveMergedTags, resolveMappedTagIds };
