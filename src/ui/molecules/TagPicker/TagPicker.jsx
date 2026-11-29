import React, {
  useState,
  useRef,
  useEffect,
  useLayoutEffect,
  useMemo,
  useCallback,
} from 'react';
import { createPortal } from 'react-dom';
import { useViewport } from '@core/hooks/useViewport.js';
import { Button } from '@ui/atoms/Button/Button.jsx';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import { Input, SearchInput } from '@ui/atoms/Input/Input.jsx';
import { OverlayScrollArea } from '@ui/atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import { BottomSheet } from '../../organisms/BottomSheet/BottomSheet.jsx';
import './TagPicker.css';

/**
 * Multi-mode M3 tag filter & creator popover for the character gallery search row.
 *
 * Supports tri-state mode (`chipState` + `onSelectMode(tagId, mode)`) with
 * `[+]` (OR) / `[Tag Name]` (AND) / `[−]` (NOT) pills, as well as legacy
 * `selectedIds` + `onToggleTag`. Automatically promotes to an M3 Modal BottomSheet
 * on `compact` smartphone viewports (`mobileSheet = true`).
 */
export function TagPicker({
  tags = [],
  chipState = null,
  selectedIds = [],
  onSelectMode,
  onToggleTag,
  onClearAll,
  onCreateTag,
  externalQuery = '',
  compact = false,
  inline = false,
  hideTrigger = false,
  mobileSheet = true,
  open: controlledOpen,
  onOpenChange,
  placeholder = 'Filter by tags...',
  disabled = false,
  className = '',
}) {
  const { isMobile } = useViewport();
  const useMobileBottomSheet = Boolean(mobileSheet && isMobile);
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const [internalQuery, setInternalQuery] = useState('');
  const [newTagName, setNewTagName] = useState('');
  const [popoverCoords, setPopoverCoords] = useState({
    top: 0,
    left: 0,
    width: 320,
    ready: false,
  });
  const wrapRef = useRef(null);
  const popoverRef = useRef(null);
  const searchInputRef = useRef(null);

  const isOpen = controlledOpen !== undefined ? controlledOpen : uncontrolledOpen;
  const setIsOpen = useCallback(
    (nextVal) => {
      const resolved = typeof nextVal === 'function' ? nextVal(isOpen) : nextVal;
      if (controlledOpen === undefined) setUncontrolledOpen(resolved);
      onOpenChange?.(resolved);
    },
    [controlledOpen, isOpen, onOpenChange],
  );

  const activeMap = useMemo(() => {
    if (chipState && typeof chipState === 'object') return chipState;
    const fallback = {};
    for (const id of selectedIds || []) fallback[String(id)] = 'and';
    return fallback;
  }, [chipState, selectedIds]);

  const activeCount = useMemo(() => Object.keys(activeMap).length, [activeMap]);

  const updatePopoverPosition = useCallback(() => {
    const anchor = wrapRef.current;
    if (!anchor || typeof window === 'undefined') return;
    const vw = window.innerWidth;
    const vh = window.innerHeight;
    const wideHost = anchor.closest(
      '.bb-char-tome__top-chrome, .bb-char-tome__search-bar, .bb-m3-search',
    );
    const searchFieldHost = anchor.closest('.bb-m3-search__field');
    const hostRect = (wideHost || anchor).getBoundingClientRect();
    const triggerRect = (searchFieldHost || anchor).getBoundingClientRect();

    let width = Math.max(Math.round(hostRect.width), compact ? 304 : Math.round(triggerRect.width));
    width = Math.min(width, vw - 16);
    let left = Math.round(hostRect.left);
    if (left + width > vw - 8) left = Math.max(8, vw - width - 8);
    if (left < 8) left = 8;

    let top = Math.round(triggerRect.bottom + 6);
    const popEl = popoverRef.current;
    if (popEl && top + popEl.offsetHeight > vh - 8) {
      top = Math.max(8, Math.round(triggerRect.top - popEl.offsetHeight - 6));
    }

    setPopoverCoords({ top, left, width, ready: true });
  }, [compact]);

  useLayoutEffect(() => {
    if (!isOpen || useMobileBottomSheet) {
      setPopoverCoords((prev) => (prev.ready ? { ...prev, ready: false } : prev));
      return undefined;
    }
    updatePopoverPosition();
    window.addEventListener('resize', updatePopoverPosition);
    return () => window.removeEventListener('resize', updatePopoverPosition);
  }, [isOpen, useMobileBottomSheet, updatePopoverPosition]);

  useEffect(() => {
    if (!isOpen || useMobileBottomSheet) return undefined;
    const onDocPointerDown = (e) => {
      if (
        wrapRef.current &&
        !wrapRef.current.contains(e.target) &&
        (!popoverRef.current || !popoverRef.current.contains(e.target))
      ) {
        if (hideTrigger) {
          const searchBar = wrapRef.current.closest('.bb-char-tome__search-field');
          if (searchBar && searchBar.contains(e.target)) return;
        }
        setIsOpen(false);
      }
    };
    const onDocKeyDown = (e) => {
      if (e.key === 'Escape') setIsOpen(false);
    };
    document.addEventListener('pointerdown', onDocPointerDown, true);
    document.addEventListener('keydown', onDocKeyDown);
    if (!hideTrigger) requestAnimationFrame(() => searchInputRef.current?.focus());
    return () => {
      document.removeEventListener('pointerdown', onDocPointerDown, true);
      document.removeEventListener('keydown', onDocKeyDown);
    };
  }, [isOpen, useMobileBottomSheet, hideTrigger, setIsOpen]);

  const effectiveFilter = (internalQuery.trim() || externalQuery.trim()).toLowerCase();

  const filtered = useMemo(() => {
    if (!effectiveFilter) return tags;
    return tags.filter((tag) =>
      String(tag.name || '')
        .toLowerCase()
        .includes(effectiveFilter),
    );
  }, [tags, effectiveFilter]);

  const candidateNewName = (newTagName.trim() || internalQuery.trim()).trim();
  const canCreate =
    Boolean(onCreateTag) &&
    candidateNewName.length > 0 &&
    !tags.some((tag) => String(tag.name || '').toLowerCase() === candidateNewName.toLowerCase());

  const handleCreate = () => {
    if (!canCreate) return;
    onCreateTag(candidateNewName);
    setNewTagName('');
    setInternalQuery('');
  };

  const handleModeClick = (tagId, mode) => {
    const key = String(tagId);
    const current = activeMap[key];
    const nextMode = current === mode ? null : mode;
    if (onSelectMode) onSelectMode(tagId, nextMode);
    else if (onToggleTag) onToggleTag(tagId, nextMode);
  };


  if (hideTrigger && !isOpen) return null;

  const legendNode = (
    <span className="bb-tag-picker__legend">
      <span className="bb-tag-picker__legend-item is-or">
        <b>+</b> OR
      </span>
      <span className="bb-tag-picker__legend-sep">·</span>
      <span className="bb-tag-picker__legend-item is-and">
        <b>Tag</b> AND
      </span>
      <span className="bb-tag-picker__legend-sep">·</span>
      <span className="bb-tag-picker__legend-item is-not">
        <b>−</b> NOT
      </span>
    </span>
  );

  const renderCloudItems = () =>
    filtered.length === 0 ? (
      <div className="bb-tag-picker__empty">
        {effectiveFilter ? `No tags matching "${effectiveFilter}"` : 'No tags created yet'}
      </div>
    ) : (
      filtered.map((tag) => {
        const tid = String(tag.id);
        const activeMode = activeMap[tid] || '';
        return (
          <div
            key={tid}
            className={`bb-tag-pick-pill ${activeMode ? `is-active-${activeMode}` : ''}`.trim()}
          >
            <Tooltip content="OR: include cards with at least one OR tag (+)">
              <button
                type="button"
                className={`bb-tag-pick-seg bb-tag-pick-seg--or ${
                  activeMode === 'or' ? 'is-active' : ''
                }`.trim()}
                onClick={() => handleModeClick(tag.id, 'or')}
              >
                +
              </button>
            </Tooltip>
            <Tooltip content="AND: require cards to carry this tag">
              <button
                type="button"
                className={`bb-tag-pick-seg bb-tag-pick-seg--and ${
                  activeMode === 'and' ? 'is-active' : ''
                }`.trim()}
                onClick={() => handleModeClick(tag.id, 'and')}
              >
                <span className="bb-tag-pick-seg__name">{tag.name}</span>
                {tag.count !== undefined && (
                  <span className="bb-tag-pick-seg__count">{tag.count}</span>
                )}
              </button>
            </Tooltip>
            <Tooltip content="NOT: exclude cards carrying this tag (−)">
              <button
                type="button"
                className={`bb-tag-pick-seg bb-tag-pick-seg--not ${
                  activeMode === 'not' ? 'is-active' : ''
                }`.trim()}
                onClick={() => handleModeClick(tag.id, 'not')}
              >
                −
              </button>
            </Tooltip>
          </div>
        );
      })
    );

  const createRowNode = onCreateTag ? (
    <div className="bb-tag-picker__create">
      <Input
        size="sm"
        value={newTagName}
        onChange={(e) => setNewTagName(e.target.value)}
        onKeyDown={(e) => {
          if (e.key === 'Enter') {
            e.preventDefault();
            handleCreate();
          }
        }}
        placeholder="New tag name..."
      />
      <Button
        variant="b1"
        emphasis={canCreate ? 'filled' : 'tonal'}
        size="sm"
        icon="plus"
        disabled={!canCreate}
        title="Create new tag"
        onClick={handleCreate}
      >
        Create
      </Button>
    </div>
  ) : null;

  return (
    <div
      ref={wrapRef}
      className={`bb-tag-picker ${compact ? 'bb-tag-picker--compact' : ''} ${
        hideTrigger ? 'bb-tag-picker--headless' : ''
      } ${className}`.trim()}
    >
      {!hideTrigger &&
        (compact ? (
          <Tooltip content="Filter by tags (+ OR / AND / − NOT)">
            <button
              type="button"
              disabled={disabled}
              aria-haspopup="dialog"
              aria-expanded={isOpen}
              aria-label="Filter by tags"
              className={[
                'bb-tag-picker__icon-trigger',
                inline ? 'bb-tag-picker__icon-trigger--inline' : '',
                isOpen ? 'is-open' : '',
                activeCount > 0 ? 'has-active' : '',
              ]
                .filter(Boolean)
                .join(' ')}
              onClick={() => setIsOpen((v) => !v)}
            >
              <Icon name="tags" size={inline ? 13 : 14} />
              {activeCount > 0 && <span className="bb-tag-picker__badge">{activeCount}</span>}
            </button>
          </Tooltip>
        ) : (
          <button
            type="button"
            disabled={disabled}
            aria-haspopup="dialog"
            aria-expanded={isOpen}
            className={`bb-custom-select-trigger ${isOpen ? 'is-open' : ''}`}
            onClick={() => setIsOpen((v) => !v)}
          >
            <span className="bb-custom-select-trigger-text">
              <Icon name="tags" size={14} className="bb-custom-select-trigger-star" />
              <span>{activeCount > 0 ? `${activeCount} tag(s) active` : placeholder}</span>
            </span>
            <Icon name="chevronDown" size={15} className="bb-custom-select-trigger-caret" />
          </button>
        ))}

      {isOpen &&
        (useMobileBottomSheet ? (
          <BottomSheet
            open={isOpen}
            onClose={() => setIsOpen(false)}
            title="Filter by Tags"
            icon="tags"
            zIndex={9988}
            bodyClassName="bb-tag-picker__mobile-body"
            headerActions={
              activeCount > 0 && onClearAll ? (
                <Button
                  variant="b2"
                  size="sm"
                  icon="close"
                  title="Clear all active tag filters"
                  onClick={() => onClearAll()}
                >
                  Clear ({activeCount})
                </Button>
              ) : null
            }
            footer={createRowNode}
          >
            <div className="bb-tag-picker__mobile-subhead">
              {legendNode}
              <SearchInput
                size="sm"
                value={internalQuery}
                onChange={(next) => setInternalQuery(next)}
                placeholder="Search tags..."
                className="bb-tag-picker__mobile-search"
              />
            </div>
            <div className="bb-tag-picker__cloud bb-tag-picker__cloud--sheet">
              {renderCloudItems()}
            </div>
          </BottomSheet>
        ) : (
          typeof document !== 'undefined' &&
          createPortal(
            <div
              ref={popoverRef}
              role="dialog"
              aria-label="Tag filter picker"
              className="bb-tag-picker__popover"
              style={{
                position: 'fixed',
                top: `${popoverCoords.top}px`,
                left: `${popoverCoords.left}px`,
                width: `${popoverCoords.width}px`,
                visibility: popoverCoords.ready ? 'visible' : 'hidden',
              }}
              onPointerDown={(e) => e.stopPropagation()}
            >
              <div className="bb-tag-picker__header">
                {legendNode}

                <div className="bb-tag-picker__header-actions">
                  {activeCount > 0 && onClearAll && (
                    <Button
                      variant="b2"
                      size="sm"
                      title="Clear all active tag filters"
                      onClick={() => onClearAll()}
                    >
                      Clear ({activeCount})
                    </Button>
                  )}
                  <Button
                    variant="b2"
                    size="sm"
                    icon="close"
                    title="Close tag list"
                    aria-label="Close tag list"
                    onClick={() => setIsOpen(false)}
                  />
                </div>
              </div>

              {!hideTrigger && (
                <div className="bb-tag-picker__search-wrap">
                  <SearchInput
                    size="sm"
                    inputRef={searchInputRef}
                    value={internalQuery}
                    onChange={(next) => setInternalQuery(next)}
                    placeholder="Search tags..."
                  />
                </div>
              )}

              <OverlayScrollArea
                viewportClassName="bb-tag-picker__cloud"
                variant="compact"
              >
                {renderCloudItems()}
              </OverlayScrollArea>

              {createRowNode}
            </div>,
            document.body,
          )
        ))}
    </div>
  );
}
