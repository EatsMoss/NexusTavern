import React from 'react';
import { Button } from '@ui/atoms/Button/Button.jsx';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import { IconToggleButton } from '@ui/molecules/IconToggleGroup/IconToggleGroup.jsx';

/**
 * Clean borderless/backgroundless M3 Console Trigger Button (delegates to IconToggleButton / Button).
 */
export function ConsoleToggleButton({
  open = false,
  onClick,
  label = '',
  title = 'Toggle SillyTavern-parity live output console',
  className = '',
}) {
  if (!label) {
    return (
      <IconToggleButton
        icon="terminal"
        variant="ghost"
        size="sm"
        active={open}
        tooltip={title}
        aria-label={title || 'Toggle output console'}
        aria-expanded={open}
        className={`bb-console-toggle-btn ${className}`.trim()}
        onToggle={() => onClick?.()}
      />
    );
  }

  const btn = (
    <Button
      variant="b2"
      size="sm"
      active={open}
      icon={<Icon name="terminal" size={16} />}
      aria-label={label || title || 'Toggle output console'}
      aria-expanded={open}
      className={`bb-console-toggle-btn ${className}`.trim()}
      onClick={onClick}
    >
      {label}
    </Button>
  );

  if (!title) return btn;
  return <Tooltip content={title}>{btn}</Tooltip>;
}
