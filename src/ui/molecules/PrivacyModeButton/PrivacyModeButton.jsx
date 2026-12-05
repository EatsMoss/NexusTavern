import React from 'react';
import { IconToggleButton } from '../IconToggleGroup/IconToggleGroup.jsx';

export const PRIVACY_BUTTON_STATES = [
  { value: 'off', icon: 'eye', label: 'Off' },
  { value: 'messages', icon: 'eyeSlash', label: 'Blur latest messages in All' },
  { value: 'all', icon: 'eyeOff', label: 'Blur all snippets in All and all portraits' },
];

export function PrivacyModeButton({ value = 'off', onChange }) {
  const index = Math.max(0, PRIVACY_BUTTON_STATES.findIndex((state) => state.value === value));
  const state = PRIVACY_BUTTON_STATES[index];
  const next = PRIVACY_BUTTON_STATES[(index + 1) % PRIVACY_BUTTON_STATES.length];
  const label = `Privacy ${index + 1}/3: ${state.label}. Next: ${next.label}`;

  return (
    <IconToggleButton
      variant="ghost"
      size="sm"
      icon={state.icon}
      active={index > 0}
      tone={index === 2 ? 'warning' : ''}
      label={label}
      tooltip={label}
      onToggle={() => onChange?.(next.value)}
    />
  );
}