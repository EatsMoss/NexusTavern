import React from 'react';
import { Icon } from '@ui/index.js';
import { EphemeralPromptList } from './EphemeralPromptList.jsx';
import {
  ephemeralPromptsKey,
  useEphemeralPrompts,
} from './ephemeralPromptsStore.js';
import './EphemeralPrompts.css';

export function EphemeralPromptsTab({ characterAvatar, chatFileName }) {
  const { prompts } = useEphemeralPrompts(characterAvatar, chatFileName);
  if (!prompts.length) return null;

  return (
    <details
      key={ephemeralPromptsKey(characterAvatar, chatFileName)}
      className="bb-ephemeral-prompts__tab"
    >
      <summary className="bb-ephemeral-prompts__summary">
        <Icon name="chevronRight" size={14} />
        Ephemeral prompts ({prompts.length})
      </summary>
      <EphemeralPromptList prompts={prompts} />
    </details>
  );
}
