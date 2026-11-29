import React, { useMemo, useRef } from 'react';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Switch } from '../../atoms/Switch/Switch.jsx';
import { KebabMenu } from '../../molecules/KebabMenu/KebabMenu.jsx';
import { PanelScreenHeader } from '../../molecules/PanelScreenHeader/PanelScreenHeader.jsx';
import { SettingsGroup } from '../../molecules/SettingsCard/SettingsCard.jsx';
import { estimateTextTokens } from '@core/presets/tokenEstimator.js';
import { normalizeRecapConfig } from '@core/recap/recapEngine.js';
import { downloadJsonFile } from '@core/utils/downloadJson.js';
import { RecapCompressionCard, RecapPromptCard } from './MessageRecapSections.jsx';
import './MessageRecapManager.css';

export function MessageRecapManager({
  config = null,
  tokenContext = null,
  savedChatTokens = 0,
  onPatchConfig,
  onResetDefaults,
  onImportConfig,
  onBack = null,
  backLabel = 'Back to Plugins',
  className = '',
}) {
  const fileInputRef = useRef(null);

  const resolved = useMemo(() => normalizeRecapConfig(config), [config]);

  const openingTokens = useMemo(
    () => estimateTextTokens(resolved.openingPrompt, tokenContext),
    [resolved.openingPrompt, tokenContext],
  );
  const closingTokens = useMemo(
    () => estimateTextTokens(resolved.closingPrompt, tokenContext),
    [resolved.closingPrompt, tokenContext],
  );

  const handleExportJson = () => {
    downloadJsonFile('nexustavern-message-recap.json', resolved);
  };

  const handleFileImport = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        const nextCfg = normalizeRecapConfig({
          ...parsed,
          enabled:
            typeof parsed?.enabled === 'boolean' ? parsed.enabled : resolved.enabled,
        });
        onImportConfig?.(nextCfg);
      } catch {
        // Invalid JSON ignored safely
      }
    };
    reader.readAsText(file);
  };

  const menuItems = [
    {
      id: 'restore-defaults',
      label: 'Restore Default Prompts & Regex',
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

  const savedNumber = Math.max(0, Math.round(Number(savedChatTokens) || 0));

  return (
    <section
      className={[
        'bb-mr-sheet',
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
        hidden
        onChange={handleFileImport}
      />

      <PanelScreenHeader
        title="Message Recap"
        subtitle={
          resolved.enabled
            ? resolved.stripEnabled
              ? `Keeps last ${resolved.keepFullDepth} full turns · compresses older <story>`
              : 'Recap prompts active (history stripping off)'
            : 'Paused — prompts & depth compression inactive'
        }
        icon="scissors"
        backLabel={backLabel}
        onBack={onBack}
        badge={
          resolved.enabled && savedNumber > 0 ? (
            <Badge
              variant="saved"
              size="sm"
              mono
              title={`Saving ~${savedNumber.toLocaleString('en-US')} tokens in the active chat`}
            >
              -{savedNumber >= 1000 ? `${(savedNumber / 1000).toFixed(1)}k` : savedNumber} tok
            </Badge>
          ) : (
            <Badge variant="neutral" size="sm" mono>
              {resolved.stripEnabled ? `Depth ≥ ${resolved.keepFullDepth}` : 'Prompts'}
            </Badge>
          )
        }
        actions={
          <>
            <Switch
              bare
              checked={resolved.enabled}
              onChange={(val) => onPatchConfig?.({ enabled: val }, { immediate: true })}
              title={resolved.enabled ? 'Message Recap enabled' : 'Message Recap paused'}
            />
            <KebabMenu items={menuItems} size="sm" title="Message Recap actions" />
          </>
        }
      />

      {resolved.enabled && (
        <div className="bb-mr-sheet__body">
          <RecapCompressionCard resolved={resolved} onPatchConfig={onPatchConfig} />

          <SettingsGroup title="Recap Prompt Injection">
            <RecapPromptCard
              variant="opening"
              resolved={resolved}
              tokens={openingTokens}
              onPatchConfig={onPatchConfig}
            />
            <RecapPromptCard
              variant="closing"
              resolved={resolved}
              tokens={closingTokens}
              onPatchConfig={onPatchConfig}
            />
          </SettingsGroup>
        </div>
      )}
    </section>
  );
}

