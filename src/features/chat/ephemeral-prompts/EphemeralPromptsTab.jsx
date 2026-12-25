import React from 'react';
import { Icon } from '@ui/index.js';
import { EphemeralPromptsPanel } from './EphemeralPromptsPanel.jsx';
import {
  ephemeralPromptsKey,
  useEphemeralPrompts,
} from './ephemeralPromptsStore.js';
import './EphemeralPrompts.css';

export function EphemeralPromptsTab({ characterAvatar, chatFileName }) {
  const state = useEphemeralPrompts(characterAvatar, chatFileName);

  return (
    <details
      key={ephemeralPromptsKey(characterAvatar, chatFileName)}
      className="bb-ephemeral-prompts__tab"
    >
      <summary className="bb-ephemeral-prompts__summary">
        <Icon name="chevronRight" size={14} />
        Ephemeral prompts ({state.prompts.length})
      </summary>
      <EphemeralPromptsPanel
        characterAvatar={characterAvatar}
        chatFileName={chatFileName}
        state={state}
      />
    </details>
  );
}
