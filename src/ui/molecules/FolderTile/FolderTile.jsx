import React, { memo } from 'react';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { SafeImage } from '@ui/atoms/SafeImage/SafeImage.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import { KebabMenu } from '@ui/molecules/KebabMenu/KebabMenu.jsx';
import './FolderTile.css';

function renderPreviewCell(member, slot, isIncoming = false) {
  return (
    <span
      key={slot}
      className={`bb-folder-tile__cell ${isIncoming ? 'is-incoming' : ''}`.trim()}
    >
      {member ? (
        <SafeImage portrait
          src={member.thumbnailUrl || member.avatarUrl}
          alt={member.name}
          loading="lazy"
          draggable={false}
          className="bb-folder-tile__img"
          fallback={
            <span className="bb-folder-tile__initials">
              {member.initials || String(member.name || 'CH').slice(0, 2).toUpperCase()}
            </span>
          }
        />
      ) : null}
    </span>
  );
}

/**
 * FolderTile — Reusable M3 2×2 Portrait Folder Molecule.
 *
 * Used across Pinned user folders, Pinned tag folders, the Tags library grid,
 * live folder-merge previews, and drag ghosts. Uses concentric M3 corner radii
 * (`--bb-char-card-radius` outer / `--bb-char-folder-cell-radius` inner cells),
 * full keyboard activation (`Enter` / `Space`), and accessible touch hit targets.
 */
function FolderTileInner({
  name = 'Folder',
  icon = 'folder',
  items = [],
  count,
  open = false,
  hidden = false,
  incomingIndex = -1,
  interactive = true,
  isDragging = false,
  kebabItems = [],
  kebabTitle = 'Folder actions',
  hideKebab = false,
  triggerKey,
  title,
  onClick,
  onPointerDown,
  className = '',
  style,
}) {
  const resolvedCount = typeof count === 'number' ? count : items.length;
  const hasKebab = interactive && !hideKebab && Array.isArray(kebabItems) && kebabItems.length > 0;

  const handleKeyDown = (e) => {
    if (!interactive || e.target !== e.currentTarget) return;
    if (e.key === 'Enter' || e.key === ' ') {
      e.preventDefault();
      onClick?.(e);
    }
  };

  return (
    <Tooltip content={title || `${name} (${resolvedCount})`} disabled={open || isDragging}>
      <div
        role={interactive ? 'button' : undefined}
        tabIndex={interactive ? 0 : undefined}
        aria-expanded={interactive && open ? true : undefined}
        data-bb-folder-trigger-key={triggerKey || undefined}
        style={style}
        className={[
          'bb-folder-tile',
          interactive ? 'is-interactive' : 'is-static',
          open ? 'is-open' : '',
          hidden ? 'is-hidden' : '',
          isDragging ? 'is-dragging-source' : '',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={
          interactive && !onPointerDown
            ? (e) => {
                if (e.target.closest('.bb-folder-tile__actions, .bb-kebab-menu')) return;
                onClick?.(e);
              }
            : undefined
        }
        onPointerDown={interactive ? onPointerDown : undefined}
        onKeyDown={interactive ? handleKeyDown : undefined}
      >
        {hidden ? (
          <Tooltip content="Hidden tag">
            <span className="bb-folder-tile__hidden-overlay">
              <Icon name="eyeSlash" size={20} />
            </span>
          </Tooltip>
        ) : (
          <span className="bb-folder-tile__grid">
            {[0, 1, 2, 3].map((slot) =>
              renderPreviewCell(items[slot], slot, incomingIndex === slot),
            )}
          </span>
        )}

      {resolvedCount !== null && resolvedCount !== undefined && (
        <span className="bb-folder-tile__count">{resolvedCount}</span>
      )}

      <span className="bb-folder-tile__scrim" aria-hidden="true" />

      <span className="bb-folder-tile__name">
        <Icon name={icon} size={11} className="bb-folder-tile__icon" />
        <span className="bb-folder-tile__label">{name}</span>
      </span>

      {hasKebab && (
        <div className="bb-folder-tile__actions">
          <KebabMenu size="sm" title={kebabTitle} items={kebabItems} />
        </div>
      )}
      </div>
    </Tooltip>
  );
}

export const FolderTile = memo(FolderTileInner);
