import React, {
  useCallback, useEffect, useLayoutEffect, useRef, useState,
} from 'react';
import {
  Badge, Button, Dropdown, Icon, Input, SettingsCard, SettingsGroup,
} from '@ui/index.js';
import { decisionApi } from '@core/api/decisionApi.js';
import { decisionProviders } from '@core/api/decisionContract.js';

const emptyDraft = { baseURL: '', defaultModel: '', apiKey: '' };

export function DecisionPanel({ provider, onProvider, onFooter, onClose, onModel }) {
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState(emptyDraft);
  const [models, setModels] = useState(null);
  const [busy, setBusy] = useState('Loading');
  const [error, setError] = useState('');
  const pending = useRef(null);

  function changeTarget(next) {
    setDraft(next);
    setModels(null);
    setError('');
  }

  const request = useCallback((label, action) => {
    const controller = new AbortController();
    pending.current = controller;
    setBusy(label);
    setError('');
    action(controller.signal).then((data) => {
      if (controller.signal.aborted) return;
      if (data.models) return setModels(data.models);
      setSaved(data);
      onModel?.(provider, data.defaultModel);
      changeTarget({ baseURL: data.baseURL, defaultModel: data.defaultModel, apiKey: '' });
    }).catch((err) => {
      if (!controller.signal.aborted) setError(err.message);
    }).finally(() => {
      if (pending.current === controller) setBusy('');
    });
  }, [onModel, provider]);

  useEffect(() => {
    request('Loading', (signal) => decisionApi.status(provider, signal));
    return () => pending.current?.abort();
  }, [provider, request]);

  const storedKey = saved?.hasKey && saved.baseURL === draft.baseURL;
  const canList = Boolean(draft.baseURL.trim()) &&
    (storedKey || Boolean(draft.apiKey.trim()));
  const unchanged = storedKey && !draft.apiKey &&
    draft.defaultModel === saved.defaultModel;
  const canSave = !busy && canList && !!draft.defaultModel.trim() && !unchanged;

  function save(e) {
    e.preventDefault();
    if (canSave) {
      request('Saving', (signal) => decisionApi.save(provider, draft, signal));
    }
  }

  useLayoutEffect(() => {
    onFooter(
      <div className="bb-api-modal__footer">
        {saved?.baseURL && (
          <Button variant="b1" emphasis="outlined" disabled={Boolean(busy)}
            onClick={() => {
              if (window.confirm(`Remove ${decisionProviders[provider].label} settings and key?`)) {
                request('Removing', (signal) => decisionApi.remove(provider, signal));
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
      </div>
    );
  }, [busy, canSave, onClose, onFooter, provider, request, saved, unchanged]);

  return (
    <form id="decision-form" className="bb-api-modal__form" onSubmit={save}>
      <SettingsGroup description="Decision settings only. Chat uses a separate provider.">
        <SettingsCard title="Provider">
          <Dropdown
            options={Object.entries(decisionProviders).map(([value, item]) => ({
              value, label: item.label,
            }))}
            value={provider}
            disabled={Boolean(busy)}
            onChange={onProvider}
            searchable={false}
            allowStars={false}
          />
        </SettingsCard>
        <SettingsCard title="Endpoint URL">
          <Input type="url" size="sm" disabled={Boolean(busy)}
            inputMode="url" autoCapitalize="none"
            autoCorrect="off" autoComplete="off" spellCheck={false}
            placeholder={decisionProviders[provider].placeholder} value={draft.baseURL}
            onChange={(e) => changeTarget({ ...emptyDraft, baseURL: e.target.value })} />
        </SettingsCard>
        <SettingsCard title="API Key">
          <Input type="password" size="sm" disabled={Boolean(busy)}
            autoComplete="new-password"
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
                  decisionApi.models(provider, draft, signal));
              }}>
              {busy === 'Listing models' ? 'Listing…' : 'List models'}
            </button>
          }>
          <Input size="sm" disabled={Boolean(busy)} aria-label="Decision model"
            placeholder="List models or enter an ID" value={draft.defaultModel}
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
