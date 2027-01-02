import React, { useState, useEffect, useMemo, useCallback, useRef } from 'react';
import {
  Badge,
  Button,
  Dropdown,
  Icon,
  Input,
  Textarea,
  Modal,
  ModelIcon,
  UnsavedChangesModal,
  SegmentedGroup,
} from '@ui/index.js';
import { scanLocalLlmServers } from '@core/api/apiHubApi.js';
import { DecisionPanel } from './DecisionPanel.jsx';
import './ApiHubModal.css';

const PROVIDER_TYPE_TABS = [
  { value: 'official_api', label: 'Official API' },
  { value: 'local_llm', label: 'Local LLM' },
  { value: 'custom_endpoint', label: 'Custom / Proxy' },
];

const CONNECTION_TYPE_TABS = [
  ...PROVIDER_TYPE_TABS,
  { value: 'decisions', label: 'Decisions' },
];

const DEFAULT_LOCAL_PRESETS = [
  { id: 'ollama', name: 'Ollama', baseUrl: 'http://localhost:11434/v1', defaultPort: 11434, iconKey: 'ollama', meta: ':11434' },
  { id: 'lmstudio', name: 'LM Studio', baseUrl: 'http://localhost:1234/v1', defaultPort: 1234, iconKey: 'llamacpp', meta: ':1234' },
  { id: 'llamacpp', name: 'llama.cpp', baseUrl: 'http://localhost:8080/v1', defaultPort: 8080, iconKey: 'llamacpp', meta: ':8080' },
  { id: 'vllm', name: 'vLLM', baseUrl: 'http://localhost:8000/v1', defaultPort: 8000, iconKey: 'vllm', meta: ':8000' },
  { id: 'koboldcpp', name: 'KoboldCpp', baseUrl: 'http://localhost:5001/v1', defaultPort: 5001, iconKey: 'koboldcpp', meta: ':5001' },
  { id: 'tabby', name: 'TabbyAPI', baseUrl: 'http://localhost:5000/v1', defaultPort: 5000, iconKey: 'tabby', meta: ':5000' },
];

const DEFAULT_ENDPOINT_SHORTCUTS = [
  { id: 'openrouter', name: 'OpenRouter', baseUrl: 'https://openrouter.ai/api/v1', keyPlaceholder: 'sk-or-v1-...' },
  { id: 'featherless', name: 'Featherless', baseUrl: 'https://api.featherless.ai/v1', keyPlaceholder: 'rc_...' },
  { id: 'nanogpt', name: 'NanoGPT', baseUrl: 'https://nano-gpt.com/api/v1', keyPlaceholder: '...' },
  { id: 'chutes', name: 'Chutes', baseUrl: 'https://llm.chutes.ai/v1', keyPlaceholder: 'cpk_...' },
  { id: 'electronhub', name: 'ElectronHub', baseUrl: 'https://api.electronhub.top/v1', keyPlaceholder: 'ek-...' },
];

const DEFAULT_OFFICIAL_PROVIDERS = [
  { id: 'openai', name: 'OpenAI', iconKey: 'openai', meta: 'GPT / o3 / o4', keyPlaceholder: 'sk-proj-...' },
  { id: 'claude', name: 'Anthropic Claude', iconKey: 'claude', meta: 'Claude', keyPlaceholder: 'sk-ant-...' },
  { id: 'makersuite', name: 'Google AI Studio', iconKey: 'makersuite', meta: 'Gemini', keyPlaceholder: 'AIzaSy...' },
  { id: 'deepseek', name: 'DeepSeek', iconKey: 'deepseek', meta: 'V3 / R1', keyPlaceholder: 'sk-...' },
  { id: 'xai', name: 'xAI (Grok)', iconKey: 'xai', meta: 'Grok', keyPlaceholder: 'xai-...' },
  { id: 'openrouter', name: 'OpenRouter', iconKey: 'openrouter', meta: 'Multi-model', keyPlaceholder: 'sk-or-v1-...' },
  { id: 'mistralai', name: 'Mistral AI', iconKey: 'mistralai', meta: 'Mistral / Magistral', keyPlaceholder: '...' },
  { id: 'groq', name: 'Groq', iconKey: 'groq', meta: 'Fast LPU', keyPlaceholder: 'gsk_...' },
  { id: 'moonshot', name: 'Moonshot AI (Kimi)', iconKey: 'moonshot', meta: 'Kimi K2', keyPlaceholder: 'sk-...' },
  { id: 'zai', name: 'Z.AI (GLM)', iconKey: 'zai', meta: 'GLM-4.5', keyPlaceholder: '...' },
  { id: 'togetherai', name: 'Together AI', iconKey: 'togetherai', meta: 'Open weights', keyPlaceholder: '...' },
  { id: 'fireworks', name: 'Fireworks AI', iconKey: 'fireworks', meta: 'Fast inference', keyPlaceholder: 'fw_...' },
  { id: 'cohere', name: 'Cohere', iconKey: 'cohere', meta: 'Command', keyPlaceholder: '...' },
  { id: 'perplexity', name: 'Perplexity', iconKey: 'perplexity', meta: 'Sonar Search', keyPlaceholder: 'pplx-...' },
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

function previewAutoName(mode, rawUrl, officialId, officialList, localList, endpointList) {
  if (mode === 'official_api') {
    const found = officialList.find((o) => o.id === officialId);
    return found ? found.name : 'Official API';
  }
  const clean = String(rawUrl || '').trim();
  if (!clean) return mode === 'local_llm' ? 'Local LLM' : 'Custom Endpoint';

  const preset = endpointList.find((p) =>
    clean.toLowerCase().startsWith(p.baseUrl.replace(/\/v1$/i, '').toLowerCase()),
  );
  if (preset) return preset.name;

  try {
    const isLocalLike = /^(?:localhost|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|0\.0\.0\.0|\[::1\])/i.test(
      clean.replace(/^https?:\/\//i, ''),
    );
    const withProto = /^https?:\/\//i.test(clean)
      ? clean
      : isLocalLike
        ? `http://${clean}`
        : `https://${clean}`;
    const u = new URL(withProto);
    const port = Number(u.port) || 0;
    const localMatch = port ? localList.find((p) => p.defaultPort === port) : null;
    if (localMatch && (isLocalLike || u.hostname.endsWith('.local'))) {
      return localMatch.name;
    }
    if (u.hostname === 'localhost' || u.hostname === '127.0.0.1' || u.hostname === '::1') {
      return u.port ? `Local :${u.port}` : 'Local Server';
    }
    return u.hostname.replace(/^www\./i, '') || 'Custom Endpoint';
  } catch {
    return mode === 'local_llm' ? 'Local LLM' : 'Custom Endpoint';
  }
}

export function ApiHubModal({
  open = false,
  hubState = null,
  onClose,
  onCreateCustomProvider,
  skipLabel = '',
  setup = false,
  initialTab = 'official_api',
  decisionConnectionId = '',
  onDecisionState,
}) {
  const startTab = setup ? 'official_api' : initialTab;
  const [mode, setMode] = useState(startTab);
  const [decisionFooter, setDecisionFooter] = useState(null);
  const [baseUrl, setBaseUrl] = useState('');
  const [officialId, setOfficialId] = useState('openai');
  const [keysText, setKeysText] = useState('');
  const [customName, setCustomName] = useState('');
  const [multiKeyMode, setMultiKeyMode] = useState(false);
  const [showKey, setShowKey] = useState(false);
  const [showLocalKeyField, setShowLocalKeyField] = useState(false);

  const [scanningLocal, setScanningLocal] = useState(false);
  const [scannedLocal, setScannedLocal] = useState({}); // { [id]: { online, modelCount, requiresAuth, latencyMs } }
  const scanAbortRef = useRef(null);

  const [busy, setBusy] = useState(false);
  const [banner, setBanner] = useState(null); // { type: 'error' | 'warn', text: string }
  const [unsavedPromptOpen, setUnsavedPromptOpen] = useState(false);

  const officialProviders = useMemo(() => {
    const fromHub = hubState?.presetsCatalog?.officialProviders;
    return Array.isArray(fromHub) && fromHub.length > 0 ? fromHub : DEFAULT_OFFICIAL_PROVIDERS;
  }, [hubState]);

  const localPresets = useMemo(() => {
    const fromHub = hubState?.presetsCatalog?.localPresets;
    return Array.isArray(fromHub) && fromHub.length > 0 ? fromHub : DEFAULT_LOCAL_PRESETS;
  }, [hubState]);

  const endpointShortcuts = useMemo(() => {
    const fromHub = hubState?.presetsCatalog?.oaiPresets;
    return Array.isArray(fromHub) && fromHub.length > 0 ? fromHub : DEFAULT_ENDPOINT_SHORTCUTS;
  }, [hubState]);

  const officialDropdownOptions = useMemo(
    () =>
      officialProviders.map((p) => ({
        value: p.id,
        label: p.name,
        meta: p.meta || '',
        iconKey: p.iconKey || p.id,
      })),
    [officialProviders],
  );

  const selectedOfficial = useMemo(
    () => officialProviders.find((p) => p.id === officialId) || officialProviders[0],
    [officialProviders, officialId],
  );

  const runLocalScan = useCallback(async ({ autoSelectIfEmpty = false } = {}) => {
    scanAbortRef.current?.abort?.();
    const ctrl = new AbortController();
    scanAbortRef.current = ctrl;
    setScanningLocal(true);
    try {
      const res = await scanLocalLlmServers({ signal: ctrl.signal });
      if (ctrl.signal.aborted) return;
      const map = {};
      let firstOnline = null;
      for (const s of res?.servers || []) {
        map[s.id] = s;
        if (s.online && !firstOnline) firstOnline = s;
      }
      setScannedLocal(map);
      if (autoSelectIfEmpty && firstOnline) {
        setBaseUrl((prev) => (prev.trim() ? prev : firstOnline.baseUrl));
        if (firstOnline.requiresAuth) setShowLocalKeyField(true);
      }
    } catch {
      // Ignore abort or offline scan errors
    } finally {
      if (!ctrl.signal.aborted) setScanningLocal(false);
    }
  }, []);

  useEffect(() => {
    if (!open) {
      scanAbortRef.current?.abort?.();
      setUnsavedPromptOpen(false);
      return;
    }
    setMode(startTab);
    setBaseUrl('');
    setOfficialId('openai');
    setKeysText('');
    setCustomName('');
    setMultiKeyMode(false);
    setShowKey(false);
    setShowLocalKeyField(false);
    setScannedLocal({});
    setScanningLocal(false);
    setBusy(false);
    setBanner(null);
    setUnsavedPromptOpen(false);
  }, [open, startTab]);

  useEffect(() => {
    if (open && mode === 'local_llm') {
      void runLocalScan({ autoSelectIfEmpty: true });
    }
    return () => {
      if (mode !== 'local_llm') scanAbortRef.current?.abort?.();
    };
  }, [open, mode, runLocalScan]);

  const parsedKeysCount = useMemo(
    () =>
      keysText
        .split(/\r?\n/)
        .map((l) => l.trim())
        .filter(Boolean).length,
    [keysText],
  );

  const normalizedUrlPreview = useMemo(
    () => (mode !== 'official_api' ? previewCleanEndpointUrl(baseUrl) : ''),
    [mode, baseUrl],
  );

  const autoNameHint = useMemo(
    () =>
      previewAutoName(
        mode,
        normalizedUrlPreview || baseUrl,
        officialId,
        officialProviders,
        localPresets,
        endpointShortcuts,
      ),
    [mode, normalizedUrlPreview, baseUrl, officialId, officialProviders, localPresets, endpointShortcuts],
  );

  const activeKeyPlaceholder = useMemo(() => {
    if (mode === 'official_api') {
      return selectedOfficial?.keyPlaceholder || 'sk-...';
    }
    if (mode === 'local_llm') {
      return 'Optional API key (only if server requires auth)';
    }
    const matched = endpointShortcuts.find(
      (sc) => baseUrl.trim().toLowerCase().startsWith(sc.baseUrl.replace(/\/v1$/i, '').toLowerCase()),
    );
    return matched?.keyPlaceholder || 'Paste API or proxy key...';
  }, [mode, selectedOfficial, endpointShortcuts, baseUrl]);

  if (!open) return null;

  const isDecision = mode === 'decisions';
  const canSubmit =
    !isDecision && !busy &&
    (mode === 'official_api' ? parsedKeysCount > 0 : Boolean(baseUrl.trim()));

  const isDirty = Boolean(
    !banner && (baseUrl.trim() || keysText.trim() || customName.trim()),
  );

  const handleRequestClose = () => {
    if (busy) return;
    if (!isDecision && isDirty) {
      setUnsavedPromptOpen(true);
      return;
    }
    onClose?.();
  };

  const handleModeChange = (nextMode) => {
    if (busy) return;
    setMode(nextMode);
    setBanner(null);
    setBaseUrl('');
    setCustomName('');
    setShowLocalKeyField(false);
    if (nextMode === 'local_llm') {
      setKeysText('');
      setMultiKeyMode(false);
    }
  };

  const handleKeyInputChange = (val) => {
    setKeysText(val);
    if (!multiKeyMode && /[\r\n]/.test(val)) {
      setMultiKeyMode(true);
    }
  };

  const handleConnect = async (e) => {
    e?.preventDefault?.();
    if (!canSubmit) return;
    setUnsavedPromptOpen(false);
    setBusy(true);
    setBanner(null);
    try {
      const submitType = mode === 'official_api' ? 'official_api' : 'custom_endpoint';
      const res = await onCreateCustomProvider?.({
        type: submitType,
        name: customName.trim(),
        baseUrl: submitType === 'official_api' ? '' : baseUrl.trim(),
        officialProviderId: submitType === 'official_api' ? officialId : '',
        apiKeys: keysText,
        autoFetch: true,
      });

      if (res?.fetchWarning) {
        setBanner({
          type: 'error',
          text: `Saved connection, but model fetch returned: ${res.fetchWarning}. You can close and add models manually or check the key.`,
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

  const renderKeyField = (labelText) => (
    <div className="bb-api-modal__field">
      <div className="bb-api-modal__label-row">
        <label htmlFor="bb-api-keys-input" className="bb-api-modal__label">
          {labelText}
        </label>
        <div className="bb-api-modal__label-actions">
          {parsedKeysCount > 1 && (
            <Badge counter variant="tonal" size="sm" mono>
              {parsedKeysCount} keys
            </Badge>
          )}
          <button
            type="button"
            className="bb-api-modal__inline-toggle"
            onClick={() => setMultiKeyMode((v) => !v)}
          >
            {multiKeyMode ? 'Single key' : '+ Backup keys'}
          </button>
        </div>
      </div>

      {multiKeyMode ? (
        <Textarea
          id="bb-api-keys-input"
          mono
          rows={3}
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder="One key per line for automatic failover..."
          value={keysText}
          onChange={(e) => setKeysText(e.target.value)}
        />
      ) : (
        <Input
          id="bb-api-keys-input"
          type={showKey ? 'text' : 'password'}
          mono
          autoComplete="off"
          autoCapitalize="none"
          autoCorrect="off"
          spellCheck={false}
          placeholder={activeKeyPlaceholder}
          value={keysText}
          onChange={(e) => handleKeyInputChange(e.target.value)}
          trailing={
            keysText ? (
              <button
                type="button"
                className="bb-api-modal__eye-btn"
                aria-label={showKey ? 'Hide key' : 'Show key'}
                onClick={() => setShowKey((v) => !v)}
              >
                <Icon name={showKey ? 'eyeOff' : 'eye'} size={15} />
              </button>
            ) : null
          }
        />
      )}
    </div>
  );

  return (
    <>
      <Modal
        open={open}
        onClose={handleRequestClose}
        title={isDecision ? 'Decision Settings' : 'Add Connection'}
        icon="plug"
        width={480}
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
          {!(isDecision && decisionConnectionId) && (
            <div className="bb-api-modal__tabs">
              <SegmentedGroup
                fullWidth
                options={setup ? PROVIDER_TYPE_TABS : CONNECTION_TYPE_TABS}
                value={mode}
                onChange={handleModeChange}
              />
            </div>
          )}
          {isDecision ? (
            <DecisionPanel
              key={decisionConnectionId || 'new'}
              hubState={hubState}
              connectionId={decisionConnectionId}
              onFooter={setDecisionFooter}
              onClose={onClose}
              onDecisionState={onDecisionState}
            />
          ) : (
          <form className="bb-api-modal__form" onSubmit={handleConnect}>
          {mode === 'official_api' && (
            <>
              <Dropdown
                label="Provider"
                options={officialDropdownOptions}
                value={officialId}
                onChange={(val) => {
                  setOfficialId(val);
                  setBanner(null);
                }}
                searchable
                searchPlaceholder="Search provider..."
                allowStars={false}
                renderOptionLead={(opt) => (
                  <ModelIcon api={opt.iconKey || opt.value} color size={18} />
                )}
              />

              {renderKeyField('API Key')}
            </>
          )}

          {mode === 'local_llm' && (
            <>
              <div className="bb-api-modal__field">
                <div className="bb-api-modal__label-row">
                  <span className="bb-api-modal__label">Local Server</span>
                  <button
                    type="button"
                    className={`bb-api-modal__inline-toggle ${scanningLocal ? 'is-spinning' : ''}`}
                    disabled={scanningLocal}
                    onClick={() => runLocalScan({ autoSelectIfEmpty: false })}
                  >
                    <Icon name="refresh" size={12} />
                    <span>{scanningLocal ? 'Scanning...' : 'Detect running'}</span>
                  </button>
                </div>

                <div className="bb-api-modal__local-grid">
                  {localPresets.map((preset) => {
                    const active =
                      baseUrl.trim().toLowerCase() === preset.baseUrl.toLowerCase();
                    const probe = scannedLocal[preset.id];
                    const isOnline = Boolean(probe?.online);
                    const subLabel = isOnline
                      ? probe.requiresAuth
                        ? 'Auth required'
                        : probe.modelCount > 0
                          ? `${probe.modelCount} ${probe.modelCount === 1 ? 'model' : 'models'}`
                          : 'Online'
                      : preset.meta;

                    return (
                      <button
                        key={preset.id}
                        type="button"
                        className={`bb-api-modal__local-tile ${active ? 'is-active' : ''} ${isOnline ? 'is-online' : ''}`}
                        onClick={() => {
                          setBaseUrl(preset.baseUrl);
                          setBanner(null);
                          if (probe?.requiresAuth) setShowLocalKeyField(true);
                        }}
                      >
                        <span className="bb-api-modal__local-tile-icon">
                          <ModelIcon api={preset.iconKey || preset.id} color size={18} />
                          {isOnline && <span className="bb-api-modal__online-dot" />}
                        </span>
                        <span className="bb-api-modal__local-tile-copy">
                          <span className="bb-api-modal__local-tile-name">{preset.name}</span>
                          <span className="bb-api-modal__local-tile-meta">{subLabel}</span>
                        </span>
                      </button>
                    );
                  })}
                </div>
              </div>

              <div className="bb-api-modal__field">
                <Input
                  id="bb-api-local-url"
                  label="Server URL"
                  type="url"
                  mono
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="http://localhost:11434/v1"
                  hint="Works with localhost or LAN IP (e.g. 192.168.1.50:11434/v1)"
                  value={baseUrl}
                  onChange={(e) => setBaseUrl(e.target.value)}
                />
              </div>

              {showLocalKeyField ? (
                renderKeyField('API Key (Optional)')
              ) : (
                <button
                  type="button"
                  className="bb-api-modal__optional-reveal"
                  onClick={() => setShowLocalKeyField(true)}
                >
                  <Icon name="key" size={13} />
                  <span>Add API key (if server requires authentication)</span>
                </button>
              )}
            </>
          )}

          {mode === 'custom_endpoint' && (
            <>
              <div className="bb-api-modal__field">
                <span className="bb-api-modal__label">Endpoint URL</span>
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
                          setBanner(null);
                        }}
                      >
                        {sc.name}
                      </button>
                    );
                  })}
                </div>

                <Input
                  type="url"
                  mono
                  inputMode="url"
                  autoCapitalize="none"
                  autoCorrect="off"
                  spellCheck={false}
                  placeholder="https://your-proxy.org or https://.../v1"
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
              </div>

              {renderKeyField('API / Proxy Key')}
            </>
          )}

          <Input
            id="bb-api-conn-name"
            label="Display Name (Optional)"
            placeholder={`Auto: ${autoNameHint}`}
            value={customName}
            onChange={(e) => setCustomName(e.target.value)}
          />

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
        subtitle="Add Connection"
        itemName={customName.trim() || autoNameHint || 'New Connection'}
        saveLabel="Connect & Save"
        canSave={canSubmit}
        cannotSaveReason={
          !canSubmit
            ? mode === 'official_api'
              ? 'Enter at least one API key before saving, or discard changes.'
              : 'Enter a valid server URL before saving, or discard changes.'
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
