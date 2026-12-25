import React, { useLayoutEffect, useRef, useState } from 'react';
import {
  Badge, Button, Dropdown, Icon, Input, SettingsCard, SettingsGroup,
} from '@ui/index.js';
import { decisionApi } from '@core/api/decisionApi.js';
import { decisionProviders } from '@core/api/decisionContract.js';

const emptyDraft = {
  provider: 'typesafe', name: '', baseURL: '', apiKey: '', defaultModel: '',
};

export function DecisionPanel({
  connectionId, onFooter, onClose, onDecisionState,
}) {
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(emptyDraft);
  const [models, setModels] = useState(null);
  const [busy, setBusy] = useState(connectionId ? 'Loading' : '');
  const [error, setError] = useState('');
  const pending = useRef(null);
  const callbacks = useRef({ onClose, onDecisionState });

  useLayoutEffect(() => {
    callbacks.current = { onClose, onDecisionState };
  }, [onClose, onDecisionState]);

  useLayoutEffect(() => {
    if (!connectionId) return undefined;
    const controller = new AbortController();
    pending.current = controller;
    decisionApi.status(connectionId, controller.signal).then((data) => {
      if (controller.signal.aborted) return;
      if (data.id !== connectionId || !decisionProviders[data.provider]) {
        throw new Error('Invalid decision connection status.');
      }
      setSaved(data);
      setDraft({
        provider: data.provider,
        name: data.name || '',
        baseURL: data.baseURL || '',
        apiKey: '',
        defaultModel: data.defaultModel || '',
      });
    }).catch((err) => {
      if (!controller.signal.aborted) {
        setError(err.message || 'Failed to load connection.');
      }
    }).finally(() => {
      if (pending.current === controller && !controller.signal.aborted) {
        pending.current = null;
        setBusy('');
      }
    });
    return () => controller.abort();
  }, [connectionId]);

  useLayoutEffect(() => () => pending.current?.abort(), []);

  const ready = !connectionId || Boolean(saved);
  const storedKey = saved?.hasKey && saved.baseURL === draft.baseURL;
  const canList = ready && Boolean(draft.baseURL.trim()) &&
    (storedKey || Boolean(draft.apiKey.trim()));
  const unchanged = saved && !draft.apiKey &&
    draft.name === (saved.name || '') && draft.baseURL === saved.baseURL &&
    draft.defaultModel === (saved.defaultModel || '');
  const canSave = !busy && canList && Boolean(draft.defaultModel.trim()) &&
    !unchanged;

  async function request(label, action, complete) {
    if (pending.current) return;
    const controller = new AbortController();
    pending.current = controller;
    setBusy(label);
    setError('');
    try {
      const result = await action(controller.signal);
      if (!controller.signal.aborted) complete(result);
    } catch (err) {
      if (!controller.signal.aborted) {
        setError(err.message || `Failed: ${label.toLowerCase()}.`);
      }
    } finally {
      if (pending.current === controller && !controller.signal.aborted) {
        pending.current = null;
        setBusy('');
      }
    }
  }

  function finish(state) {
    callbacks.current.onDecisionState?.(state);
    callbacks.current.onClose?.();
  }

  function save(event) {
    event.preventDefault();
    if (!canSave) return;
    request('Saving', (signal) =>
      decisionApi.save(connectionId || '', draft, signal), finish);
  }

  useLayoutEffect(() => {
    onFooter(
      <div className="bb-api-modal__footer">
        {saved && (
          <Button variant="b1" emphasis="outlined" disabled={Boolean(busy)}
            onClick={() => {
              if (window.confirm('Remove this decision connection and key?')) {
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
  }, [busy, canSave, connectionId, draft, onClose, onFooter, saved, unchanged]);

  function changeTarget(next) {
    setDraft(next);
    setModels(null);
    setError('');
  }

  return (
    <form id="decision-form" className="bb-api-modal__form" onSubmit={save}>
      <SettingsGroup description="Decision settings only. Chat uses a separate provider.">
        <SettingsCard title="Provider">
          <Dropdown
            options={Object.entries(decisionProviders).map(([value, item]) => ({
              value, label: item.label,
            }))}
            value={draft.provider}
            disabled={Boolean(connectionId) || Boolean(busy)}
            onChange={(provider) => {
              if (provider !== draft.provider) {
                changeTarget({ ...emptyDraft, name: draft.name, provider });
              }
            }}
            searchable={false}
            allowStars={false}
          />
        </SettingsCard>
        <SettingsCard title="Name (Optional)">
          <Input size="sm" aria-label="Decision connection name"
            disabled={!ready || Boolean(busy)} value={draft.name}
            onChange={(e) => setDraft({ ...draft, name: e.target.value })} />
        </SettingsCard>
        <SettingsCard title="Endpoint URL">
          <Input type="url" size="sm" aria-label="Decision endpoint URL"
            disabled={!ready || Boolean(busy)} inputMode="url"
            autoCapitalize="none" autoCorrect="off" autoComplete="off"
            spellCheck={false}
            placeholder={decisionProviders[draft.provider]?.placeholder}
            value={draft.baseURL}
            onChange={(e) => changeTarget({
              ...draft, baseURL: e.target.value, apiKey: '',
            })} />
        </SettingsCard>
        <SettingsCard title="API Key">
          <Input type="password" size="sm" aria-label="Decision API key"
            disabled={!ready || Boolean(busy)} autoComplete="new-password"
            placeholder={storedKey
              ? 'Saved · paste a key to replace' : 'Paste key...'}
            value={draft.apiKey}
            onChange={(e) => changeTarget({ ...draft, apiKey: e.target.value })} />
        </SettingsCard>
        <SettingsCard title="Decision model"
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
          <Input size="sm" disabled={!ready || Boolean(busy)}
            aria-label="Decision model" placeholder="List models or enter an ID"
            value={draft.defaultModel}
            onChange={(e) => setDraft({ ...draft, defaultModel: e.target.value })} />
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
        </SettingsCard>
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
