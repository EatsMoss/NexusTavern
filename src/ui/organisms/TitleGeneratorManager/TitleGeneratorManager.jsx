import React, { useMemo, useRef } from 'react';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Switch } from '../../atoms/Switch/Switch.jsx';
import { Textarea } from '../../atoms/Input/Input.jsx';
import { Slider } from '../../molecules/Slider/Slider.jsx';
import { KebabMenu } from '../../molecules/KebabMenu/KebabMenu.jsx';
import { PanelScreenHeader } from '../../molecules/PanelScreenHeader/PanelScreenHeader.jsx';
import { SettingsGroup, SettingsCard } from '../../molecules/SettingsCard/SettingsCard.jsx';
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
        subtitle={
          resolved.enabled
            ? resolved.useCustomModel
              ? `Routing to ${resolvedCustomModel?.name || resolvedCustomModel?.id || 'custom model'}`
              : 'AI Generate & Regenerate active in rename dialogs'
            : 'Paused — AI buttons hidden in rename dialogs'
        }
        icon="autoFix"
        backLabel={backLabel}
        onBack={onBack}
        badge={
          <Badge variant={resolved.enabled ? 'tonal' : 'neutral'} size="sm">
            {resolved.useCustomModel ? 'Custom' : 'Primary'}
          </Badge>
        }
        actions={
          <>
            <Switch
              bare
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
        <SettingsGroup title="Model & History Window">
          <SettingsCard
            title="Use Separate Model"
            description={
              resolved.useCustomModel
                ? 'Routing title generation to the dedicated connection & model below'
                : 'Using your primary active chat model by default'
            }
            checked={resolved.useCustomModel}
            onToggle={(val) => onToggleCustomModel?.(val)}
          >
            {resolved.useCustomModel && (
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
            )}
          </SettingsCard>

          <Slider
            variant="row"
            label="Recent Messages Context"
            description="Latest messages sent when naming a branch or timeline"
            value={resolved.contextMessages}
            min={MIN_TITLE_GEN_CONTEXT_MESSAGES}
            max={MAX_TITLE_GEN_CONTEXT_MESSAGES}
            inputMax={MAX_TITLE_GEN_CONTEXT_MESSAGES}
            step={1}
            defaultValue={DEFAULT_TITLE_GEN_CONTEXT_MESSAGES}
            unit="msgs"
            onChange={(val) => onPatchConfig?.({ contextMessages: val })}
          />
        </SettingsGroup>

        <SettingsGroup
          title="Title Generation Prompt"
          padded
          actions={
            <>
              <Badge variant="neutral" size="sm" mono>
                ~{promptTokens} tok
              </Badge>
              {isCustomPrompt && (
                <Button
                  variant="b2"
                  size="sm"
                  icon="refresh"
                  title="Restore default title generation prompt"
                  onClick={() =>
                    onPatchConfig?.(
                      { prompt: DEFAULT_TITLE_GEN_PROMPT },
                      { immediate: true },
                    )
                  }
                >
                  Reset
                </Button>
              )}
            </>
          }
        >
          <Textarea
            rows={8}
            hint="Supports {{char}}, {{user}}, and {{kind}} (chat branch / story timeline) macros."
            value={resolved.prompt}
            onChange={(e) => onPatchConfig?.({ prompt: e.target.value })}
            placeholder="Enter instructions for generating concise chat & timeline titles..."
          />
        </SettingsGroup>
      </div>
    </section>
  );
}

