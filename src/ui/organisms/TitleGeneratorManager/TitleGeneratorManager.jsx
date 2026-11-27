import React, { useMemo, useRef } from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Switch } from '../../atoms/Switch/Switch.jsx';
import { Textarea } from '../../atoms/Input/Input.jsx';
import { Slider } from '../../molecules/Slider/Slider.jsx';
import { KebabMenu } from '../../molecules/KebabMenu/KebabMenu.jsx';
import { PanelScreenHeader } from '../../molecules/PanelScreenHeader/PanelScreenHeader.jsx';
import { ConnectionModelPicker } from '../../molecules/ConnectionModelPicker/ConnectionModelPicker.jsx';
import { estimateTextTokens } from '@core/presets/tokenEstimator.js';
import {
  DEFAULT_TITLE_GEN_PROMPT,
  DEFAULT_TITLE_GEN_CONTEXT_MESSAGES,
  MIN_TITLE_GEN_CONTEXT_MESSAGES,
  MAX_TITLE_GEN_CONTEXT_MESSAGES,
  normalizeTitleGenConfig,
} from '@core/titleGen/titleGenEngine.js';
import './TitleGeneratorManager.css';

export function TitleGeneratorManager({
  config = null,
  tokenContext = null,
  onPatchConfig,
  onToggleEnabled,
  onToggleCustomModel,
  onSelectCustomTarget,
  onResetDefaults,
  onImportConfig,
  connections = [],
  customFamilies = [],
  onUpdateConnection,
  onFetchConnectionModels,
  onDeleteConnection,
  onRevealConnectionKey,
  onPingConnections,
  onFetchTelemetry,
  onAddCustomFamily,
  onDeleteCustomFamily,
  onOpenAddConnection,
  onBack = null,
  backLabel = 'Back to Plugins',
  className = '',
}) {
  const fileInputRef = useRef(null);
  const resolved = useMemo(() => normalizeTitleGenConfig(config), [config]);

  const promptTokens = useMemo(
    () => estimateTextTokens(resolved.prompt, tokenContext),
    [resolved.prompt, tokenContext],
  );

  const resolvedCustomConn = useMemo(() => {
    if (!Array.isArray(connections) || connections.length === 0) return null;
    return (
      connections.find((c) => c.id === resolved.customConnectionId) ||
      connections[0] ||
      null
    );
  }, [connections, resolved.customConnectionId]);

  const resolvedCustomModel = useMemo(() => {
    if (!resolvedCustomConn) return null;
    const models = Array.isArray(resolvedCustomConn.models)
      ? resolvedCustomConn.models
      : [];
    if (resolved.customModelId) {
      const exact = models.find((m) => m.id === resolved.customModelId);
      if (exact) return exact;
      return { id: resolved.customModelId, name: resolved.customModelId };
    }
    return models[0] || null;
  }, [resolvedCustomConn, resolved.customModelId]);

  const handleExportJson = () => {
    const payload = JSON.stringify(resolved, null, 2);
    const blob = new Blob([payload], { type: 'application/json;charset=utf-8' });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url;
    a.download = 'nexustavern-title-generator.json';
    document.body.appendChild(a);
    a.click();
    a.remove();
    URL.revokeObjectURL(url);
  };

  const handleFileImport = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        onImportConfig?.(parsed);
      } catch {
        // ignore invalid JSON
      }
    };
    reader.readAsText(file);
  };

  const menuItems = [
    {
      id: 'restore-defaults',
      label: 'Restore Default Prompt',
      icon: 'refresh',
      onClick: () => onResetDefaults?.(),
    },
    {
      id: 'export-config',
      label: 'Export Config (.json)',
      icon: 'fileExport',
      onClick: handleExportJson,
    },
    {
      id: 'import-config',
      label: 'Import Config (.json)',
      icon: 'fileImport',
      onClick: () => fileInputRef.current?.click(),
    },
  ];

  const isCustomPrompt = resolved.prompt !== DEFAULT_TITLE_GEN_PROMPT;

  return (
    <section
      className={[
        'bb-tg-sheet',
        onBack ? 'is-subscreen' : '',
        !resolved.enabled ? 'is-disabled' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
    >
      <input
        ref={fileInputRef}
        type="file"
        accept=".json,application/json"
        style={{ display: 'none' }}
        onChange={handleFileImport}
      />

      <PanelScreenHeader
        title="Title Generator"
        icon="autoFix"
        backLabel={backLabel}
        onBack={onBack}
        badge={
          <span
            className={`bb-tg-sheet__pill ${resolved.enabled ? 'is-active' : ''}`.trim()}
          >
            {resolved.useCustomModel ? 'Custom Model' : 'Primary Model'}
          </span>
        }
        actions={
          <>
            <Switch
              size="sm"
              checked={resolved.enabled}
              onChange={(val) => onToggleEnabled?.(val)}
              title={
                resolved.enabled ? 'Title Generator enabled' : 'Title Generator disabled'
              }
            />
            <KebabMenu items={menuItems} size="sm" title="Title Generator actions" />
          </>
        }
      />

      <div className="bb-tg-sheet__body">
        <div className="bb-tg-status-bar">
          <span
            className={`bb-tg-status-dot ${resolved.enabled ? 'is-active' : ''}`.trim()}
            aria-hidden="true"
          />
          <span>
            {resolved.enabled
              ? resolved.useCustomModel
                ? `Active — generates titles via ${
                    resolvedCustomModel?.name || resolvedCustomModel?.id || 'selected model'
                  }.`
                : 'Active — shows AI Generate & Regenerate buttons when renaming chats & timelines.'
              : 'Paused — AI title generation buttons are hidden in rename dialogs.'}
          </span>
        </div>

        <div className="bb-tg-card">
          <div className="bb-tg-card__head">
            <div className="bb-tg-card__meta">
              <div className="bb-tg-card__title-row">
                <Icon name="sparkles" size={14} className="bb-tg-card__title-icon" />
                <span className="bb-tg-card__title">Use Separate Model</span>
              </div>
              <span className="bb-tg-card__sub">
                {resolved.useCustomModel
                  ? 'Routing title generation to the dedicated connection & model below'
                  : 'Using your primary active chat model by default'}
              </span>
            </div>

            <Switch
              size="sm"
              checked={resolved.useCustomModel}
              onChange={(val) => onToggleCustomModel?.(val)}
              title={
                resolved.useCustomModel
                  ? 'Using separate model for title generation'
                  : 'Switch on to select a separate model for title generation'
              }
            />
          </div>

          {resolved.useCustomModel && (
            <div className="bb-tg-model-picker">
              <ConnectionModelPicker
                fullWidth
                showConnectionName
                placement="bottom"
                connections={connections}
                customFamilies={customFamilies}
                activeConnectionId={resolvedCustomConn?.id || ''}
                activeModelId={resolvedCustomModel?.id || ''}
                activeModelName={
                  resolvedCustomModel?.name ||
                  resolvedCustomModel?.id ||
                  'Select Title Model'
                }
                onSelectConnection={(connId, modId) =>
                  onSelectCustomTarget?.(connId, modId)
                }
                onUpdateConnection={onUpdateConnection}
                onFetchConnectionModels={onFetchConnectionModels}
                onDeleteConnection={onDeleteConnection}
                onRevealConnectionKey={onRevealConnectionKey}
                onPingConnections={onPingConnections}
                onFetchTelemetry={onFetchTelemetry}
                onAddCustomFamily={onAddCustomFamily}
                onDeleteCustomFamily={onDeleteCustomFamily}
                onOpenAddConnection={onOpenAddConnection}
              />
            </div>
          )}
        </div>

        <div className="bb-tg-card">
          <Slider
            label="Recent Messages Context"
            value={resolved.contextMessages}
            min={MIN_TITLE_GEN_CONTEXT_MESSAGES}
            max={MAX_TITLE_GEN_CONTEXT_MESSAGES}
            inputMax={MAX_TITLE_GEN_CONTEXT_MESSAGES}
            step={1}
            defaultValue={DEFAULT_TITLE_GEN_CONTEXT_MESSAGES}
            unit="msgs"
            onChange={(val) => onPatchConfig?.({ contextMessages: val })}
          />
        </div>

        <div className="bb-tg-card">
          <div className="bb-tg-card__head">
            <div className="bb-tg-card__meta">
              <div className="bb-tg-card__title-row">
                <span className="bb-tg-card__title">Title Generation Prompt</span>
                <span className="bb-tg-tok-chip">~{promptTokens} tok</span>
              </div>
              <span className="bb-tg-card__sub">
                Instructions used when generating or regenerating branch &amp; timeline titles
              </span>
            </div>

            {isCustomPrompt && (
              <button
                type="button"
                className="bb-tg-reset-btn"
                onClick={() =>
                  onPatchConfig?.(
                    { prompt: DEFAULT_TITLE_GEN_PROMPT },
                    { immediate: true },
                  )
                }
                title="Restore default title generation prompt"
              >
                <Icon name="refresh" size={11} />
                <span>Reset</span>
              </button>
            )}
          </div>

          <Textarea
            rows={8}
            label="Prompt Instructions"
            hint="Supports {{char}}, {{user}}, and {{kind}} (chat branch / story timeline) macros."
            value={resolved.prompt}
            onChange={(e) => onPatchConfig?.({ prompt: e.target.value })}
            placeholder="Enter instructions for generating concise chat & timeline titles..."
          />
        </div>
      </div>
    </section>
  );
}

