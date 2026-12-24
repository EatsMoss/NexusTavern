import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button, Input, SettingsCard } from '@ui/index.js';
import { typeSafeApi } from '@core/api/typeSafeApi.js';

export function TypeSafePanel() {
  const [saved, setSaved] = useState(null);
  const [draft, setDraft] = useState({
    baseURL: '', defaultModel: '', apiKey: '',
  });
  const [models, setModels] = useState([]);
  const [busy, setBusy] = useState('Loading');
  const [error, setError] = useState('');
  const pending = useRef(null);

  const loadSettings = useCallback((config) => {
    setSaved(config);
    setDraft({
      baseURL: config.baseURL, defaultModel: config.defaultModel, apiKey: '',
    });
    setModels([]);
  }, []);

  const request = useCallback((label, action, accept = loadSettings) => {
    const controller = new AbortController();
    pending.current = controller;
    setBusy(label);
    setError('');
    action(controller.signal).then((response) => {
      if (!controller.signal.aborted) accept(response);
    }).catch((err) => {
      if (!controller.signal.aborted) setError(err.message);
    }).finally(() => {
      if (pending.current === controller) setBusy('');
    });
  }, [loadSettings]);

  useEffect(() => {
    request('Loading', typeSafeApi.status);
    return () => pending.current?.abort();
  }, [request]);

  const storedKey = saved?.hasKey && saved.baseURL === draft.baseURL;
  const canList = draft.baseURL.trim() && (storedKey || draft.apiKey.trim());
  const ready = storedKey && !draft.apiKey &&
    draft.defaultModel === saved.defaultModel;

  return (
    <>
      <fieldset className="bb-typesafe" disabled={Boolean(busy)}>
        <SettingsCard title="System One connection">
          <div className="bb-api-modal__form">
            <Input id="ts-url" label="API root" type="url" size="sm"
              hint="Enter the service root. The SDK adds the version and path."
              autoComplete="off" spellCheck={false} value={draft.baseURL}
              onChange={(e) => {
                setDraft({
                  baseURL: e.target.value, apiKey: '', defaultModel: '',
                });
                setModels([]);
              }} />
            <Input id="ts-key" label="API key" type="password" size="sm"
              autoComplete="new-password" value={draft.apiKey}
              placeholder={storedKey ? 'Saved · enter a replacement' : ''}
              onChange={(e) => {
                setDraft({ ...draft, apiKey: e.target.value });
                setModels([]);
              }} />
            <Input id="ts-model" label="Model ID" size="sm"
              list="ts-models" value={draft.defaultModel}
              hint={models.length ? `${models.length} models available` : ''}
              onChange={(e) => setDraft({
                ...draft, defaultModel: e.target.value,
              })} />
            <datalist id="ts-models">
              {models.map((name) => <option key={name} value={name} />)}
            </datalist>
            <div className="bb-api-modal__presets">
              <Button size="sm" disabled={!canList} onClick={() => request(
                'Listing models', (signal) => typeSafeApi.models(draft, signal),
                (data) => setModels(data.models),
              )}>List models</Button>
              <Button size="sm" emphasis="filled"
                disabled={!canList || !draft.defaultModel.trim() || ready}
                onClick={() => request('Saving',
                  (signal) => typeSafeApi.save(draft, signal),
                )}>{ready ? 'Saved' : 'Save'}</Button>
              {saved?.baseURL && (
                <Button size="sm" emphasis="outlined" onClick={() => {
                  if (window.confirm('Remove the connection and key?')) {
                    request('Removing', typeSafeApi.remove);
                  }
                }}>Remove</Button>
              )}
            </div>
          </div>
        </SettingsCard>
      </fieldset>
      {busy && <div role="status" className="bb-api-modal__presets">
        {busy}…
        {busy === 'Listing models' && (
          <Button size="sm" onClick={() => pending.current?.abort()}>
            Cancel
          </Button>
        )}
      </div>}
      {error && <div role="alert" className="bb-api-modal__banner is-error">
        {error}
      </div>}
    </>
  );
}
