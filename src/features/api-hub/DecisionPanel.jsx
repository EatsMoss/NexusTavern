import React, { useCallback, useLayoutEffect, useRef, useState } from 'react';
import {
  Badge, Button, Dropdown, Icon, Input, SettingsCard, SettingsGroup,
} from '@ui/index.js';
import { decisionApi } from '@core/api/decisionApi.js';
import { decisionProviders } from '@core/api/decisionContract.js';

const emptyDraft = {
  name: '', baseURL: '', apiKey: '', defaultModel: '', chatConnectionId: '',
};

const providers = Object.entries(decisionProviders).map(([value, { label }]) => ({ value, label }));

export function DecisionPanel({
  connectionId, hubState, initialProvider, onFooter, onClose, onDecisionState,
}) {
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(() => ({
    ...emptyDraft,
    provider: Object.hasOwn(decisionProviders, initialProvider)
      ? initialProvider : hubState?.activeConnectionId ? 'chat' : 'typesafe',
  }));
  const [models, setModels] = useState(null);
  const [busy, setBusy] = useState(connectionId ? 'Loading' : '');
  const [error, setError] = useState('');
  const pending = useRef(null);
  const callbacks = useRef({ onClose, onDecisionState });

  useLayoutEffect(() => {
    callbacks.current = { onClose, onDecisionState };
  }, [onClose, onDecisionState]);

  const ready = !connectionId || Boolean(saved);
  const isChat = draft.provider === 'chat';
  const chats = hubState?.connections ?? [];
  const fixed = chats.find(({ id }) => id === draft.chatConnectionId);
  const chatModels = fixed?.models ?? [];
  const validChat = !draft.chatConnectionId ||
    chatModels.some(({ id }) => id === draft.defaultModel);
  const storedKey = saved?.hasKey && saved.baseURL === draft.baseURL;
  const canList = ready && Boolean(draft.baseURL.trim()) &&
    (storedKey || Boolean(draft.apiKey.trim()));
  const unchanged = saved && !draft.apiKey &&
    draft.name === (saved.name || '') && draft.baseURL === (saved.baseURL || '') &&
    draft.chatConnectionId === (saved.chatConnectionId || '') &&
    draft.defaultModel === (saved.defaultModel || '');
  const canSave = ready && !busy && !unchanged && (isChat
    ? validChat : canList && Boolean(draft.defaultModel.trim()));

  const request = useCallback(async (label, action, complete) => {
    if (pending.current) return;
    const controller = new AbortController();
    const { signal } = controller;
    pending.current = controller;
    setBusy(label);
    setError('');
    try {
      const result = await action(signal);
      if (!signal.aborted) complete(result);
    } catch (err) {
      if (!signal.aborted) {
        setError(err.message || (label === 'Loading' ? 'Failed to load connection.'
          : `Failed: ${label.toLowerCase()}.`));
      }
    } finally {
      if (pending.current === controller) {
        pending.current = null;
        setBusy('');
      }
    }
  }, []);

  useLayoutEffect(() => {
    if (connectionId) {
      void request('Loading', (signal) => decisionApi.status(connectionId, signal),
        (data) => {
          if (data.id !== connectionId || !decisionProviders[data.provider]) {
            throw new Error('Invalid decision connection status.');
          }
          const { provider, name, baseURL, defaultModel, chatConnectionId } = data;
          setSaved(data);
          setDraft({ provider, name: name || '', baseURL: baseURL || '',
            chatConnectionId: chatConnectionId || '',
            defaultModel: defaultModel || '', apiKey: '' });
        });
    }
    return () => {
      pending.current?.abort();
      pending.current = null;
    };
  }, [connectionId, request]);

  function finish(state) {
    callbacks.current.onDecisionState?.(state);
    callbacks.current.onClose?.();
  }

  function save(event) {
    event.preventDefault();
    if (!canSave) return;
    const { provider, name, defaultModel, chatConnectionId, baseURL, apiKey } = draft;
    const target = isChat ? { chatConnectionId } : { baseURL, apiKey };
    request('Saving', (signal) => decisionApi.save(connectionId || '',
      { provider, name, defaultModel, ...target }, signal), finish);
  }

  useLayoutEffect(() => {
    onFooter(
      <div className="bb-api-modal__footer">
        {saved && (
          <Button variant="b1" emphasis="outlined" disabled={Boolean(busy)}
            onClick={() => {
              if (window.confirm('Remove this decision connection?')) {
                request('Removing', (signal) =>
                  decisionApi.remove(connectionId, signal), finish);
              }
            }}>Remove</Button>
        )}
        <Button variant="b1" emphasis="outlined" disabled={Boolean(busy)}
          onClick={onClose}>{unchanged ? 'Done' : 'Cancel'}</Button>
        <Button variant="b1" emphasis="filled" type="submit"
          form="decision-form" icon={busy ? 'refresh' : 'check'}
          disabled={!canSave}>
          {busy === 'Saving' ? 'Saving…' : 'Save'}
        </Button>
      </div>,
    );
  }, [busy, canSave, connectionId, onClose, onFooter, request, saved, unchanged]);

  function changeTarget(next) {
    setDraft(next);
    setModels(null);
    setError('');
  }

  function field(name, label) {
    return {
      size: 'sm', 'aria-label': `Decision ${label}`, value: draft[name],
      disabled: !ready || Boolean(busy),
      onChange: ({ target }) => {
        const next = { ...draft, [name]: target.value };
        if (name === 'baseURL') changeTarget({ ...next, apiKey: '' });
        else if (name === 'apiKey') changeTarget(next);
        else setDraft(next);
      },
    };
  }

  return (
    <form id="decision-form" className="bb-api-modal__form" onSubmit={save}>
      {ready && isChat && (
        <div className="bb-api-modal__banner" role="note">
          <Icon name="info" size={15} />
          <span>
            <strong>Warning:</strong> Chat models are a workaround for decisions.
            They can return incorrect results even with a valid tool call.
          </span>
        </div>
      )}
      <SettingsGroup description={isChat
        ? 'Use a chat model that supports tool calls. Each decision can incur a charge.'
        : 'Decision settings only. Chat uses a separate provider.'}>
        <SettingsCard title="Provider">
          <Dropdown options={providers} value={draft.provider}
            disabled={Boolean(connectionId || busy)} searchable={false} allowStars={false}
            onChange={(provider) => {
              if (provider !== draft.provider) {
                changeTarget({ ...emptyDraft, name: draft.name, provider });
              }
            }} />
        </SettingsCard>
        <SettingsCard title="Name (Optional)">
          <Input {...field('name', 'connection name')} />
        </SettingsCard>
        {isChat && (
          <SettingsCard title="Chat connection">
            <Dropdown allowStars={false} disabled={!ready || Boolean(busy)}
              value={draft.chatConnectionId} options={[
                { value: '', label: 'Use selected chat model' },
                ...chats.map(({ id, name }) => ({ value: id, label: name || id })),
              ]}
              placeholder="Missing chat connection"
              hint={!draft.chatConnectionId
                ? [hubState?.activeProviderName, hubState?.activeModelName]
                  .filter(Boolean).join(' · ') || 'Select a chat model in API Hub.'
                : !fixed ? 'Select another chat connection.' : undefined}
              onChange={(id) => {
                if (id === draft.chatConnectionId) return;
                const chat = chats.find((item) => item.id === id);
                changeTarget({ ...draft, chatConnectionId: id,
                  defaultModel: chat?.fallbackModelId || '' });
              }} />
          </SettingsCard>
        )}
        {isChat && fixed && (
          <SettingsCard title="Fixed model">
            <Dropdown allowStars={false} value={draft.defaultModel}
              disabled={Boolean(busy) || !chatModels.length}
              options={chatModels.map(({ id, name }) => ({ value: id, label: name || id }))}
              placeholder={draft.defaultModel ? 'Missing model' : 'Select a model'}
              hint={!chatModels.length ? 'Add a model to this chat connection.' : undefined}
              onChange={(defaultModel) => changeTarget({ ...draft, defaultModel })} />
          </SettingsCard>
        )}
        {!isChat && <SettingsCard title="API base URL">
          <Input {...field('baseURL', 'API base URL')} type="url" inputMode="url"
            autoCapitalize="none" autoCorrect="off" spellCheck={false} autoComplete="off"
            hint={draft.provider === 'typesafe' ? 'Omit /v1/systemone.' : 'Omit the version and operation path.'} />
        </SettingsCard>}
        {!isChat && <SettingsCard title="API Key">
          <Input {...field('apiKey', 'API key')} type="password" autoComplete="new-password"
            placeholder={storedKey ? 'Saved · paste a key to replace' : 'Paste key...'} />
        </SettingsCard>}
        {!isChat && <SettingsCard title="Decision model"
          badge={unchanged && <Badge variant="tonal" size="sm">Saved</Badge>}
          control={
            <button type="button" className="bb-api-modal__preset-chip"
              disabled={!canList || Boolean(busy)} onClick={() => {
                setModels(null);
                request('Listing models', (signal) =>
                  decisionApi.models(connectionId || '', draft, signal),
                (result) => setModels(result.models));
              }}>
              {busy === 'Listing models' ? 'Listing…' : 'List models'}
            </button>
          }>
          <Input {...field('defaultModel', 'model')} placeholder="List models or enter an ID" />
          <div className="bb-api-modal__presets" aria-live="polite">
            {models?.length === 0 && <span>No models found.</span>}
            {models?.map((name) => (
              <button key={name} type="button" disabled={Boolean(busy)}
                className="bb-api-modal__preset-chip"
                aria-pressed={draft.defaultModel === name}
                onClick={() => setDraft({ ...draft, defaultModel: name })}>
                {name}
              </button>
            ))}
          </div>
        </SettingsCard>}
      </SettingsGroup>
      {error && (
        <div className="bb-api-modal__banner is-error" role="alert">
          <Icon name="errorCircle" size={15} />
          <span>{error}</span>
        </div>
      )}
    </form>
  );
}
