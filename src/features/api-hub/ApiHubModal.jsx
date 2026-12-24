import React, { useState, useEffect, useMemo, useCallback } from 'react';
import {
  Badge,
  Button,
  Dropdown,
  Icon,
  Input,
  Textarea,
  Modal,
  UnsavedChangesModal,
  SegmentedGroup,
  SettingsGroup,
  SettingsCard,
} from '@ui/index.js';
import { DecisionPanel } from './DecisionPanel.jsx';
import { decisionProviders } from '@core/api/decisionContract.js';
import './ApiHubModal.css';

const PROVIDER_TYPE_TABS = [
  { value: 'custom_endpoint', label: 'Custom Endpoint' },
  { value: 'official_api', label: 'Official API' },
];
const CONNECTION_TYPE_TABS = [
  ...PROVIDER_TYPE_TABS,
  { value: 'decisions', label: 'Decisions' },
];

const DEFAULT_ENDPOINT_SHORTCUTS = [
  { id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1' },
  { id: 'featherless', name: 'Featherless', baseUrl: 'https://api.featherless.ai/v1' },
  { id: 'nanogpt', name: 'NanoGPT', baseUrl: 'https://nano-gpt.com/api/v1' },
  { id: 'chutes', name: 'Chutes', baseUrl: 'https://llm.chutes.ai/v1' },
  { id: 'electronhub', name: 'ElectronHub', baseUrl: 'https://api.electronhub.top/v1' },
  { id: 'local_ollama', name: 'Local :11434', baseUrl: 'http://localhost:11434/v1' },
];

const DEFAULT_OFFICIAL_OPTIONS = [
  { value: 'makersuite', label: 'Google AI Studio (Gemini)', meta: 'Gemini' },
  { value: 'claude', label: 'Anthropic Claude', meta: 'Claude' },
  { value: 'deepseek', label: 'DeepSeek Official', meta: 'R1 / V3' },
  { value: 'openai', label: 'OpenAI Official', meta: 'GPT / o3' },
  { value: 'xai', label: 'xAI (Grok)', meta: 'Grok' },
  { value: 'mistralai', label: 'Mistral AI', meta: 'Mistral' },
  { value: 'groq', label: 'Groq Cloud', meta: 'Fast LPU' },
];

function previewCleanEndpointUrl(raw = '') {
  let s = String(raw || '').trim().replace(/\/+$/, '');
  if (!s) return '';
  if (/\/proxy\/[a-z0-9_-]+/i.test(s)) {
    s = s
      .replace(/\/(?:v1|v1beta)\/(?:chat\/completions|completions|messages|models)$/i, '')
      .replace(/\/(?:chat\/completions|completions|messages|models)$/i, '')
      .replace(/\/(?:v1|v1beta)$/i, '')
      .replace(/\/proxy\/[a-z0-9_-]+(?:\/[a-z0-9_-]+)*$/i, '')
      .replace(/\/+$/, '');
    return s;
  }
  return s
    .replace(/\/chat\/completions$/i, '')
    .replace(/\/completions$/i, '')
    .replace(/\/messages$/i, '')
    .replace(/\/models$/i, '')
    .replace(/\/+$/, '');
}

function previewAutoName(type, rawUrl, officialId) {
  if (type === 'official_api') {
    const found = DEFAULT_OFFICIAL_OPTIONS.find((o) => o.value === officialId);
    return found ? found.label : 'Official API';
  }
  const clean = String(rawUrl || '').trim();
  if (!clean) return 'Custom Endpoint';
  const preset = DEFAULT_ENDPOINT_SHORTCUTS.find((p) =>
    clean.toLowerCase().startsWith(p.baseUrl.replace(/\/v1$/i, '').toLowerCase()),
  );
  if (preset) return preset.name;
  try {
    const withProto = /^https?:\/\//i.test(clean) ? clean : `https://${clean}`;
    const u = new URL(withProto);
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1') {
      return u.port ? `Local :${u.port}` : 'Local Server';
    }
    return u.hostname.replace(/^www\./i, '') || 'Custom Endpoint';
  } catch {
    return 'Custom Endpoint';
  }
}

export function ApiHubModal({
  open = false,
  hubState = null,
  onClose,
  onCreateCustomProvider,
  skipLabel = '',
  setup = false,
  initialTab = 'custom_endpoint',
  onDecisionModel,
}) {
  const startTab = setup ? 'custom_endpoint' : initialTab;
  const [connType, setConnType] = useState('custom_endpoint');
  const [decisionProvider, setDecisionProvider] = useState('typesafe');
  const [baseUrl, setBaseUrl] = useState('');
  const [officialId, setOfficialId] = useState('makersuite');
  const [keysText, setKeysText] = useState('');
  const [customName, setCustomName] = useState('');

  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState(null); // { type: 'error' | 'warn', text: string }
  const [unsavedPromptOpen, setUnsavedPromptOpen] = useState(false);
  const [decisionFooter, setDecisionFooter] = useState(null);

  useEffect(() => {
    if (!open) {
      setUnsavedPromptOpen(false);
      return;
    }
    const isDecision = Object.hasOwn(decisionProviders, startTab);
    setConnType(isDecision ? 'decisions' : startTab);
    setDecisionProvider(isDecision ? startTab : 'typesafe');
    setBaseUrl('');
    setOfficialId('makersuite');
    setKeysText('');
    setCustomName('');
    setBusy(false);
    setBanner(null);
    setUnsavedPromptOpen(false);
  }, [open, startTab]);

  const parsedKeysCount = useMemo(
    () =>
      keysText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean).length,
    [keysText],
  );

  const normalizedUrlPreview = useMemo(
    () => (connType === 'custom_endpoint' ? previewCleanEndpointUrl(baseUrl) : ''),
    [connType, baseUrl],
  );

  const autoNameHint = useMemo(
    () => previewAutoName(connType, normalizedUrlPreview || baseUrl, officialId),
    [connType, normalizedUrlPreview, baseUrl, officialId],
  );

  const isDirty = Boolean(
    !banner &&
      (baseUrl.trim() || keysText.trim() || customName.trim()),
  );

  const handleRequestClose = useCallback(() => {
    if (busy) return;
    if (isDirty) {
      setUnsavedPromptOpen(true);
      return;
    }
    onClose?.();
  }, [busy, isDirty, onClose]);

  if (!open) return null;

  const endpointShortcuts = hubState?.presetsCatalog?.oaiPresets?.length
    ? hubState.presetsCatalog.oaiPresets
    : DEFAULT_ENDPOINT_SHORTCUTS;

  const isDecision = connType === 'decisions';
  const canSubmit =
    !isDecision && !busy &&
    (connType === 'official_api' ? parsedKeysCount > 0 : Boolean(baseUrl.trim()));

  const handleConnect = async (e) => {
    e?.preventDefault?.();
    if (!canSubmit) return;
    setUnsavedPromptOpen(false);
    setBusy(true);
    setBanner(null);
    try {
      const res = await onCreateCustomProvider?.({
        type: connType,
        name: customName.trim(),
        baseUrl: baseUrl.trim(),
        officialProviderId: officialId,
        apiKeys: keysText,
        autoFetch: true,
      });

      if (res?.fetchWarning) {
        setBanner({
          type: 'error',
          text: `Saved connection, but model fetch returned: ${res.fetchWarning}. You can close and add models manually or check the key in the bar.`,
        });
        setBusy(false);
        return;
      }

      onClose?.();
    } catch (err) {
      setBanner({ type: 'error', text: err.message || 'Failed to add connection' });
      setBusy(false);
    }
  };

  return (
    <>
    <Modal
      open={open}
      onClose={handleRequestClose}
      title={isDecision ? 'Decision Settings' : 'Connect Proxy / API'}
      icon="plug"
      width={460}
      className="bb-api-modal-frame"
      footer={isDecision ? decisionFooter : (
        <div className="bb-api-modal__footer">
          <Button
            variant="b1"
            emphasis="outlined"
            disabled={busy}
            onClick={handleRequestClose}
          >
            {banner ? 'Done' : skipLabel || 'Cancel'}
          </Button>
          <Button
            variant="b1"
            emphasis="filled"
            icon={busy ? 'refresh' : 'check'}
            disabled={!canSubmit}
            onClick={handleConnect}
          >
            {busy ? 'Connecting...' : 'Connect'}
          </Button>
        </div>
      )}
    >
      <div className="bb-api-modal__form">
        <div className="bb-api-modal__tabs">
          <SegmentedGroup
            fullWidth
            options={setup ? PROVIDER_TYPE_TABS : CONNECTION_TYPE_TABS}
            value={connType}
            onChange={(val) => {
              if (!busy) {
                setConnType(val);
                setBanner(null);
              }
            }}
          />
        </div>

        {isDecision ? (
          <DecisionPanel key={decisionProvider} provider={decisionProvider}
            onProvider={setDecisionProvider} onFooter={setDecisionFooter}
            onClose={handleRequestClose} onModel={onDecisionModel} />
        ) : (
        <form className="bb-api-modal__form" onSubmit={handleConnect}>
        <SettingsGroup>
          {connType === 'official_api' ? (
            <SettingsCard title="Provider">
              <Dropdown
                options={DEFAULT_OFFICIAL_OPTIONS}
                value={officialId}
                onChange={setOfficialId}
                searchable={false}
                allowStars={false}
              />
            </SettingsCard>
          ) : (
            <SettingsCard title="Endpoint URL">
              <div className="bb-api-modal__presets">
                {endpointShortcuts.map((sc) => {
                  const active = baseUrl.trim().toLowerCase() === sc.baseUrl.toLowerCase();
                  return (
                    <button
                      key={sc.id}
                      type="button"
                      className={`bb-api-modal__preset-chip ${active ? 'is-active' : ''}`}
                      onClick={() => {
                        setBaseUrl(sc.baseUrl);
                        if (!customName.trim()) setCustomName(sc.name);
                      }}
                    >
                      {sc.name}
                    </button>
                  );
                })}
              </div>

              <Input
                type="url"
                size="sm"
                inputMode="url"
                autoCapitalize="none"
                autoCorrect="off"
                spellCheck={false}
                placeholder="https://your-endpoint.org or .../v1"
                value={baseUrl}
                onChange={(e) => setBaseUrl(e.target.value)}
              />

              {normalizedUrlPreview &&
                normalizedUrlPreview.toLowerCase() !==
                  baseUrl.trim().replace(/\/+$/, '').toLowerCase() && (
                  <div className="bb-api-modal__url-preview">
                    <Icon name="check" size={12} />
                    <span>{normalizedUrlPreview}</span>
                  </div>
                )}
            </SettingsCard>
          )}

          <SettingsCard
            title={connType === 'official_api' ? 'API Key(s)' : 'API / Proxy Key(s)'}
            badge={
              parsedKeysCount > 1 ? (
                <Badge variant="tonal" size="sm" mono>
                  {parsedKeysCount} keys
                </Badge>
              ) : null
            }
          >
            <Textarea
              id="bb-api-keys-input"
              mono
              rows={2}
              autoCapitalize="none"
              autoCorrect="off"
              spellCheck={false}
              placeholder="Paste key (one per line for backup keys)..."
              value={keysText}
              onChange={(e) => setKeysText(e.target.value)}
            />
          </SettingsCard>

          <SettingsCard title="Name (Optional)">
            <Input
              size="sm"
              placeholder={`Auto: ${autoNameHint}`}
              value={customName}
              onChange={(e) => setCustomName(e.target.value)}
            />
          </SettingsCard>
        </SettingsGroup>

        {banner && (
          <div
            className={`bb-api-modal__banner ${banner.type === 'error' ? 'is-error' : ''}`}
            role="alert"
          >
            <Icon name={banner.type === 'error' ? 'errorCircle' : 'info'} size={15} />
            <span>{banner.text}</span>
          </div>
        )}
        </form>
        )}
      </div>
    </Modal>

    <UnsavedChangesModal
      open={unsavedPromptOpen}
      subtitle="Connect Proxy / API"
      itemName={customName.trim() || autoNameHint || 'New Connection'}
      saveLabel="Connect & Save"
      canSave={canSubmit}
      cannotSaveReason={
        !canSubmit
          ? connType === 'official_api'
            ? 'Enter at least one API key before saving, or discard changes.'
            : 'Enter a valid endpoint URL before saving, or discard changes.'
          : ''
      }
      busy={busy}
      onCancel={() => setUnsavedPromptOpen(false)}
      onDiscard={() => {
        setUnsavedPromptOpen(false);
        onClose?.();
      }}
      onSave={() => handleConnect()}
    />
    </>
  );
}

