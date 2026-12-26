import React from 'react';
import { Icon } from '@ui/index.js';
import { EphemeralPromptsPanel } from './EphemeralPromptsPanel.jsx';

import './EphemeralPrompts.css';

export function EphemeralPromptsTab({ state }) {
  const expired = state.expiredPrompts.length;

  return (
    <details className="bb-ephemeral-prompts__tab">
      <summary className="bb-ephemeral-prompts__summary">
        <Icon name="chevronRight" size={14} />
        Ephemeral prompts
        <span className="bb-ephemeral-prompts__count">
          {state.prompts.length + (state.preview?.prompts.length ?? 0)}
          <span className="bb-ephemeral-prompts__unit"> active</span>
        </span>
        {expired > 0 && <span>{expired} expired</span>}
      </summary>
      <EphemeralPromptsPanel state={state} />
    </details>
  );
}
