import React, {
  useCallback, useEffect, useLayoutEffect, useRef, useState,
} from 'react';
import {
  Badge, Button, Icon, Input, SettingsCard, SettingsGroup,
} from '@ui/index.js';
import { typeSafeApi } from '@core/api/typeSafeApi.js';

export function TypeSafePanel({ onFooter, onClose, skipLabel }) {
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
  const canList = Boolean(draft.baseURL.trim()) &&
    (storedKey || Boolean(draft.apiKey.trim()));
  const unchanged = storedKey && !draft.apiKey &&
    draft.defaultModel === saved.defaultModel;
  const canConnect = canList && Boolean(draft.defaultModel.trim()) && !unchanged;

  const connect = useCallback((e) => {
    e.preventDefault();
    if (canConnect) {
      request('Connecting', (signal) => typeSafeApi.save(draft, signal));
    }
  }, [canConnect, draft, request]);

  useLayoutEffect(() => {
    onFooter(
      <div className="bb-api-modal__footer">
        {saved?.baseURL && (
          <Button variant="b1" emphasis="outlined" disabled={Boolean(busy)}
            onClick={() => {
              if (window.confirm('Remove the connection and key?')) {
                request('Removing', typeSafeApi.remove);
              }
            }}>Remove</Button>
        )}
        <Button variant="b1" emphasis="outlined" disabled={Boolean(busy)}
          onClick={onClose}>{skipLabel || 'Cancel'}</Button>
        <Button variant="b1" emphasis="filled" type="submit"
          form="typesafe-form" icon={busy ? 'refresh' : 'check'}
          disabled={!canConnect || Boolean(busy)}>
          {busy === 'Connecting' ? 'Connecting...' : 'Connect'}
        </Button>
      </div>
    );
  }, [busy, canConnect, onClose, onFooter, request, saved, skipLabel]);

  return (
    <form id="typesafe-form" className="bb-api-modal__form" onSubmit={connect}>
      <SettingsGroup>
        <SettingsCard title="Endpoint URL">
          <Input type="url" size="sm" inputMode="url" autoCapitalize="none"
            autoCorrect="off" autoComplete="off" spellCheck={false}
            placeholder="https://api.typesafe.ai" value={draft.baseURL}
            onChange={(e) => {
              setDraft({
                baseURL: e.target.value, apiKey: '', defaultModel: '',
              });
              setModels([]);
            }} />
        </SettingsCard>
        <SettingsCard title="API Key">
          <Input type="password" size="sm" autoComplete="new-password"
            placeholder={storedKey
              ? 'Saved · paste a key to replace' : 'Paste key...'}
            value={draft.apiKey} onChange={(e) => {
              setDraft({ ...draft, apiKey: e.target.value });
              setModels([]);
            }} />
        </SettingsCard>
        <SettingsCard title="Model"
          badge={models.length > 0 && (
            <Badge variant="tonal" size="sm" mono>{models.length} models</Badge>
          )}>
          <div className="bb-api-modal__presets">
            <button type="button" className="bb-api-modal__preset-chip"
              disabled={!canList || Boolean(busy)}
              onClick={() => request('Listing models',
                (signal) => typeSafeApi.models(draft, signal),
                (data) => setModels(data.models))}>
              {busy === 'Listing models' ? 'Listing…' : 'List models'}
            </button>
          </div>
          <Input size="sm" list="ts-models"
            placeholder="List models or enter an ID" value={draft.defaultModel}
            onChange={(e) => setDraft({
              ...draft, defaultModel: e.target.value,
            })} />
          <datalist id="ts-models">
            {models.map((name) => <option key={name} value={name} />)}
          </datalist>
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
