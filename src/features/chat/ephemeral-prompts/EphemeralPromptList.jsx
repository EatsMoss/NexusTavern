import React from 'react';

export function InlinePrompts({ rows }) {
  if (!rows) return null;
  return (
    <div className="bb-inline-prompts">
      {rows.map(({ id, role, content, ttl }) => (
        <details key={id}>
          <summary>
            <strong>{role}</strong>
            <span>{ttl} {ttl === 1 ? 'turn' : 'turns'}</span>
            <span dir="auto">{content}</span>
          </summary>
        </details>
      ))}
    </div>
  );
}

export function EphemeralPromptList({ prompts, actions, expired = false }) {
  if (!prompts.length) return null;
  return (
    <ul className="bb-ephemeral-prompts__list" data-expired={expired || undefined}
      aria-label={expired ? 'Expired prompts' : 'Active prompts'}>
      {prompts.map((prompt) => (
        <li key={prompt.id} className="bb-ephemeral-prompts__item">
          <div className="bb-ephemeral-prompts__meta">
            <strong className="bb-ephemeral-prompts__role">{prompt.role}</strong>
            <span>Depth {prompt.depth}</span>
            {expired ? <strong>Expired</strong> : (
              <span>{prompt.ttl} {prompt.ttl === 1 ? 'turn' : 'turns'} left</span>
            )}
          </div>
          <p className="bb-ephemeral-prompts__content">{prompt.content}</p>
          {!expired && actions?.(prompt)}
        </li>
      ))}
    </ul>
  );
}
