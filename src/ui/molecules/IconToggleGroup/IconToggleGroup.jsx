import React, { useState } from 'react';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import './IconToggleGroup.css';

function readStoredExpanded(storageKey, defaultExpanded) {
  if (!storageKey || typeof window === 'undefined') return defaultExpanded;
  try {
    const raw = window.localStorage.getItem(storageKey);
    if (raw === '1') return true;
    if (raw === '0') return false;
  } catch {
    // ignore storage errors
  }
  return defaultExpanded;
}

/**
 * IconToggleButton — M3 Standard / Tonal / Ghost circular toggle icon button
 * with built-in portal Tooltip and `aria-pressed` semantics.
 */
export function IconToggleButton({
  icon,
  active = false,
  tone = '', // '' | 'secondary' | 'warning'
  variant = 'tonal', // 'standard' (borderless unselected -> tonal selected) | 'ghost' | 'tonal'
  size = 'sm', // 'sm' | 'md' | 'lg'
  disabled = false,
  busy = false,
  label = '',
  tooltip,
  disabledReason = '',
  onToggle,
  className = '',
  ...rest
}) {
  const iconSize =
    variant === 'ghost' ? 17 : size === 'sm' ? 15 : size === 'lg' ? 20 : 17;
  const resolvedTooltip =
    disabled && disabledReason
      ? disabledReason
      : tooltip !== undefined
        ? tooltip
        : label
          ? `${label}: ${active ? 'On' : 'Off'}`
          : '';

  const buttonNode = (
    <button
      type="button"
      disabled={disabled}
      aria-busy={busy || undefined}
      aria-pressed={Boolean(active)}
      aria-label={label || (typeof resolvedTooltip === 'string' ? resolvedTooltip : undefined)}
      className={[
        'bb-icon-toggle-btn',
        variant === 'ghost'
          ? `bb-icon-toggle-btn--ghost bb-icon-toggle-btn--${size}`
          : variant === 'standard'
            ? `bb-icon-toggle-btn--standard bb-icon-toggle-btn--${size}`
            : `bb-icon-toggle-btn--${size}`,
        active ? 'is-active' : '',
        tone ? `is-tone-${tone}` : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      onClick={() => {
        if (!disabled && !busy) onToggle?.(!active);
      }}
      {...rest}
    >
      {typeof icon === 'string' ? <Icon name={icon} size={iconSize} /> : icon}
    </button>
  );

  if (!resolvedTooltip) {
    return buttonNode;
  }

  return <Tooltip content={resolvedTooltip}>{buttonNode}</Tooltip>;
}

/**
 * IconToggleGroup — Row of independent M3 toggle icon buttons
 * (`variant="ghost"` matches `ConsoleToggleButton` in `ChatComposer`;
 * `variant="tonal"` renders M3 Filled Tonal / Outlined circular buttons).
 */
export function IconToggleGroup({
  items = [],
  variant = 'tonal',
  size = 'sm',
  collapsible = false,
  defaultExpanded = false,
  storageKey = '',
  expandTooltip = 'Show generation options',
  collapseTooltip = 'Hide generation options',
  trailingSlot = null,
  ariaLabel,
  className = '',
}) {
  const [expanded, setExpanded] = useState(() =>
    collapsible ? readStoredExpanded(storageKey, defaultExpanded) : true,
  );

  const isExpanded = collapsible ? expanded : true;

  const handleToggleExpanded = () => {
    setExpanded((prev) => {
      const next = !prev;
      if (storageKey && typeof window !== 'undefined') {
        try {
          window.localStorage.setItem(storageKey, next ? '1' : '0');
        } catch {
          // ignore
        }
      }
      return next;
    });
  };

  return (
    <div
      role="group"
      aria-label={ariaLabel}
      className={[
        'bb-icon-toggle-group',
        variant === 'ghost'
          ? 'bb-icon-toggle-group--ghost'
          : `bb-icon-toggle-group--${size}`,
        collapsible ? 'is-collapsible' : '',
        isExpanded ? 'is-expanded' : 'is-collapsed',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      {collapsible && (
        <Tooltip content={isExpanded ? collapseTooltip : expandTooltip}>
          <button
            type="button"
            aria-expanded={isExpanded}
            aria-label={isExpanded ? collapseTooltip : expandTooltip}
            className={[
              'bb-icon-toggle-btn',
              variant === 'ghost'
                ? 'bb-icon-toggle-btn--ghost'
                : `bb-icon-toggle-btn--${size}`,
              'bb-icon-toggle-group__trigger',
            ].join(' ')}
            onClick={handleToggleExpanded}
          >
            <Icon
              name="chevronRight"
              size={variant === 'ghost' ? 16 : 15}
              className={`bb-icon-toggle-group__chevron ${
                isExpanded ? 'is-expanded' : ''
              }`}
            />
          </button>
        </Tooltip>
      )}

      {isExpanded &&
        items.map((item) => (
          <IconToggleButton
            key={item.id}
            icon={item.icon}
            variant={variant}
            active={Boolean(item.active)}
            tone={item.tone || ''}
            size={size}
            disabled={Boolean(item.disabled)}
            busy={Boolean(item.busy)}
            label={item.label}
            tooltip={item.tooltip}
            disabledReason={item.disabledReason}
            onToggle={item.onToggle}
            className={item.className || ''}
          />
        ))}

      {isExpanded && trailingSlot}
    </div>
  );
}
