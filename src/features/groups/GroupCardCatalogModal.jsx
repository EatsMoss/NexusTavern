import React, { useEffect, useMemo, useState } from 'react';
import {
  Badge,
  Button,
  CharacterCardTile,
  EmptyState,
  Modal,
  OverlayScrollArea,
  SearchInput,
} from '@ui/index.js';
import './GroupCardCatalogModal.css';

/**
 * Reusable searchable 2:3 portrait card catalog for selecting group characters
 * (`mode="multi"`) or a single group scenario card (`mode="single"`).
 */
export function GroupCardCatalogGrid({
  cards = [],
  mode = 'multi', // 'multi' | 'single'
  selectedIds = [],
  excludeIds = [],
  query: controlledQuery,
  onQueryChange = null,
  searchPlaceholder = 'Search character cards…',
  emptyTitle = 'No characters available',
  emptyDescription = 'No character cards match your search.',
  onToggleCard = null,
  onSelectCard = null,
  className = '',
}) {
  const [internalQuery, setInternalQuery] = useState('');
  const query = controlledQuery !== undefined ? controlledQuery : internalQuery;
  const setQuery = onQueryChange || setInternalQuery;

  const selectedSet = useMemo(() => new Set(selectedIds || []), [selectedIds]);
  const excludeSet = useMemo(() => new Set(excludeIds || []), [excludeIds]);

  const filteredCards = useMemo(() => {
    const q = String(query || '').trim().toLowerCase();
    return (Array.isArray(cards) ? cards : []).filter((c) => {
      if (!c || !c.id || c.isGroup) return false;
      if (excludeSet.has(c.id)) return false;
      if (!q) return true;
      return (
        String(c.name || '').toLowerCase().includes(q) ||
        String(c.subtitle || '').toLowerCase().includes(q)
      );
    });
  }, [cards, excludeSet, query]);

  return (
    <div className={`bb-group-catalog ${className}`.trim()}>
      <SearchInput
        size="sm"
        value={query}
        onChange={setQuery}
        placeholder={searchPlaceholder}
      />

      <OverlayScrollArea
        className="bb-group-catalog__scroll"
        viewportClassName="bb-group-catalog__viewport"
        variant="compact"
      >
        {filteredCards.length === 0 ? (
          <EmptyState
            icon="addressCard"
            title={emptyTitle}
            description={emptyDescription}
          />
        ) : (
          <div className="bb-group-catalog__grid">
            {filteredCards.map((card) => {
              const isSelected = selectedSet.has(card.id);
              return (
                <CharacterCardTile
                  key={card.id}
                  item={card}
                  showPinBadge={false}
                  selected={mode === 'single' && isSelected}
                  multiSelectActive={mode === 'multi'}
                  multiSelected={mode === 'multi' && isSelected}
                  onToggleMultiSelect={() => onToggleCard?.(card)}
                  onSelect={() => {
                    if (mode === 'multi') onToggleCard?.(card);
                    else onSelectCard?.(card);
                  }}
                />
              );
            })}
          </div>
        )}
      </OverlayScrollArea>
    </div>
  );
}

/**
 * M3 Modal wrapping `GroupCardCatalogGrid` for adding characters or picking a
 * scenario card from `GroupSheet`.
 */
export function GroupCardCatalogModal({
  open = false,
  mode = 'multi', // 'multi' | 'single'
  title = '',
  subtitle = '',
  icon = 'users',
  cards = [],
  initialSelectedIds = [],
  excludeIds = [],
  onClose,
  onConfirm,
  onClear = null,
}) {
  const [query, setQuery] = useState('');
  const [draftIds, setDraftIds] = useState([]);

  useEffect(() => {
    if (!open) return;
    setQuery('');
    setDraftIds(Array.isArray(initialSelectedIds) ? [...initialSelectedIds] : []);
  }, [open, initialSelectedIds]);

  const handleToggle = (card) => {
    if (!card?.id) return;
    setDraftIds((prev) =>
      prev.includes(card.id)
        ? prev.filter((id) => id !== card.id)
        : [...prev, card.id],
    );
  };

  const handleSinglePick = (card) => {
    if (!card?.id) return;
    onConfirm?.([card.id]);
    onClose?.();
  };

  const isMulti = mode === 'multi';
  const resolvedTitle = title || (isMulti ? 'Add Characters to Group' : 'Choose Scenario Card');
  const resolvedSubtitle =
    subtitle ||
    (isMulti
      ? 'Select one or more character cards to add to the group roster'
      : 'Pick a character card to provide default portrait and scene context');

  return (
    <Modal
      open={open}
      onClose={onClose}
      title={resolvedTitle}
      subtitle={resolvedSubtitle}
      icon={icon}
      width={680}
      badge={
        isMulti && draftIds.length > 0 ? (
          <Badge counter variant="tonal" size="sm" mono>
            {draftIds.length} selected
          </Badge>
        ) : null
      }
      footer={
        isMulti ? (
          <>
            <Button variant="b1" emphasis="outlined" onClick={onClose}>
              Cancel
            </Button>
            <Button
              variant="b1"
              emphasis="filled"
              icon="check"
              disabled={draftIds.length === 0}
              onClick={() => {
                onConfirm?.(draftIds);
                onClose?.();
              }}
            >
              {draftIds.length > 0 ? `Add Selected (${draftIds.length})` : 'Add Selected'}
            </Button>
          </>
        ) : (
          <>
            {onClear && initialSelectedIds?.length > 0 && (
              <Button
                variant="b2"
                icon="close"
                onClick={() => {
                  onClear();
                  onClose?.();
                }}
              >
                Clear Scenario
              </Button>
            )}
            <Button variant="b1" emphasis="outlined" onClick={onClose}>
              Cancel
            </Button>
          </>
        )
      }
    >
      <GroupCardCatalogGrid
        cards={cards}
        mode={mode}
        selectedIds={isMulti ? draftIds : initialSelectedIds}
        excludeIds={excludeIds}
        query={query}
        onQueryChange={setQuery}
        searchPlaceholder={isMulti ? 'Search characters to add…' : 'Search scenario cards…'}
        emptyTitle={isMulti ? 'No characters available to add' : 'No scenario cards found'}
        emptyDescription={
          query.trim()
            ? 'Try a different search term.'
            : isMulti
              ? 'All available characters are already in this group.'
              : 'Import or create a character card first.'
        }
        onToggleCard={handleToggle}
        onSelectCard={handleSinglePick}
      />
    </Modal>
  );
}
