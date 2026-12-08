import React, { useMemo, useRef } from 'react';
import {
  Button,
  Badge,
  Icon,
  SortDisplayToolbar,
  CharacterCardTile,
  CharacterCardRow,
  FolderTile,
  EmptyState,
  ProgressIndicator,
  ScrollIndicator,
  Skeleton,
  SkeletonListRow,
  ViewTransitionStage,
} from '@ui/index.js';
import { useVirtualWindow } from '@core/hooks/useVirtualWindow.js';
import {
  filterCards,
  sortCards,
  countCardsByTag,
  normalizeCharacterSortMode,
} from './tagFilters.js';
import './CharacterGallery.css';
import { characterSortOptions } from './gallerySort.js';

function resolveSortSubtitleLabel(sortMode) {
  const mode = normalizeCharacterSortMode(sortMode);
  if (mode === 'added') return 'Recently added';
  if (mode === 'added-asc') return 'Oldest additions';
  if (mode === 'messages-asc') return 'Oldest chats';
  if (mode === 'az') return 'Alphabetical (A–Z)';
  if (mode === 'za') return 'Alphabetical (Z–A)';
  return 'Latest messages';
}

/**
 * NexusTavern — character gallery section (All / Groups / Tags / Pinned).
 *
 * Top workspace search & category chips live at the top of `CharacterTome`.
 * This component renders the section header (with `Cards / List` and `Recent / A–Z`
 * toggles) and the virtualized 2:3 card grid or compact list.
 */
export function CharacterGallery({
  cards = [],
  groups = [],
  visibleCards: externalVisibleCards = null,
  visibleGroups: externalVisibleGroups = null,
  tags = [],
  pinnedEntries = [],
  visiblePinnedCount: externalVisiblePinnedCount = null,
  gallery,
  gridStyle: externalGridStyle,
  selectedId,
  multiSelectActive = false,
  multiSelectedIds = [],
  onToggleMultiSelect,
  onTriggerImportFiles,
  onOpenCreateModal,
  onOpenCreateGroup,
  onStartCreateTag,
  onResetFilters,
  onSelect,
  onOpen,
  onTogglePin,
  openTagFolderId = null,
  onOpenTag,
  onStartPointerDrag,
  dragState = null,
  hiddenTagIds = [],
  kebabItemsFor,
  kebabItemsForTagFolder,
  userName = 'User',
  pinnedSlot = null,
  isSplitMode = false,
  chromeRef,
  scrollRef: externalScrollRef,
  loading = false,
}) {
  const internalScrollRef = useRef(null);
  const resolvedScrollRef = externalScrollRef || internalScrollRef;
  const {
    query,
    chipState,
    activeChipIds,
    layoutMode = 'grid',
    sortMode,
    entityFilter,
    gridStyle: galleryGridStyle,
  } = gallery;

  const isPinnedMode = !isSplitMode && entityFilter === 'pinned';
  const supportsListMode = entityFilter === 'characters' || entityFilter === 'groups';
  const isListMode = layoutMode === 'list' && supportsListMode;

  const gridStyle = externalGridStyle || galleryGridStyle;

  const tagNameById = useMemo(() => {
    const map = new Map();
    for (const tag of tags) map.set(String(tag.id), String(tag.name || ''));
    return map;
  }, [tags]);

  const tagCounts = useMemo(() => countCardsByTag(cards), [cards]);

  const tagPreviewMap = useMemo(() => {
    const map = new Map();
    for (const card of cards) {
      const cardTagIds = card.tagIds || card.tags || [];
      for (const tid of cardTagIds) {
        const key = String(tid);
        let list = map.get(key);
        if (!list) {
          list = [];
          map.set(key, list);
        }
        if (list.length < 4) list.push(card);
      }
    }
    return map;
  }, [cards]);

  const hiddenTagSet = useMemo(
    () => new Set((hiddenTagIds || []).map(String)),
    [hiddenTagIds],
  );

  const multiSelectedSet = useMemo(
    () => new Set(multiSelectedIds || []),
    [multiSelectedIds],
  );

  const visibleCards = useMemo(() => {
    if (Array.isArray(externalVisibleCards)) {
      return externalVisibleCards;
    }
    const nonHidden =
      hiddenTagSet.size === 0
        ? cards
        : cards.filter(
            (c) => !(c.tagIds || c.tags || []).some((tid) => hiddenTagSet.has(String(tid))),
          );
    const filtered = filterCards(nonHidden, { query, chipState, tagNameById });
    return sortCards(filtered, sortMode);
  }, [externalVisibleCards, cards, hiddenTagSet, query, chipState, tagNameById, sortMode]);

  const visibleGroups = useMemo(() => {
    if (Array.isArray(externalVisibleGroups)) {
      return externalVisibleGroups;
    }
    const nonHidden =
      hiddenTagSet.size === 0
        ? groups
        : groups.filter(
            (g) => !(g.tagIds || g.tags || []).some((tid) => hiddenTagSet.has(String(tid))),
          );
    const filtered = filterCards(nonHidden, { query, chipState, tagNameById });
    return sortCards(filtered, sortMode);
  }, [externalVisibleGroups, groups, hiddenTagSet, query, chipState, tagNameById, sortMode]);

  const visibleTags = useMemo(() => {
    const q = query.trim().toLowerCase();
    const list = !q
      ? [...tags]
      : tags.filter((tag) => String(tag.name || '').toLowerCase().includes(q));
    const resolvedSort = normalizeCharacterSortMode(sortMode);
    if (resolvedSort === 'az') {
      list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    } else if (resolvedSort === 'za') {
      list.sort((a, b) => String(b.name || '').localeCompare(String(a.name || '')));
    } else if (resolvedSort === 'added') {
      list.sort((a, b) => {
        const diff = Number(b.createDate || 0) - Number(a.createDate || 0);
        if (diff !== 0) return diff;
        return String(a.name || '').localeCompare(String(b.name || ''));
      });
    }
    return list;
  }, [tags, query, sortMode]);

  const visiblePinnedCount =
    typeof externalVisiblePinnedCount === 'number'
      ? externalVisiblePinnedCount
      : pinnedEntries.length;

  const totalShown = isPinnedMode
    ? visiblePinnedCount
    : entityFilter === 'tags'
      ? visibleTags.length
      : entityFilter === 'groups'
        ? visibleGroups.length
        : visibleCards.length;

  const colsCount = Math.max(1, Number(gridStyle?.['--bb-char-cols']) || 5);
  const gridGap = parseFloat(gridStyle?.['--bb-char-grid-gap']) || 8;
  const activeChipsKey = activeChipIds.map((id) => `${id}:${chipState[id]}`).join('|');
  const windowResetKey = `${entityFilter}|${sortMode}|${isListMode ? 'list' : 'grid'}|${query}|${activeChipsKey}`;

  const normalizedGroups = useMemo(
    () =>
      visibleGroups.map((group) => ({
        id: group.id,
        name: group.name,
        subtitle: group.subtitle || '',
        chatsCount: group.chatsCount ?? 0,
        latestChatMessageCount: group.latestChatMessageCount ?? null,
        latestChatLastMessageAt: group.latestChatLastMessageAt ?? group.latestChatMtime ?? null,
        latestChatMtime: group.latestChatMtime ?? null,
        latestChatPreview: group.latestChatPreview || '',
        memberCount: group.memberCount ?? group.members?.length ?? 0,
        thumbnailUrl: group.thumbnailUrl || group.avatarUrl,
        avatarUrl: group.avatarUrl,
        pinned: group.pinned,
        isGroup: true,
      })),
    [visibleGroups],
  );

  const {
    startIndex: windowStart,
    endIndex: windowEnd,
    topPaddingPx,
    bottomPaddingPx,
  } = useVirtualWindow({
    scrollRef: resolvedScrollRef,
    totalItems: totalShown,
    cols: isListMode ? 1 : colsCount,
    isList: isListMode,
    aspect: 'portrait',
    rowGap: isListMode ? 2 : gridGap,
    colGap: gridGap,
    horizontalPadding: 0,
    basePaddingTop: isListMode ? 2 : 0,
    basePaddingBottom: 8,
    overscanRows: isListMode ? 5 : colsCount <= 3 ? 3 : 2,
    enabled: true,
    sampleSelector: isListMode ? '.bb-char-row' : '',
    resetKey: windowResetKey,
  });

  const slicedCards = useMemo(
    () => (entityFilter === 'characters' ? visibleCards.slice(windowStart, windowEnd) : []),
    [entityFilter, visibleCards, windowStart, windowEnd],
  );

  const slicedGroups = useMemo(
    () => (entityFilter === 'groups' ? normalizedGroups.slice(windowStart, windowEnd) : []),
    [entityFilter, normalizedGroups, windowStart, windowEnd],
  );

  const slicedTags = useMemo(
    () => (entityFilter === 'tags' ? visibleTags.slice(windowStart, windowEnd) : []),
    [entityFilter, visibleTags, windowStart, windowEnd],
  );

  const virtualContainerStyle = useMemo(() => {
    const padStyle = {
      paddingTop: `${topPaddingPx}px`,
      paddingBottom: `${bottomPaddingPx}px`,
    };
    return isListMode ? padStyle : { ...gridStyle, ...padStyle };
  }, [isListMode, gridStyle, topPaddingPx, bottomPaddingPx]);

  const baseCount = isPinnedMode
    ? pinnedEntries.length
    : entityFilter === 'tags'
      ? tags.length
      : entityFilter === 'groups'
        ? groups.length
        : cards.length;
  const sectionLabel = isPinnedMode
    ? 'Starred'
    : entityFilter === 'tags'
      ? 'Tags'
      : entityFilter === 'groups'
        ? 'Groups'
        : 'All';
  const sectionIcon = isPinnedMode
    ? 'star'
    : entityFilter === 'tags'
      ? 'tags'
      : entityFilter === 'groups'
        ? 'users'
        : 'gridView';
  const countReadout =
    totalShown !== baseCount ? `${totalShown} / ${baseCount}` : `${baseCount}`;
  const isFilteredSubset = totalShown !== baseCount;
  const unifiedSubtitle = isFilteredSubset
    ? `Showing ${totalShown} of ${baseCount}`
    : isPinnedMode
      ? 'Custom order · drag to arrange'
      : resolveSortSubtitleLabel(sortMode);

  return (
    <div className="bb-char-gallery" data-privacy-snippets={entityFilter === 'characters' ? 'all' : undefined}>
      <div className="bb-char-gallery__chrome" ref={chromeRef}>
        <div className="bb-char-gallery__section-header">
          <div className="bb-char-gallery__section-meta">
            {isSplitMode ? (
              <span className="bb-char-gallery__section-title">
                <Icon
                  name={sectionIcon}
                  size={13}
                  className="bb-char-gallery__section-title-icon"
                />
                <span>{sectionLabel}</span>
                <Badge size="sm" mono>{countReadout}</Badge>
              </span>
            ) : (
              <span
                className={[
                  'bb-char-gallery__section-subtitle',
                  isFilteredSubset ? 'bb-char-gallery__section-subtitle--filtered' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
              >
                {unifiedSubtitle}
              </span>
            )}
          </div>

          {!isPinnedMode && (
            <div className="bb-char-gallery__header-actions">
              <SortDisplayToolbar
                options={characterSortOptions(sortMode, gallery.setSortMode)}
                layoutMode={isListMode ? 'list' : 'grid'}
                onLayoutChange={gallery.setLayoutMode}
                showDisplay={supportsListMode}
              />
            </div>
          )}
        </div>
      </div>

      <ViewTransitionStage
        viewKey={isSplitMode ? 'split' : entityFilter}
        mode="tab"
        fill
        className="bb-char-gallery__stage"
      >
        {loading && visibleCards.length > 0 && (
          <ProgressIndicator
            variant="linear"
            size="sm"
            overlay="top"
            ariaLabel="Updating character gallery"
          />
        )}
        {isPinnedMode ? (
          pinnedSlot
        ) : (
          <>
            <div
              className="bb-char-gallery__scroll bb-scrollbar--hidden"
              ref={resolvedScrollRef}
            >
              {entityFilter === 'groups' ? (
        <div
          className={isListMode ? 'bb-char-gallery__list' : 'bb-char-gallery__grid'}
          style={virtualContainerStyle}
        >
          {slicedGroups.map((groupItem) => {
            const isDraggingGroup =
              dragState?.active &&
              dragState.sourceOrigin === 'all' &&
              dragState.draggedCard?.id === groupItem.id;
            return (
              <div
                key={groupItem.id}
                className={`bb-char-gallery__item ${isDraggingGroup ? 'is-dragging-source' : ''}`.trim()}
                onPointerDown={(e) => {
                  if (
                    e.target.closest(
                      '.bb-char-tile__actions, .bb-char-tile__pin--btn, .bb-char-row__actions, .bb-kebab-menu',
                    )
                  ) {
                    return;
                  }
                  if (multiSelectActive || e.ctrlKey || e.metaKey || e.shiftKey) return;
                  onStartPointerDrag?.(e, {
                    sourceOrigin: 'all',
                    sourceType: 'item',
                    fromRow: isListMode,
                    card: groupItem,
                    onClick: () => onSelect?.(groupItem.id),
                    onDoubleClick: () => {
                      onSelect?.(groupItem.id);
                      onOpen?.(groupItem.id);
                    },
                  });
                }}
              >
                {isListMode ? (
                  <CharacterCardRow
                    item={groupItem}
                    userName={userName}
                    showPinBadge={true}
                    selected={groupItem.id === selectedId}
                    multiSelectActive={multiSelectActive}
                    multiSelected={multiSelectedSet.has(groupItem.id)}
                    onToggleMultiSelect={onToggleMultiSelect}
                    onSelect={onSelect}
                    onOpen={onOpen}
                    kebabItemsFor={kebabItemsFor}
                  />
                ) : (
                  <CharacterCardTile
                    item={groupItem}
                    showPinBadge={true}
                    selected={groupItem.id === selectedId}
                    multiSelectActive={multiSelectActive}
                    multiSelected={multiSelectedSet.has(groupItem.id)}
                    onToggleMultiSelect={onToggleMultiSelect}
                    onSelect={onSelect}
                    onOpen={onOpen}
                    onTogglePin={onTogglePin}
                    kebabItemsFor={kebabItemsFor}
                  />
                )}
              </div>
            );
          })}
          {loading && visibleGroups.length === 0 && (
            <>
              {isListMode
                ? Array.from({ length: 4 }).map((_, idx) => (
                    <SkeletonListRow key={`sk-grp-row-${idx}`} avatarVariant="portrait" />
                  ))
                : Array.from({ length: 6 }).map((_, idx) => (
                    <Skeleton key={`sk-grp-card-${idx}`} variant="card" />
                  ))}
            </>
          )}
          {visibleGroups.length === 0 && !loading && (
            <EmptyState
              icon="users"
              title={groups.length === 0 ? 'No group chats yet' : 'No matching groups'}
              description={
                groups.length === 0
                  ? 'Combine multiple characters into a shared group chat.'
                  : 'No groups match the current search and tag filters.'
              }
              actions={
                groups.length === 0 ? (
                  onOpenCreateGroup ? (
                    <Button
                      variant="b1"
                      emphasis="filled"
                      size="sm"
                      icon="users"
                      onClick={onOpenCreateGroup}
                    >
                      Create Group
                    </Button>
                  ) : null
                ) : onResetFilters ? (
                  <Button variant="b2" size="sm" icon="close" onClick={onResetFilters}>
                    Reset filters
                  </Button>
                ) : null
              }
            />
          )}
        </div>
      ) : entityFilter === 'tags' ? (
        <div
          className="bb-char-gallery__grid bb-char-gallery__grid--tags"
          style={virtualContainerStyle}
        >
          {slicedTags.map((tag) => {
            const isHidden = hiddenTagIds.includes(String(tag.id));
            const previewMembers = tagPreviewMap.get(String(tag.id)) || [];
            const isDraggingTag =
              dragState?.active &&
              dragState.sourceOrigin === 'all-tag' &&
              String(dragState.tagId) === String(tag.id);
            const isOpenTagFolder =
              openTagFolderId != null && String(openTagFolderId) === String(tag.id);
            const tagKebabItems = kebabItemsForTagFolder ? kebabItemsForTagFolder(tag) : [];
            const cardCount = tagCounts[String(tag.id)] || 0;
            return (
              <FolderTile
                key={tag.id}
                name={tag.name}
                icon="tags"
                items={previewMembers}
                count={cardCount}
                open={isOpenTagFolder}
                hidden={isHidden}
                isDragging={isDraggingTag}
                kebabItems={tagKebabItems}
                kebabTitle="Tag folder actions"
                triggerKey={`all:tag:${tag.id}`}
                title={`${cardCount} cards · click to open folder · drag to pin`}
                onClick={() => onOpenTag?.(String(tag.id))}
                onPointerDown={(e) => {
                  if (e.target.closest('.bb-folder-tile__actions, .bb-kebab-menu')) return;
                  onStartPointerDrag?.(e, {
                    sourceOrigin: 'all-tag',
                    sourceType: 'tag-folder',
                    tagId: String(tag.id),
                    folderEntry: {
                      type: 'tag-folder',
                      id: `tag:${tag.id}`,
                      tagId: String(tag.id),
                      name: tag.name,
                      items: previewMembers,
                    },
                    onClick: () => onOpenTag?.(String(tag.id)),
                  });
                }}
              />
            );
          })}
          {loading && visibleTags.length === 0 &&
            Array.from({ length: 6 }).map((_, idx) => (
              <Skeleton key={`sk-tag-${idx}`} variant="card" />
            ))}
          {visibleTags.length === 0 && !loading && (
            <EmptyState
              icon="tags"
              title={tags.length === 0 ? 'No tags yet' : 'No matching tags'}
              description={
                tags.length === 0
                  ? 'Organize your character library with custom tags and smart tag folders.'
                  : 'No tags match your current search.'
              }
              actions={
                tags.length === 0 ? (
                  onStartCreateTag ? (
                    <Button
                      variant="b1"
                      emphasis="filled"
                      size="sm"
                      icon="plus"
                      onClick={onStartCreateTag}
                    >
                      Create Tag
                    </Button>
                  ) : null
                ) : onResetFilters ? (
                  <Button variant="b2" size="sm" icon="close" onClick={onResetFilters}>
                    Clear search
                  </Button>
                ) : null
              }
            />
          )}
        </div>
      ) : (
        <div
          className={isListMode ? 'bb-char-gallery__list' : 'bb-char-gallery__grid'}
          style={virtualContainerStyle}
        >
          {slicedCards.map((card) => {
            const isDraggingCard =
              dragState?.active &&
              dragState.sourceOrigin === 'all' &&
              dragState.draggedCard?.id === card.id;
            return (
              <div
                key={card.id}
                className={`bb-char-gallery__item ${isDraggingCard ? 'is-dragging-source' : ''}`.trim()}
                onPointerDown={(e) => {
                  if (
                    e.target.closest(
                      '.bb-char-tile__actions, .bb-char-tile__pin--btn, .bb-char-row__actions, .bb-kebab-menu',
                    )
                  ) {
                    return;
                  }
                  if (multiSelectActive || e.ctrlKey || e.metaKey || e.shiftKey) return;
                  onStartPointerDrag?.(e, {
                    sourceOrigin: 'all',
                    sourceType: 'item',
                    fromRow: isListMode,
                    card,
                    onClick: () => onSelect?.(card.id),
                    onDoubleClick: () => {
                      onSelect?.(card.id);
                      onOpen?.(card.id);
                    },
                  });
                }}
              >
                {isListMode ? (
                  <CharacterCardRow
                    item={card}
                    userName={userName}
                    showPinBadge={true}
                    selected={card.id === selectedId}
                    multiSelectActive={multiSelectActive}
                    multiSelected={multiSelectedSet.has(card.id)}
                    onToggleMultiSelect={onToggleMultiSelect}
                    onSelect={onSelect}
                    onOpen={onOpen}
                    kebabItemsFor={kebabItemsFor}
                  />
                ) : (
                  <CharacterCardTile
                    item={card}
                    showPinBadge={true}
                    selected={card.id === selectedId}
                    multiSelectActive={multiSelectActive}
                    multiSelected={multiSelectedSet.has(card.id)}
                    onToggleMultiSelect={onToggleMultiSelect}
                    onSelect={onSelect}
                    onOpen={onOpen}
                    onTogglePin={onTogglePin}
                    kebabItemsFor={kebabItemsFor}
                  />
                )}
              </div>
            );
          })}
          {loading && visibleCards.length === 0 && (
            <>
              {isListMode
                ? Array.from({ length: 5 }).map((_, idx) => <SkeletonListRow key={`sk-row-${idx}`} />)
                : Array.from({ length: 8 }).map((_, idx) => (
                    <Skeleton key={`sk-card-${idx}`} variant="card" />
                  ))}
            </>
          )}
          {visibleCards.length === 0 && !loading && (
            <EmptyState
              icon={cards.length === 0 ? 'cardPortraitPlus' : 'search'}
              title={cards.length === 0 ? 'Your library is empty' : 'No matching characters'}
              description={
                cards.length === 0
                  ? 'Create a new character or drop .png / .json cards anywhere in this panel.'
                  : 'No cards match your current search and tag filters.'
              }
              actions={
                cards.length === 0 ? (
                  <>
                    {onOpenCreateModal && (
                      <Button
                        variant="b1"
                        emphasis="filled"
                        size="sm"
                        icon="plus"
                        onClick={() => onOpenCreateModal('create')}
                      >
                        Create Character
                      </Button>
                    )}
                    {onTriggerImportFiles && (
                      <Button
                        variant="b1"
                        emphasis="tonal"
                        size="sm"
                        icon="fileImport"
                        onClick={onTriggerImportFiles}
                      >
                        Import Cards
                      </Button>
                    )}
                  </>
                ) : onResetFilters ? (
                  <Button variant="b2" size="sm" icon="close" onClick={onResetFilters}>
                    Reset filters
                  </Button>
                ) : null
              }
            />
          )}
        </div>
      )}
            </div>
            <ScrollIndicator scrollRef={resolvedScrollRef} variant="panel" />
          </>
        )}
      </ViewTransitionStage>
    </div>
  );
}
