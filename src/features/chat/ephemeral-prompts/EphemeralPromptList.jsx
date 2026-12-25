import React from 'react';

export function EphemeralPromptList({ prompts, actions }) {
  return (
    <ul className="bb-ephemeral-prompts__list" aria-label="Active prompts">
      {prompts.map((prompt) => (
        <li key={prompt.id} className="bb-ephemeral-prompts__item">
          <div className="bb-ephemeral-prompts__meta">
            <strong>{prompt.role}</strong>
            <span>Depth {prompt.depth}</span>
            <span>TTL {prompt.ttl}</span>
          </div>
          <p className="bb-ephemeral-prompts__content">{prompt.content}</p>
          {actions?.(prompt)}
        </li>
      ))}
    </ul>
  );
}
