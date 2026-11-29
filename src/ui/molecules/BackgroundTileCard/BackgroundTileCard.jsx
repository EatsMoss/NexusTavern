import React from 'react';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import { SafeImage } from '@ui/atoms/SafeImage/SafeImage.jsx';
import { KebabMenu } from '@ui/molecules/KebabMenu/KebabMenu.jsx';
import './BackgroundTileCard.css';

/**
 * M3 Background Gallery Tile Card Molecule (`src/ui/molecules/BackgroundTileCard`).
 * Displays a 16:9 framed preview (including animated GIFs), GIF & custom-framing badges,
 * bound-characters counter/indicator, active M3 selection check, quick Frame button, and KebabMenu.
 */
export function BackgroundTileCard({
  title,
  subtitle = '',
  imageUrl = '',
  isGif = false,
  gifAnimated = true,
  framing = null,
  hasCustomFraming = false,
  linkedCount = 0,
  isBoundToActive = false,
  active = false,
  disabled = false,
  menuItems = [],
  onSelect,
  onOpenFraming,
  className = '',
}) {
  const posX = framing?.posX ?? 50;
  const posY = framing?.posY ?? 50;
  const zoom = framing?.zoom ?? 1;
  const hasMenu = Array.isArray(menuItems) && menuItems.length > 0;

  return (
    <div
      role="button"
      tabIndex={disabled ? -1 : 0}
      aria-pressed={active}
      aria-disabled={disabled || undefined}
      onClick={() => {
        if (!disabled) onSelect?.();
      }}
      onKeyDown={(e) => {
        if (disabled) return;
        if (e.key === 'Enter' || e.key === ' ') {
          e.preventDefault();
          onSelect?.();
        }
      }}
      className={[
        'bb-bg-tile-card',
        active ? 'is-active' : '',
        isBoundToActive ? 'is-bound-current' : '',
        disabled ? 'is-disabled' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <div className="bb-bg-tile-card__stage">
        <SafeImage
          src={imageUrl}
          alt={title || 'Background'}
          loading="lazy"
          draggable={false}
          className="bb-bg-tile-card__img"
          style={{
            objectPosition: `${posX}% ${posY}%`,
            transformOrigin: `${posX}% ${posY}%`,
            transform: zoom !== 1 ? `scale(${zoom})` : undefined,
          }}
          fallback={
            <div className="bb-bg-tile-card__fallback" aria-hidden="true">
              <Icon name="image" size={20} />
            </div>
          }
        />

        <div className="bb-bg-tile-card__scrim" aria-hidden="true" />

        <div className="bb-bg-tile-card__badges">
          {isGif && (
            <span
              className={`bb-bg-tile-card__pill ${!gifAnimated ? 'is-paused' : ''}`.trim()}
            >
              {gifAnimated ? 'GIF' : 'GIF · Still'}
            </span>
          )}
          {hasCustomFraming && (
            <Tooltip content="Custom non-destructive framing applied">
              <span className="bb-bg-tile-card__icon-pill" aria-label="Custom framing">
                <Icon name="crop" size={11} />
              </span>
            </Tooltip>
          )}
          {linkedCount > 0 && (
            <Tooltip
              content={
                isBoundToActive
                  ? `Bound to current character${
                      linkedCount > 1 ? ` (+${linkedCount - 1} more)` : ''
                    }`
                  : `Bound to ${linkedCount} character${linkedCount === 1 ? '' : 's'}`
              }
            >
              <span
                className={`bb-bg-tile-card__pill bb-bg-tile-card__pill--link ${
                  isBoundToActive ? 'is-current' : ''
                }`.trim()}
              >
                <Icon name="link" size={11} />
                <span>{linkedCount}</span>
              </span>
            </Tooltip>
          )}
        </div>

        {(onOpenFraming || hasMenu) && (
          <div
            className="bb-bg-tile-card__actions"
            onClick={(e) => e.stopPropagation()}
            onKeyDown={(e) => e.stopPropagation()}
          >
            {onOpenFraming && (
              <Tooltip content="Adjust framing & focal point">
                <button
                  type="button"
                  disabled={disabled}
                  aria-label={`Adjust framing for ${title}`}
                  className="bb-bg-tile-card__action-btn"
                  onClick={onOpenFraming}
                >
                  <Icon name="crop" size={13} />
                </button>
              </Tooltip>
            )}
            {hasMenu && (
              <KebabMenu
                size="sm"
                title={`Actions for ${title}`}
                items={menuItems}
                disabled={disabled}
                className="bb-bg-tile-card__kebab"
              />
            )}
          </div>
        )}

        <div className="bb-bg-tile-card__footer">
          <div className="bb-bg-tile-card__copy">
            <span className="bb-bg-tile-card__title" title={title}>
              {title}
            </span>
            {subtitle && <span className="bb-bg-tile-card__sub">{subtitle}</span>}
          </div>

          {active && (
            <Tooltip content="Active background">
              <span className="bb-bg-tile-card__check" aria-hidden="true">
                <Icon name="check" size={12} />
              </span>
            </Tooltip>
          )}
        </div>
      </div>
    </div>
  );
}
