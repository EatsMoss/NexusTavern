import React, { useId, useState } from 'react';
import {
  Button,
  Dropdown,
  Input,
  PanelScreenHeader,
  ProgressIndicator,
  SettingsGroup,
  Textarea,
} from '@ui/index.js';
import { EphemeralPromptList } from './EphemeralPromptList.jsx';
import {
  ephemeralPromptsKey,
  refreshEphemeralPrompts,
  useEphemeralPrompts,
  writeEphemeralPrompt,
} from './ephemeralPromptsStore.js';
import './EphemeralPrompts.css';

const roles = [
  { value: 'system', label: 'System' },
  { value: 'user', label: 'User' },
  { value: 'assistant', label: 'Assistant' },
];
const newDraft = { id: null, role: 'system', depth: '-1', ttl: '2', content: '' };

function EphemeralPromptsEditor({ characterAvatar, chatFileName }) {
  const { prompts, loading, saving, error } = useEphemeralPrompts(
    characterAvatar,
    chatFileName,
  );
  const [draft, setDraft] = useState(newDraft);
  const [actionError, setActionError] = useState('');
  const fieldId = useId();
  const editMode = draft.id !== null;
  const current = editMode ? prompts.find((prompt) => prompt.id === draft.id) : null;
  const ttlValue = draft.ttl ?? String(current?.ttl ?? '');
  const unavailable = loading || saving || Boolean(error);
  const expired = editMode && !current;

  function change(field, value) {
    setDraft((previous) => ({ ...previous, [field]: value }));
  }

  function reset() {
    setDraft(newDraft);
    setActionError('');
  }

  function edit(prompt) {
    setActionError('');
    setDraft({
      id: prompt.id,
      role: prompt.role,
      depth: String(prompt.depth),
      ttl: null,
      content: prompt.content,
    });
  }

  async function save(event) {
    event.preventDefault();
    if (unavailable || expired) return;

    const { content, role } = draft;
    const depth = Number(draft.depth);
    const ttl = Number(ttlValue);
    if (!Number.isSafeInteger(depth) || depth >= 0) {
      setActionError('Enter a negative whole number for depth.');
      return;
    }
    if (!Number.isSafeInteger(ttl) || ttl <= 0) {
      setActionError('Enter a positive whole number for TTL.');
      return;
    }
    if (!content.trim()) {
      setActionError('Enter prompt content.');
      return;
    }

    setActionError('');
    try {
      await writeEphemeralPrompt(characterAvatar, chatFileName, {
        method: editMode ? 'PUT' : 'POST',
        id: draft.id,
        prompt: { role, depth, ttl, content },
      });
      reset();
    } catch (err) {
      setActionError(err?.message || 'Could not save the prompt.');
    }
  }

  async function remove(id) {
    if (unavailable) return;

    setActionError('');
    try {
      await writeEphemeralPrompt(characterAvatar, chatFileName, {
        method: 'DELETE',
        id,
      });
      if (id === draft.id) reset();
    } catch (err) {
      setActionError(err?.message || 'Could not remove the prompt.');
    }
  }

  return (
    <>
      <SettingsGroup title="Active prompts" padded>
        {error ? (
          <div>
            <p role="alert">{error}</p>
            <Button
              size="sm"
              onClick={() => refreshEphemeralPrompts(characterAvatar, chatFileName)}
            >
              Retry
            </Button>
          </div>
        ) : prompts.length ? (
          <EphemeralPromptList
            prompts={prompts}
            actions={(prompt) => (
              <div className="bb-ephemeral-prompts__actions">
                <Button size="sm" icon="edit" disabled={unavailable}
                  onClick={() => edit(prompt)}>
                  Edit
                </Button>
                <Button size="sm" variant="b4" icon="trash" disabled={unavailable}
                  onClick={() => remove(prompt.id)}>
                  Remove
                </Button>
              </div>
            )}
          />
        ) : loading ? (
          <ProgressIndicator variant="linear" size="sm" ariaLabel="Load prompts" />
        ) : (
          <p>No active prompts.</p>
        )}
      </SettingsGroup>

      <SettingsGroup title={editMode ? 'Edit prompt' : 'Add a prompt'} padded>
        <form className="bb-ephemeral-prompts__form" onSubmit={save}>
          <Dropdown
            label="Role"
            options={roles}
            value={draft.role}
            onChange={(role) => change('role', role)}
            searchable={false}
            allowStars={false}
            disabled={saving}
          />
          <div className="bb-ephemeral-prompts__fields">
            <Input
              id={`${fieldId}-depth`}
              label="Depth"
              hint="-1 is the bottom."
              type="number"
              step={1}
              max={-1}
              required
              disabled={saving}
              value={draft.depth}
              onChange={(event) => change('depth', event.target.value)}
            />
            <Input
              id={`${fieldId}-ttl`}
              label="TTL (messages)"
              type="number"
              step={1}
              min={1}
              required
              disabled={saving}
              value={ttlValue}
              onChange={(event) => change('ttl', event.target.value)}
            />
          </div>
          <Textarea
            id={`${fieldId}-content`}
            label="Prompt content"
            rows={4}
            required
            disabled={saving}
            value={draft.content}
            onChange={(event) => change('content', event.target.value)}
          />
          {actionError && <p role="alert">{actionError}</p>}
          {expired && !loading && !error && (
            <p role="status">This prompt is no longer active.</p>
          )}
          <div className="bb-ephemeral-prompts__actions">
            <Button type="submit" size="sm" disabled={unavailable || expired}>
              {editMode ? 'Save prompt' : 'Add prompt'}
            </Button>
            {editMode && (
              <Button size="sm" variant="b2" disabled={saving} onClick={reset}>
                Cancel
              </Button>
            )}
          </div>
        </form>
      </SettingsGroup>
    </>
  );
}

export function EphemeralPromptsPanel({ characterAvatar, chatFileName, onBack }) {
  return (
    <div className="bb-ephemeral-prompts__panel">
      <PanelScreenHeader
        title="Ephemeral prompts"
        subtitle="Each new saved user or assistant message subtracts 1 from TTL."
        backLabel="Back to Plugins"
        onBack={onBack}
      />
      {characterAvatar && chatFileName ? (
        <EphemeralPromptsEditor
          key={ephemeralPromptsKey(characterAvatar, chatFileName)}
          characterAvatar={characterAvatar}
          chatFileName={chatFileName}
        />
      ) : (
        <SettingsGroup padded>
          <p>Open a saved chat to manage its prompts.</p>
        </SettingsGroup>
      )}
    </div>
  );
}
