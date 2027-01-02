import React, { memo } from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { TokenCountChip } from '../TokenCountChip/TokenCountChip.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Switch } from '../../atoms/Switch/Switch.jsx';
import { SafeImage } from '../../atoms/SafeImage/SafeImage.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { AvatarStack } from '../AvatarStack/AvatarStack.jsx';
import { KebabMenu } from '../KebabMenu/KebabMenu.jsx';
import './LorebookCard.css';

export function LorebookCoverPlaceholder({ compact = false }) {
  return (
    <span className={`bb-lorebook-cover-fallback ${compact ? 'is-compact' : ''}`.trim()}>
      <Icon name="bookAtlas" size={compact ? 16 : 20} className="bb-lorebook-cover-fallback__icon" />
    </span>
  );
}

/** Shared, non-interactive cover and metadata for library rows and selectors. */
export function LorebookCardContent({ book, activeRoles = [] }) {
  if (!book) return null;

  const entriesCount = Number(book.entriesCount ?? 0);
  const totalTokens = Number(book.totalTokens ?? 0);
  const coverSrc = book.coverImage || book.thumbnailUrl || book.avatarUrl || '';

  return (
    <span className="bb-lorebook-row__content">
      <span className="bb-lorebook-row__cover">
        <SafeImage
          src={coverSrc}
          alt={book.name}
          loading="lazy"
          draggable={false}
          className="bb-lorebook-row__img"
          fallback={<LorebookCoverPlaceholder />}
        />
      </span>
      <span className="bb-lorebook-row__copy">
        <span className="bb-lorebook-row__title-row">
          <span className="bb-lorebook-row__title" title={book.name}>{book.name}</span>
        </span>
        <span className="bb-lorebook-row__meta">
          <span className="bb-lorebook-row__count">
            {entriesCount} {entriesCount === 1 ? 'entry' : 'entries'}
            {book.isPersonaBound ? ' · Persona' : ''}
          </span>
          {totalTokens > 0 && <TokenCountChip tokens={totalTokens} prefix="~" label="Estimated lorebook tokens" />}
          {activeRoles.length > 0 && (
            <Tooltip content={`Active in current chat · ${activeRoles.join(', ')}`}>
              <Badge size="xs" variant="tonal" className="bb-lorebook-row__active-badge">
                Active
              </Badge>
            </Tooltip>
          )}
          {book.isGlobal && (
            <Badge size="xs" variant="tonal">
              Global
            </Badge>
          )}
        </span>
      </span>
    </span>
  );
}

/**
 * LorebookRow — Reusable M3 Square-Cover List Card Molecule for Lorebooks.
 * Displays 1:1 cover thumbnail, title & token count on the left, and
 * `[AvatarStack of bound characters] -> [Bind to active character button] -> [Global Switch] -> [⋮]`
 * on the right, matching the Prompts (`PresetVaultInspector` / `CharacterBindingBar`) binding pattern.
 */
function LorebookRowInner({
  book,
  selected = false,
  draggable = false,
  dragTooltip = 'Drag to reorder or move into folder',
  isGhost = false,
  activeRoles = [],
  linkedCharacters = [],
  activeCharacter = null,
  bindingBusy = false,
  kebabItems = [],
  onRowPointerDown,
  onOpen,
  onToggleBindActiveCharacter,
  onToggleGlobal,
  className = '',
}) {
  if (!book) return null;

  const activeAvatar = activeCharacter?.avatar || activeCharacter?.id || '';
  const hasRealActive = Boolean(activeAvatar);
  const isLinkedToActive = Boolean(
    hasRealActive &&
      linkedCharacters.some((ch) => (ch.avatar || ch.id) === activeAvatar),
  );
  const activeName = activeCharacter?.name || 'Current Character';
  const bindTooltip = isLinkedToActive
    ? `Bound to ${activeName} — click to unbind`
    : `Bind "${book.name}" to ${activeName}`;

  return (
    <div
      className={[
        'bb-lorebook-row',
        selected ? 'is-selected' : '',
        isGhost ? 'is-ghost' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      onPointerDown={onRowPointerDown}
    >
      {draggable && (
        <Tooltip content={dragTooltip}>
          <span
            className="bb-lorebook-row__grip"
            data-bb-drag-handle="true"
            aria-hidden="true"
          >
            <Icon name="gripVertical" size={15} />
          </span>
        </Tooltip>
      )}

      <button
        type="button"
        className="bb-lorebook-row__body"
        onClick={() => {
          if (!isGhost) onOpen?.(book.name);
        }}
      >
        <LorebookCardContent book={book} activeRoles={activeRoles} />
      </button>

      {!isGhost && (
        <div
          className="bb-lorebook-row__controls"
          data-bb-nodrag="1"
          onPointerDown={(e) => e.stopPropagation()}
          onClick={(e) => e.stopPropagation()}
        >
          {linkedCharacters.length > 0 && (
            <AvatarStack
              size={20}
              maxVisible={3}
              overlap={0.35}
              items={linkedCharacters.map((ch) => ({
                id: ch.avatar || ch.id,
                name: ch.name || ch.avatar,
                initials: ch.initials,
                avatarUrl: ch.thumbnailUrl || ch.avatarUrl || null,
                title: `Bound to ${ch.name || ch.avatar}`,
              }))}
            />
          )}

          {hasRealActive && typeof onToggleBindActiveCharacter === 'function' && (
            <Tooltip content={bindTooltip}>
              <Button
                variant="b2"
                size="sm"
                icon="link"
                active={isLinkedToActive}
                disabled={bindingBusy}
                aria-pressed={isLinkedToActive}
                aria-label={bindTooltip}
                onClick={() => onToggleBindActiveCharacter(book.name, !isLinkedToActive)}
              />
            </Tooltip>
          )}

          {Array.isArray(kebabItems) && kebabItems.length > 0 && (
            <KebabMenu size="sm" title={book.name} items={kebabItems} />
          )}

          {onToggleGlobal && (
            <Tooltip content="Toggle Global Lorebook (active in all chats)">
              <span className="bb-lorebook-row__switch-cell">
                <Switch
                  bare
                  size="sm"
                  checked={Boolean(book.isGlobal)}
                  onChange={(val) => onToggleGlobal(book.name, val)}
                />
              </span>
            </Tooltip>
          )}
        </div>
      )}
    </div>
  );
}

export const LorebookRow = memo(LorebookRowInner);

