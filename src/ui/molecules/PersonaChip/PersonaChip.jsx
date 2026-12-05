import React, { useState, useEffect } from 'react';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import './PersonaChip.css';

/**
 * M3 Inline Persona Selector Trigger — clean label + circular 1:1 avatar.
 * When `switchTransition` is active, smoothly expands inline inside the composer
 * chips row into an M3 tonal capsule (`Switched to <Name> [Old -> New Avatar]`)
 * and collapses back into the calm resting chip without shifting composer height.
 */
export function PersonaChip({
  name = 'User',
  avatarUrl = null,
  initials = '',
  title = 'Persona Management',
  disabled = false,
  switchTransition = null,
  className = '',
  onClick,
  ...rest
}) {
  const [imgError, setImgError] = useState(false);
  const [fromImgError, setFromImgError] = useState(false);

  useEffect(() => {
    setImgError(false);
  }, [avatarUrl]);

  const fromAvatarUrl = switchTransition?.fromAvatarUrl || null;
  useEffect(() => {
    setFromImgError(false);
  }, [fromAvatarUrl, switchTransition?.key]);

  const resolvedInitials =
    initials || String(name || 'ME').trim().slice(0, 2).toUpperCase() || 'ME';
  const showImage = Boolean(avatarUrl) && !imgError;

  const isSwitching = Boolean(switchTransition?.active);
  const isCollapsing = Boolean(switchTransition?.collapsing);
  const animKey = switchTransition?.key || 0;
  const fromName = switchTransition?.fromName || '';
  const hasFrom = Boolean(fromName || fromAvatarUrl);
  const resolvedFromInitials =
    switchTransition?.fromInitials ||
    String(fromName || 'PR').trim().slice(0, 2).toUpperCase() ||
    'PR';
  const showFromImage = Boolean(fromAvatarUrl) && !fromImgError;
  const prefixLabel = switchTransition?.prefixLabel || 'Switched to';

  const resolvedTooltip =
    isSwitching && fromName
      ? `Persona switched from ${fromName} to ${name} — click to manage`
      : title;

  const btnNode = (
    <button
      type="button"
      disabled={disabled}
      aria-label={
        isSwitching && fromName
          ? `Persona switched from ${fromName} to ${name}`
          : title
            ? `${title}: ${name}`
            : name
      }
      onClick={onClick}
      className={[
        'bb-persona-chip',
        isSwitching ? 'is-persona-switching' : '',
        isSwitching && isCollapsing ? 'is-persona-collapsing' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      {...rest}
    >
      {isSwitching && (
        <span className="bb-persona-chip__switch-prefix-drawer" aria-hidden="true">
          <span className="bb-persona-chip__switch-prefix-inner">
            <span className="bb-persona-chip__switch-prefix">{prefixLabel}</span>
          </span>
        </span>
      )}

      <span className="bb-persona-chip__label-stage">
        {isSwitching && fromName && (
          <span
            key={`from-lbl-${animKey}`}
            className="bb-persona-chip__label bb-persona-chip__label--outgoing"
            aria-hidden="true"
          >
            {fromName}
          </span>
        )}
        <span
          key={isSwitching ? `to-lbl-${animKey}` : 'steady-lbl'}
          className={[
            'bb-persona-chip__label',
            isSwitching ? 'bb-persona-chip__label--incoming' : '',
          ]
            .filter(Boolean)
            .join(' ')}
        >
          {name}
        </span>
      </span>

      {isSwitching && hasFrom && (
        <span className="bb-persona-chip__trail-drawer" aria-hidden="true">
          <span className="bb-persona-chip__trail-inner">
            <span className="bb-persona-chip__from-avatar">
              {showFromImage ? (
                <img data-portrait="true"
                  src={fromAvatarUrl}
                  alt=""
                  draggable={false}
                  className="bb-persona-chip__img"
                  onError={() => setFromImgError(true)}
                />
              ) : (
                <span className="bb-persona-chip__from-initials">{resolvedFromInitials}</span>
              )}
            </span>
            <span className="bb-persona-chip__trail-arrow">
              <Icon name="arrowRight" size={11} />
            </span>
          </span>
        </span>
      )}

      <span className="bb-persona-chip__avatar-wrap" aria-hidden="true">
        {isSwitching && !isCollapsing && (
          <span key={`ring-${animKey}`} className="bb-persona-chip__pulse-ring" />
        )}

        <span className="bb-persona-chip__avatar">
          {isSwitching && hasFrom && (
            <span
              key={`from-av-${animKey}`}
              className="bb-persona-chip__avatar-layer bb-persona-chip__avatar-layer--outgoing"
            >
              {showFromImage ? (
                <img data-portrait="true"
                  src={fromAvatarUrl}
                  alt=""
                  draggable={false}
                  className="bb-persona-chip__img"
                  onError={() => setFromImgError(true)}
                />
              ) : (
                <span className="bb-persona-chip__initials">{resolvedFromInitials}</span>
              )}
            </span>
          )}

          <span
            key={isSwitching ? `to-av-${animKey}` : 'steady-av'}
            className={[
              'bb-persona-chip__avatar-layer',
              isSwitching ? 'bb-persona-chip__avatar-layer--incoming' : '',
            ]
              .filter(Boolean)
              .join(' ')}
          >
            {showImage ? (
              <img data-portrait="true"
                src={avatarUrl}
                alt=""
                draggable={false}
                className="bb-persona-chip__img"
                onError={() => setImgError(true)}
              />
            ) : (
              <span className="bb-persona-chip__initials">{resolvedInitials}</span>
            )}
          </span>
        </span>
      </span>
    </button>
  );

  return resolvedTooltip ? <Tooltip content={resolvedTooltip}>{btnNode}</Tooltip> : btnNode;
}




