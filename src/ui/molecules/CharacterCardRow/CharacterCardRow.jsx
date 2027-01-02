import React, { memo, useCallback } from 'react';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { Checkbox } from '@ui/atoms/Checkbox/Checkbox.jsx';
import { SafeImage } from '@ui/atoms/SafeImage/SafeImage.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import { KebabMenu } from '@ui/molecules/KebabMenu/KebabMenu.jsx';
import {
  resolveCharacterRowSnippet,
  resolveCharacterRowChatMeta,
} from './characterCardRowUtils.js';
import './CharacterCardRow.css';

export { resolveCharacterRowSnippet, resolveCharacterRowChatMeta };

function CharacterCardRowInner({
  item,
  selected = false,
  showPinBadge = true,
  multiSelectActive = false,
  multiSelected = false,
  userName = 'User',
  onSelect,
  onOpen,
  onToggleMultiSelect,
  kebabItems = [],
  kebabItemsFor = null,
  draggable = false,
  onDragStart,
  onDragEnd,
  onDragOver,
  onDrop,
  isDragging = false,
  className = '',
}) {
  const resolveLazyKebab = useCallback(
    () => (kebabItemsFor && item ? kebabItemsFor(item) : []),
    [kebabItemsFor, item],
  );

  if (!item) return null;

  const initials =
    item.initials || String(item.name || 'CH').trim().slice(0, 2).toUpperCase() || 'CH';
  const avatarSrc = item.thumbnailUrl || item.avatarUrl || null;
  const subtitle = String(item.subtitle || item.characterMeta?.subtitle || '').trim();
  const chatsCount = Math.max(0, Number(item.chatsCount ?? item.chatStats?.chatsCount ?? 0));
  const chatMeta = resolveCharacterRowChatMeta(item);
  const { text: snippetText, isIntro } = resolveCharacterRowSnippet(item, { userName });
  const hasKebab = typeof kebabItemsFor === 'function' || kebabItems.length > 0;

  const handleClick = (e) => {
    const isQuickMultiTrigger = e?.ctrlKey || e?.metaKey || e?.shiftKey;
    if (multiSelectActive || isQuickMultiTrigger) {
      e?.preventDefault?.();
      e?.stopPropagation?.();
      onToggleMultiSelect?.(item.id, e);
      return;
    }
    onSelect?.(item.id);
  };

  const handleKeyDown = (e) => {
    if (e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      handleClick(e);
    }
  };

  return (
    <div
      role="button"
      tabIndex={0}
      aria-pressed={multiSelectActive ? multiSelected : selected}
      className={[
        'bb-char-row',
        selected ? 'is-selected' : '',
        multiSelectActive ? 'is-multi-select-mode' : '',
        multiSelected ? 'is-multi-selected' : '',
        isDragging ? 'is-dragging' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      draggable={draggable}
      onDragStart={onDragStart}
      onDragEnd={onDragEnd}
      onDragOver={onDragOver}
      onDrop={onDrop}
      onClick={handleClick}
      onKeyDown={handleKeyDown}
      onDoubleClick={() => {
        if (multiSelectActive) return;
        onSelect?.(item.id);
        onOpen?.(item.id);
      }}
    >
      <div className="bb-char-row__portrait">
        <SafeImage portrait
          src={avatarSrc}
          alt={item.name}
          loading="lazy"
          draggable={false}
          className="bb-char-row__img"
          fallback={<span className="bb-char-row__initials">{initials}</span>}
        />

        {showPinBadge && item.pinned && (
          <Tooltip content="Starred">
            <span className="bb-char-row__pin">
              <Icon name="starFilled" size={10} />
            </span>
          </Tooltip>
        )}
      </div>

      <div className="bb-char-row__body">
        <div className="bb-char-row__top">
          <div className="bb-char-row__identity">
            <Tooltip content={item.name}>
              <span className="bb-char-row__name">
                {item.isGroup && (
                  <Icon name="users" size={12} className="bb-char-row__group-icon" />
                )}
                <span className="bb-char-row__name-text">{item.name}</span>
              </span>
            </Tooltip>
            {subtitle && (
              <Tooltip content={subtitle}>
                <span className="bb-char-row__subtitle">
                  {subtitle}
                </span>
              </Tooltip>
            )}
            {!subtitle && item.isGroup && (
              <span className="bb-char-row__subtitle">Group</span>
            )}
          </div>

          <div className="bb-char-row__tail">
            <Tooltip
              content={
                chatsCount === 0
                  ? 'No chats yet — showing greeting preview'
                  : `${chatsCount} ${chatsCount === 1 ? 'chat' : 'chats'}`
              }
            >
              <span
                className={`bb-char-row__chats-pill ${chatsCount === 0 ? 'is-zero' : ''}`}
              >
                <Icon name="comments" size={11} />
                <span>{chatsCount}</span>
              </span>
            </Tooltip>

            <div
              className="bb-char-row__action-slot"
              onClick={multiSelectActive ? undefined : (e) => e.stopPropagation()}
            >
              {multiSelectActive ? (
                <Checkbox
                  variant="overlay"
                  checked={multiSelected}
                  interactive={false}
                  className="bb-char-row__check"
                />
              ) : (
                hasKebab && (
                  <div className="bb-char-row__actions">
                    <KebabMenu
                      size="sm"
                      align="right"
                      items={kebabItems}
                      getItems={typeof kebabItemsFor === 'function' ? resolveLazyKebab : null}
                    />
                  </div>
                )
              )}
            </div>
          </div>
        </div>

        {chatMeta && (
          <Tooltip content={chatMeta.title}>
            <div className="bb-char-row__meta">
              {chatMeta.countLabel && (
                <span className="bb-char-row__meta-item">{chatMeta.countLabel}</span>
              )}
              {chatMeta.countLabel && chatMeta.dateLabel && (
                <span className="bb-char-row__meta-sep" aria-hidden="true">
                  ·
                </span>
              )}
              {chatMeta.dateLabel && (
                <span className="bb-char-row__meta-item">{chatMeta.dateLabel}</span>
              )}
            </div>
          </Tooltip>
        )}

        <div className="bb-char-row__snippet" data-snippet-kind={snippetText ? (isIntro ? 'intro' : 'message') : undefined}>
          {snippetText ? (
            <>
              {isIntro && <span className="bb-char-row__intro-tag">Intro:</span>}
              <span>{snippetText}</span>
            </>
          ) : (
            <span className="bb-char-row__snippet-empty">No greeting or chat history yet.</span>
          )}
        </div>
      </div>
    </div>
  );
}

function areRowItemsEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.id === b.id &&
    a.name === b.name &&
    a.initials === b.initials &&
    a.thumbnailUrl === b.thumbnailUrl &&
    a.avatarUrl === b.avatarUrl &&
    Boolean(a.pinned) === Boolean(b.pinned) &&
    Boolean(a.isGroup) === Boolean(b.isGroup) &&
    (a.subtitle || a.characterMeta?.subtitle || '') ===
      (b.subtitle || b.characterMeta?.subtitle || '') &&
    (a.chatsCount ?? a.chatStats?.chatsCount ?? 0) ===
      (b.chatsCount ?? b.chatStats?.chatsCount ?? 0) &&
    (a.latestChatMessageCount ?? a.chatStats?.latestChatMessageCount ?? null) ===
      (b.latestChatMessageCount ?? b.chatStats?.latestChatMessageCount ?? null) &&
    (a.latestChatLastMessageAt ??
      a.chatStats?.latestChatLastMessageAt ??
      a.latestChatMtime ??
      a.chatStats?.latestChatMtime ??
      null) ===
      (b.latestChatLastMessageAt ??
        b.chatStats?.latestChatLastMessageAt ??
        b.latestChatMtime ??
        b.chatStats?.latestChatMtime ??
        null) &&
    a.latestChatPreview === b.latestChatPreview &&
    a.firstMesPreview === b.firstMesPreview &&
    a.first_mes === b.first_mes &&
    a.descriptionPreview === b.descriptionPreview &&
    (a.memberCount ?? a.members?.length ?? 0) ===
      (b.memberCount ?? b.members?.length ?? 0)
  );
}

function areCardRowPropsEqual(prev, next) {
  return (
    areRowItemsEqual(prev.item, next.item) &&
    prev.selected === next.selected &&
    prev.showPinBadge === next.showPinBadge &&
    prev.multiSelectActive === next.multiSelectActive &&
    prev.multiSelected === next.multiSelected &&
    prev.userName === next.userName &&
    prev.draggable === next.draggable &&
    prev.isDragging === next.isDragging &&
    prev.className === next.className &&
    prev.onSelect === next.onSelect &&
    prev.onOpen === next.onOpen &&
    prev.onToggleMultiSelect === next.onToggleMultiSelect &&
    prev.kebabItemsFor === next.kebabItemsFor &&
    (prev.kebabItemsFor ? true : prev.kebabItems === next.kebabItems) &&
    prev.onDragStart === next.onDragStart &&
    prev.onDragEnd === next.onDragEnd &&
    prev.onDragOver === next.onDragOver &&
    prev.onDrop === next.onDrop
  );
}

export const CharacterCardRow = memo(CharacterCardRowInner, areCardRowPropsEqual);
