import React, { useState } from 'react';
import { Badge, Button, Icon, ProgressIndicator } from '@ui/index.js';
import {
  emptyPrompt, promptError, PromptFields,
} from '@ui/molecules/PromptFields/PromptFields.jsx';

import './EphemeralPrompts.css';

const turns = (ttl) => `${ttl} ${ttl === 1 ? 'turn' : 'turns'}`;

export function InlinePrompts({ rows }) {
  if (!rows) return null;
  return (
    <div className="bb-inline-prompts">
      {rows.map(({ id, role, content, ttl }) => (
        <details key={id}>
          <summary>
            <strong>{role}</strong>
            <span>{turns(ttl)}</span>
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
            {expired ? <strong>Expired</strong> : <span>{turns(prompt.ttl)} left</span>}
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
  const { prompts, preview, loading, saving, error } = state;
  const [draft, setDraft] = useState(null);
  const [actionError, setActionError] = useState('');
  const unavailable = loading || saving || Boolean(error);
  const empty = !prompts.length && !preview && !state.expiredPrompts.length;
  const current = draft?.id && prompts.find(({ id }) => id === draft.id);
  const expired = draft?.id != null && !current;
  // Follow the live TTL until the user explicitly changes it.
  const ttl = draft?.ttl ?? current?.ttl ?? '';

  function edit(next) {
    setActionError('');
    setDraft(next);
  }

  async function write(method, id, prompt) {
    if (unavailable) return;
    setActionError('');
    try {
      await state.write({ method, id, prompt });
      setDraft(null);
    } catch (err) {
      const verb = method === 'DELETE' ? 'remove' : 'save';
      setActionError(err?.message || `Could not ${verb} the prompt.`);
    }
  }

  function save(event) {
    event.preventDefault();
    if (unavailable || expired) return;
    const { id, role, depth, content } = draft;
    const problem = promptError({ depth, ttl });
    if (problem) return setActionError(problem);
    if (!content.trim()) return setActionError('Enter prompt content.');
    return write(id ? 'PUT' : 'POST', id, { role, depth, ttl, content });
  }

  return (
    <div className="bb-ephemeral-prompts__panel">
      {actionError && <p role="alert">{actionError}</p>}
      {error && (
        <div>
          <p role="alert">{error}</p>
          <Button size="sm" onClick={state.refresh}>Retry</Button>
        </div>
      )}
      {draft ? (
        <form className="bb-ephemeral-prompts__form" onSubmit={save}>
          <PromptFields prompt={{ ...draft, ttl }} disabled={saving || expired}
            onChange={(patch) => setDraft({ ...draft, ...patch })} />
          {expired && !loading && !error && (
            <p role="status">This prompt is no longer active.</p>
          )}
          <div className="bb-ephemeral-prompts__actions">
            <Button type="submit" size="sm" disabled={unavailable || expired}>
              Save prompt
            </Button>
            <Button type="button" size="sm" variant="b2" disabled={saving}
              onClick={() => edit(null)}>Cancel</Button>
          </div>
        </form>
      ) : (
        <>
          <div className="bb-ephemeral-prompts__add">
            <Button size="sm" variant="b2" icon="plus" aria-label="Add prompt"
              disabled={unavailable} onClick={() => edit(emptyPrompt)}>Add</Button>
          </div>
          {!loading && !error && empty && (
            <p className="bb-ephemeral-prompts__empty">No active prompts.</p>
          )}
          {loading && (
            <ProgressIndicator variant="linear" size="sm" ariaLabel="Load prompts" />
          )}
          <EphemeralPromptList prompts={prompts} actions={(prompt) => (
            <div className="bb-ephemeral-prompts__actions">
              <Button size="sm" variant="b2" icon="edit" title="Edit prompt"
                disabled={unavailable} onClick={() => edit({ ...prompt, ttl: null })} />
              <Button size="sm" variant="b2" icon="trash" title="Delete prompt"
                disabled={unavailable} onClick={() => write('DELETE', prompt.id)} />
            </div>
          )} />
        </>
      )}
      {preview && <EphemeralPromptList prompts={preview.prompts} />}
      {!draft && <EphemeralPromptList prompts={state.expiredPrompts} expired />}
    </div>
  );
}
