import React, { useMemo, useRef } from 'react';
import {
  ToggleGroup,
  PopoverSheet,
  IconToggleButton,
  CharacterCardTile,
  CharacterCardRow,
  KebabMenu,
  SafeImage,
  ProgressIndicator,
  ScrollIndicator,
  Skeleton,
  SkeletonListRow,
} from '@ui/index.js';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { useVirtualWindow } from '@core/hooks/useVirtualWindow.js';
import { filterCards, sortCards, countCardsByTag } from './tagFilters.js';
import './CharacterGallery.css';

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
  gallery,
  gridStyle: externalGridStyle,
  selectedId,
  multiSelectActive = false,
  multiSelectedIds = [],
  onToggleMultiSelect,
  onToggleMultiSelectMode,
  onSelect,
  onOpen,
  onTogglePin,
  openTagFolderId = null,
  onOpenTag,
  onToggleTagHidden: _onToggleTagHidden,
  onStartPointerDrag,
  dragState = null,
  hiddenTagIds = [],
  kebabItemsFor,
  kebabItemsForTagFolder,
  userName = 'User',
  pinnedSlot = null,
  isSplitMode = false,
  canSplitView = false,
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
    cardSizePreset = 'big',
    setCardSizePreset,
    layoutMode = 'grid',
    setLayoutMode,
    sortMode,
    setSortMode,
    entityFilter,
    gridStyle: galleryGridStyle,
  } = gallery;

  const isPinnedMode = !isSplitMode && entityFilter === 'pinned';
  const supportsListMode = entityFilter === 'scenarios' || entityFilter === 'groups';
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
    if (sortMode === 'az') {
      list.sort((a, b) => String(a.name || '').localeCompare(String(b.name || '')));
    }
    return list;
  }, [tags, query, sortMode]);

  const visiblePinnedCount = useMemo(() => {
    if (!isPinnedMode) return pinnedEntries.length;
    const q = String(query || '').trim().toLowerCase();
    if (!q) return pinnedEntries.length;
    return pinnedEntries.filter((entry) => {
      if (entry.type === 'folder' || entry.type === 'tag-folder') {
        if (String(entry.name || '').toLowerCase().includes(q)) return true;
        return (entry.items || []).some((m) => String(m?.name || '').toLowerCase().includes(q));
      }
      const c = entry.card;
      if (!c) return false;
      return (
        String(c.name || '').toLowerCase().includes(q) ||
        String(c.creator || '').toLowerCase().includes(q)
      );
    }).length;
  }, [isPinnedMode, pinnedEntries, query]);

  const totalShown = isPinnedMode
    ? visiblePinnedCount
    : entityFilter === 'tags'
      ? visibleTags.length
      : entityFilter === 'groups'
        ? visibleGroups.length
        : visibleCards.length;

  const colsCount = Math.max(1, Number(gridStyle?.['--bb-char-cols']) || 5);
  const activeChipsKey = activeChipIds.map((id) => `${id}:${chipState[id]}`).join('|');
  const windowResetKey = `${entityFilter}|${sortMode}|${isListMode ? 'list' : 'grid'}|${query}|${activeChipsKey}`;

  const normalizedGroups = useMemo(
    () =>
      visibleGroups.map((group) => ({
        id: group.id,
        name: group.name,
        subtitle: group.subtitle || '',
        chatsCount: group.chatsCount ?? 0,
        latestChatPreview: group.latestChatPreview || '',
        memberCount: group.memberCount ?? group.members?.length ?? 0,
        thumbnailUrl: group.avatarUrl,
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
    rowGap: isListMode ? 2 : 8,
    colGap: 8,
    horizontalPadding: 0,
    basePaddingTop: isListMode ? 2 : 0,
    basePaddingBottom: 8,
    overscanRows: isListMode ? 5 : colsCount <= 3 ? 3 : 2,
    enabled: true,
    sampleSelector: isListMode ? '.bb-char-row' : '',
    resetKey: windowResetKey,
  });

  const slicedCards = useMemo(
    () => (entityFilter === 'scenarios' ? visibleCards.slice(windowStart, windowEnd) : []),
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
    ? 'Pinned'
    : entityFilter === 'tags'
      ? 'Tags'
      : entityFilter === 'groups'
        ? 'Groups'
        : 'All';
  const countReadout =
    totalShown !== baseCount ? `${totalShown} / ${baseCount}` : `${baseCount}`;

  return (
    <div className="bb-char-gallery">
      <div className="bb-char-gallery__chrome" ref={chromeRef}>
        <div className="bb-char-gallery__section-header">
          <span className="bb-char-gallery__section-title">
            <span>{sectionLabel}</span>
            <span className="bb-char-gallery__section-count">({countReadout})</span>
          </span>

          <div className="bb-char-gallery__header-actions">
            {entityFilter !== 'tags' && onToggleMultiSelectMode && (
              <IconToggleButton
                variant="ghost"
                size="sm"
                icon="selectAll"
                active={multiSelectActive}
                label={multiSelectActive ? 'Exit multi-select' : 'Select multiple'}
                tooltip={
                  multiSelectActive
                    ? 'Exit multi-select mode'
                    : 'Select multiple cards'
                }
                onToggle={() => onToggleMultiSelectMode(!multiSelectActive)}
              />
            )}

            <PopoverSheet
              icon="filter"
              size="sm"
              ghostTrigger
              align="right"
              title="View & Sort"
              width={212}
              popoverClassName="bb-char-gallery__view-popover"
              activeIndicator={
                (!isPinnedMode && sortMode !== 'recent') ||
                isListMode ||
                cardSizePreset !== 'big' ||
                isSplitMode
              }
            >
              {supportsListMode && (
                <div className="bb-popover-sheet__section">
                  <div className="bb-popover-sheet__label">
                    <span>Display</span>
                  </div>
                  <ToggleGroup
                    size="sm"
                    value={isListMode ? 'list' : 'grid'}
                    onChange={setLayoutMode}
                    title="Display mode"
                    className="bb-char-gallery__popover-toggle"
                    options={[
                      { value: 'grid', icon: 'gridView', label: 'Cards', title: 'Cards grid' },
                      { value: 'list', icon: 'bars', label: 'List', title: 'Compact list' },
                    ]}
                  />
                </div>
              )}

              {!isPinnedMode && (
                <div className="bb-popover-sheet__section">
                  <div className="bb-popover-sheet__label">
                    <span>Sort By</span>
                  </div>
                  <ToggleGroup
                    size="sm"
                    value={sortMode}
                    onChange={setSortMode}
                    title="Sort order"
                    className="bb-char-gallery__popover-toggle"
                    options={[
                      { value: 'recent', label: 'Recent', title: 'Sort by recent activity' },
                      { value: 'az', label: 'A–Z', title: 'Sort alphabetically (A–Z)' },
                    ]}
                  />
                </div>
              )}

              <div className="bb-popover-sheet__section">
                <div className="bb-popover-sheet__label">
                  <span>Card Size</span>
                </div>
                <ToggleGroup
                  size="sm"
                  value={cardSizePreset}
                  onChange={(nextPreset) => {
                    setCardSizePreset?.(nextPreset);
                    if (isListMode) {
                      setLayoutMode?.('grid');
                    }
                  }}
                  title="Card size"
                  className="bb-char-gallery__popover-toggle"
                  options={[
                    { value: 'small', label: 'Small', title: 'Small cards' },
                    { value: 'medium', label: 'Medium', title: 'Medium cards' },
                    { value: 'big', label: 'Big', title: 'Big cards (default)' },
                  ]}
                />
              </div>

              {canSplitView && gallery?.setSplitView && (
                <div className="bb-popover-sheet__section">
                  <div className="bb-popover-sheet__label">
                    <span>Layout</span>
                  </div>
                  <ToggleGroup
                    size="sm"
                    value={isSplitMode ? 'split' : 'unified'}
                    onChange={(nextMode) => gallery.setSplitView(nextMode === 'split')}
                    title="Pinned section layout"
                    className="bb-char-gallery__popover-toggle"
                    options={[
                      {
                        value: 'unified',
                        label: 'Unified',
                        title: 'Single scroll with Pinned tab',
                      },
                      {
                        value: 'split',
                        icon: 'splitRows',
                        label: 'Split Pinned',
                        title: 'Show Pinned above All simultaneously',
                      },
                    ]}
                  />
                </div>
              )}
            </PopoverSheet>
          </div>
        </div>
      </div>

      <div className="bb-char-gallery__stage">
        {loading && visibleCards.length > 0 && (
          <ProgressIndicator
            variant="linear"
            size="sm"
            overlay="top"
            ariaLabel="Updating scenario gallery"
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
            const CardComponent = isListMode ? CharacterCardRow : CharacterCardTile;
            return (
              <CardComponent
                key={groupItem.id}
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
            );
          })}
          {loading && visibleGroups.length === 0 && (
            <>
              {isListMode
                ? Array.from({ length: 4 }).map((_, idx) => (
                    <SkeletonListRow key={`sk-grp-row-${idx}`} avatarVariant="portrait" />
                  ))
                : Array.from({ length: 6 }).map((_, idx) => (
                    <Skeleton
                      key={`sk-grp-card-${idx}`}
                      variant="card"
                      style={{ aspectRatio: '2 / 3' }}
                    />
                  ))}
            </>
          )}
          {visibleGroups.length === 0 && !loading && (
            <div className="bb-char-gallery__empty">
              No group chats yet. Group definitions live in{' '}
              <code>data/default-user/groups</code>.
            </div>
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
            return (
              <div
                key={tag.id}
                role="button"
                tabIndex={0}
                data-bb-folder-trigger-key={`all:tag:${tag.id}`}
                className={[
                  'bb-tag-folder',
                  isHidden ? 'is-hidden' : '',
                  isOpenTagFolder ? 'is-open' : '',
                  isDraggingTag ? 'is-dragging-source' : '',
                ]
                  .filter(Boolean)
                  .join(' ')}
                title={`${tagCounts[String(tag.id)] || 0} cards · click to open folder · drag to pin`}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    onOpenTag?.(String(tag.id));
                  }
                }}
                onPointerDown={(e) => {
                  if (e.target.closest('.bb-tag-folder__actions, .bb-kebab-menu')) return;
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
              >
                {isHidden ? (
                  <span className="bb-tag-folder__hidden-overlay" title="Hidden tag">
                    <Icon name="eyeSlash" size={20} />
                  </span>
                ) : (
                  <span className="bb-tag-folder__grid">
                    {[0, 1, 2, 3].map((slot) => {
                      const member = previewMembers[slot];
                      return (
                        <span key={slot} className="bb-tag-folder__cell">
                          {member ? (
                            <SafeImage
                              src={member.thumbnailUrl || member.avatarUrl}
                              alt={member.name}
                              loading="lazy"
                              draggable={false}
                              className="bb-tag-folder__img"
                              fallback={<span>{member.initials || member.name?.[0]}</span>}
                            />
                          ) : null}
                        </span>
                      );
                    })}
                  </span>
                )}
                <span className="bb-tag-folder__name">
                  <Icon name="tags" size={11} style={{ color: 'var(--bb-ink-accent)' }} />
                  {tag.name}
                </span>
                <span className="bb-tag-folder__count">{tagCounts[String(tag.id)] || 0}</span>
                {tagKebabItems.length > 0 && (
                  <div className="bb-tag-folder__actions">
                    <KebabMenu size="sm" title="Tag folder actions" items={tagKebabItems} />
                  </div>
                )}
              </div>
            );
          })}
          {loading && visibleTags.length === 0 &&
            Array.from({ length: 6 }).map((_, idx) => (
              <Skeleton
                key={`sk-tag-${idx}`}
                variant="card"
                style={{ aspectRatio: '2 / 3' }}
              />
            ))}
          {tags.length === 0 && !loading && (
            <div className="bb-char-gallery__empty">
              No tags yet. Create one from the tag filter button in the All view.
            </div>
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
                      '.bb-char-tile__actions, .bb-char-row__actions, .bb-kebab-menu',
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
                    <Skeleton
                      key={`sk-card-${idx}`}
                      variant="card"
                      style={{ aspectRatio: '2 / 3' }}
                    />
                  ))}
            </>
          )}
          {visibleCards.length === 0 && !loading && (
            <div className="bb-char-gallery__empty">
              No cards match the current search and tag filters.
            </div>
          )}
        </div>
      )}
            </div>
            <ScrollIndicator scrollRef={resolvedScrollRef} variant="panel" />
          </>
        )}
      </div>
    </div>
  );
}
