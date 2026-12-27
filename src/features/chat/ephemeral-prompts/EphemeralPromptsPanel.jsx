import React, { useState } from 'react';
import { Badge, Button, Icon } from '@ui/index.js';
import {
  emptyPrompt, promptError, PromptFields,
} from '@ui/molecules/PromptFields/PromptFields.jsx';

import './EphemeralPrompts.css';

const lifetime = (ttl) => `${ttl} ${ttl === 1 ? 'message' : 'messages'} left`;

export function InlinePrompts({ rows }) {
  if (!rows) return null;
  return (
    <div className="bb-inline-prompts">
      {rows.map(({ id, role, content, ttl }) => (
        <details key={id}>
          <summary>
            <strong>{role}</strong>
            <span>{lifetime(ttl)}</span>
            <span dir="auto">{content}</span>
          </summary>
        </details>
      ))}
    </div>
  );
}

function EphemeralPromptList({ prompts, actions, expired }) {
  if (!prompts.length) return null;
  return (
    <ul className="bb-ephemeral-prompts__list" data-expired={expired}
      aria-label={expired ? 'Expired prompts' : 'Active prompts'}>
      {prompts.map((prompt) => (
        <li key={prompt.id} className="bb-ephemeral-prompts__item">
          <div className="bb-ephemeral-prompts__meta">
            <Badge size="sm" variant="tonal">{prompt.role}</Badge>
            <span>Depth {prompt.depth}</span>
            {expired ? <strong>Expired</strong> : <span>{lifetime(prompt.ttl)}</span>}
          </div>
          <p className="bb-ephemeral-prompts__content">{prompt.content}</p>
          {actions?.(prompt)}
        </li>
      ))}
    </ul>
  );
}

export function EphemeralPromptsTab({ state }) {
  const expired = state.expiredPrompts.length;
  return (
    <details className="bb-ephemeral-prompts__tab">
      <summary className="bb-ephemeral-prompts__summary">
        <Icon name="chevronRight" size={14} />
        Ephemeral prompts
        <Badge size="sm" variant="tonal">
          {state.prompts.length + (state.preview?.prompts.length ?? 0)}
          <span className="bb-ephemeral-prompts__unit"> active</span>
        </Badge>
        {expired > 0 && <span>{expired} expired</span>}
      </summary>
      <EphemeralPromptsPanel state={state} />
    </details>
  );
}

function EphemeralPromptsPanel({ state }) {
  const { prompts, preview } = state;
  const [draft, setDraft] = useState(null);
  const [actionError, setActionError] = useState('');

  const empty = !prompts.length && !preview && !state.expiredPrompts.length;
  const current = draft?.id && prompts.find(({ id }) => id === draft.id);
  const expired = draft?.id != null && !current;
  // Follow the live TTL until the user explicitly changes it.
  const ttl = draft?.ttl ?? current?.ttl ?? '';

  function edit(next) {
    setActionError('');
    setDraft(next);
  }

  function save(event) {
    event.preventDefault();
    if (expired) return;
    const { id, role, depth, content } = draft;
    const problem = promptError({ depth, ttl });
    if (problem) return setActionError(problem);
    if (!content.trim()) return setActionError('Enter prompt content.');
    state.save({ id, role, depth, ttl, content });
    edit(null);
  }

  return (
    <div className="bb-ephemeral-prompts__panel">
      {actionError && <p role="alert">{actionError}</p>}

      {draft ? (
        <form className="bb-ephemeral-prompts__form" onSubmit={save}>
          <PromptFields prompt={{ ...draft, ttl }} disabled={expired}
            onChange={(patch) => setDraft({ ...draft, ...patch })} />
          {expired && (
            <p role="status">This prompt is no longer active.</p>
          )}
          <div className="bb-ephemeral-prompts__actions">
            <Button type="submit" size="sm" disabled={expired}>
              Save prompt
            </Button>
            <Button type="button" size="sm" variant="b2"
              onClick={() => edit(null)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <>
          <div className="bb-ephemeral-prompts__add">
            <Button size="sm" variant="b2" icon="plus" aria-label="Add prompt"
              onClick={() => edit(emptyPrompt)}>Add</Button>
          </div>
          {empty && (
            <p className="bb-ephemeral-prompts__empty">No active prompts.</p>
          )}

          <EphemeralPromptList prompts={prompts} actions={(prompt) => (
            <div className="bb-ephemeral-prompts__actions">
              <Button size="sm" variant="b2" icon="edit" title="Edit prompt"
                onClick={() => edit({ ...prompt, ttl: null })} />
              <Button size="sm" variant="b2" icon="trash" title="Delete prompt"
                onClick={() => state.remove(prompt.id)} />
            </div>
          )} />
        </>
      )}
      {preview && <EphemeralPromptList prompts={preview.prompts} />}
      {!draft && <EphemeralPromptList prompts={state.expiredPrompts} expired />}
    </div>
  );
}
