import React, { useMemo, useRef, useState } from 'react';
import { Switch } from '../../atoms/Switch/Switch.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { TokenCountChip } from '../../molecules/TokenCountChip/TokenCountChip.jsx';
import { KebabMenu } from '../../molecules/KebabMenu/KebabMenu.jsx';
import { PanelScreenHeader } from '../../molecules/PanelScreenHeader/PanelScreenHeader.jsx';
import { ToggleGroup } from '../../molecules/ToggleGroup/ToggleGroup.jsx';
import { Slider } from '../../molecules/Slider/Slider.jsx';
import { MacroTextarea } from '../../molecules/MacroAutocomplete/MacroTextField.jsx';
import {
  SettingsGroup,
  SettingsCard,
  SettingsExpander,
  SettingsSubRow,
} from '../../molecules/SettingsCard/SettingsCard.jsx';
import { estimateTextTokens } from '@core/presets/tokenEstimator.js';
import {
  normalizeAutoTitleConfig,
  DEFAULT_INITIAL_AI_MESSAGE_NUMBER,
  DEFAULT_PERIODIC_UPDATE_INTERVAL,
  DEFAULT_START_SUMMARY_AI_MESSAGE_NUMBER,
  DEFAULT_INSTRUCTION_DEPTH,
  DEFAULT_NUDGE_DEPTH,
  DEFAULT_AUTO_TITLE_INSTRUCTION_PROMPT,
  DEFAULT_AUTO_TITLE_NUDGE_PROMPT,
  DEFAULT_AUTO_START_SUMMARY_PROMPT,
} from '@core/chats/chatAutoTitle.js';
import { downloadJsonFile } from '@core/utils/downloadJson.js';
import '../MessageRecapManager/MessageRecapManager.css';

const ROLE_OPTIONS = [
  { value: 'system', label: 'System' },
  { value: 'user', label: 'User' },
];

const INSTRUCTION_POS_OPTIONS = [
  { value: 'before_history', label: 'Start of Chat' },
  { value: 'depth', label: '@Depth' },
  { value: 'after_all', label: 'Last Prompt' },
];

const NUDGE_POS_OPTIONS = [
  { value: 'after_all', label: 'Last Prompt' },
  { value: 'depth', label: '@Depth' },
];

export function AutoTitleManager({
  config = null,
  tokenContext = null,
  onPatchConfig,
  onResetDefaults,
  onImportConfig,
  onBack = null,
  hideBackButton = false,
  backLabel = 'Back to Plugins',
  className = '',
}) {
  const fileInputRef = useRef(null);
  const resolved = useMemo(() => normalizeAutoTitleConfig(config), [config]);
  const [nudgeOpenVersion, setNudgeOpenVersion] = useState(0);
  const [nudgeDefaultOpen, setNudgeDefaultOpen] = useState(false);

  const instructionTokens = useMemo(
    () => estimateTextTokens(resolved.instructionPrompt, tokenContext),
    [resolved.instructionPrompt, tokenContext],
  );
  const nudgeTokens = useMemo(
    () => estimateTextTokens(resolved.nudgePrompt, tokenContext),
    [resolved.nudgePrompt, tokenContext],
  );
  const startSummaryTokens = useMemo(
    () => estimateTextTokens(resolved.startSummaryPrompt, tokenContext),
    [resolved.startSummaryPrompt, tokenContext],
  );

  const showNudgeCard = resolved.instructionPosition !== 'after_all';
  const isInstructionCustom = resolved.instructionPrompt !== DEFAULT_AUTO_TITLE_INSTRUCTION_PROMPT;
  const isNudgeCustom = resolved.nudgePrompt !== DEFAULT_AUTO_TITLE_NUDGE_PROMPT;
  const isStartSummaryCustom = resolved.startSummaryPrompt !== DEFAULT_AUTO_START_SUMMARY_PROMPT;

  const handleInstructionPositionChange = (val) => {
    onPatchConfig?.({ instructionPosition: val }, { immediate: true });
    if (val === 'depth') {
      setNudgeDefaultOpen(true);
      setNudgeOpenVersion((v) => v + 1);
    }
  };

  const handleExportJson = () => {
    downloadJsonFile('nexustavern-chat-auto-title.json', resolved);
  };

  const handleFileImport = (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      try {
        const parsed = JSON.parse(String(reader.result || '{}'));
        const nextCfg = normalizeAutoTitleConfig({
          ...parsed,
          enabled: typeof parsed?.enabled === 'boolean' ? parsed.enabled : resolved.enabled,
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
      label: 'Restore Default Prompts & Rules',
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

  const subtitle = !resolved.enabled
    ? 'Paused — automatic chat, branch & checkpoint naming inactive'
    : [
        resolved.initialNamingEnabled
          ? `First title on AI #${resolved.initialAiMessageNumber}`
          : 'Initial naming off',
        resolved.periodicUpdateEnabled
          ? `updates every ${resolved.periodicUpdateInterval} AI msgs`
          : 'periodic off',
      ].join(' · ');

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
        title="Chat Auto-Title"
        subtitle={subtitle}
        icon="edit"
        backLabel={backLabel}
        onBack={onBack}
        hideBackButton={hideBackButton}
        actions={
          <>
            <Switch
              bare
              size="sm"
              checked={resolved.enabled}
              onChange={(val) => onPatchConfig?.({ enabled: val }, { immediate: true })}
              title={resolved.enabled ? 'Disable Chat Auto-Title' : 'Enable Chat Auto-Title'}
            />
            <KebabMenu size="sm" title="Chat Auto-Title actions" items={menuItems} />
          </>
        }
      />

      <div className="bb-mr-body">
        <SettingsGroup title="Naming Schedule & Rules" icon="sparkles">
          <SettingsCard
            title="Name New Chats Automatically"
            description="Generate an initial title without extra API calls (also updates intro-named chats; manually renamed chats are never touched)"
            checked={resolved.initialNamingEnabled}
            onToggle={(val) =>
              onPatchConfig?.({ initialNamingEnabled: val }, { immediate: true })
            }
          />

          {resolved.initialNamingEnabled && (
            <>
              <Slider
                variant="row"
                label="First Title on AI Reply #"
                description="Which AI reply (excluding greeting/intro) generates the first title"
                value={resolved.initialAiMessageNumber}
                min={1}
                max={15}
                inputMax={50}
                step={1}
                defaultValue={DEFAULT_INITIAL_AI_MESSAGE_NUMBER}
                unit="AI msgs"
                onChange={(val) => onPatchConfig?.({ initialAiMessageNumber: val })}
              />

              <SettingsCard
                title="Immediate Title for Assistant Cards"
                description='Generate the title on the 1st AI reply whenever the character card name contains "assistant"'
                checked={resolved.assistantImmediateEnabled}
                onToggle={(val) =>
                  onPatchConfig?.({ assistantImmediateEnabled: val }, { immediate: true })
                }
              />
            </>
          )}

          <SettingsCard
            title="Name Existing Date-Only Chats"
            description="Generate a title once on the next AI reply for older chats that only have a date/timestamp name"
            checked={resolved.renameDateChatsEnabled}
            onToggle={(val) =>
              onPatchConfig?.({ renameDateChatsEnabled: val }, { immediate: true })
            }
          />

          <SettingsCard
            title="Name Branches & Checkpoints"
            description="Auto-title swipe branches and checkpoints on their N-th AI reply (keeping e.g. “(Branch from #12)” in parentheses)"
            checked={resolved.branchAndCheckpointNamingEnabled}
            onToggle={(val) =>
              onPatchConfig?.({ branchAndCheckpointNamingEnabled: val }, { immediate: true })
            }
          />

          <SettingsCard
            title="Periodic Title Updates"
            description="Refresh the title periodically as the story evolves without extra API calls (skipped for manually renamed chats)"
            checked={resolved.periodicUpdateEnabled}
            onToggle={(val) =>
              onPatchConfig?.({ periodicUpdateEnabled: val }, { immediate: true })
            }
          />

          {resolved.periodicUpdateEnabled && (
            <Slider
              variant="row"
              label="Update Every"
              description="Number of AI replies between automatic title refreshes"
              value={resolved.periodicUpdateInterval}
              min={2}
              max={60}
              inputMax={500}
              step={1}
              defaultValue={DEFAULT_PERIODIC_UPDATE_INTERVAL}
              unit="AI msgs"
              onChange={(val) => onPatchConfig?.({ periodicUpdateInterval: val })}
            />
          )}

          <SettingsCard
            title="Generate Story Start Summary"
            description="Writes a concise opening plot summary into the START block on the Chats page (zero extra API calls)"
            checked={resolved.startSummaryEnabled}
            onToggle={(val) =>
              onPatchConfig?.({ startSummaryEnabled: val }, { immediate: true })
            }
          />

          {resolved.startSummaryEnabled && (
            <Slider
              variant="row"
              label="Start Summary on AI Reply #"
              description="Which AI reply (excluding greeting/intro) generates the START plot summary"
              value={resolved.startSummaryAiMessageNumber}
              min={1}
              max={15}
              inputMax={50}
              step={1}
              defaultValue={DEFAULT_START_SUMMARY_AI_MESSAGE_NUMBER}
              unit="AI msgs"
              onChange={(val) => onPatchConfig?.({ startSummaryAiMessageNumber: val })}
            />
          )}
        </SettingsGroup>

        <SettingsGroup title="Prompt Injection" icon="terminal">
          <SettingsExpander
            title="Title Instruction Prompt"
            description={
              resolved.instructionPosition === 'before_history'
                ? 'Sent alongside Message Recap at Start of Chat (cache-friendly); rename triggered by Nudge'
                : resolved.instructionPosition === 'depth'
                  ? `Injected in chat history at @Depth ${resolved.instructionDepth}; rename triggered by Nudge`
                  : 'Sent at the end of context only on turns when a rename is triggered'
            }
            defaultOpen
            badge={
              <TokenCountChip
                tokens={instructionTokens}
                prefix="~"
                label="Estimated instruction prompt tokens"
              />
            }
            actions={
              isInstructionCustom ? (
                <Button
                  variant="b2"
                  size="sm"
                  icon="refresh"
                  title="Restore default title instruction prompt"
                  onClick={() =>
                    onPatchConfig?.(
                      { instructionPrompt: DEFAULT_AUTO_TITLE_INSTRUCTION_PROMPT },
                      { immediate: true },
                    )
                  }
                >
                  Reset
                </Button>
              ) : null
            }
          >
            <SettingsSubRow
              title="Message Role"
              control={
                <ToggleGroup
                  size="sm"
                  options={ROLE_OPTIONS}
                  value={resolved.instructionRole}
                  onChange={(val) =>
                    onPatchConfig?.({ instructionRole: val }, { immediate: true })
                  }
                />
              }
            />

            <SettingsSubRow
              title="Injection Position"
              control={
                <ToggleGroup
                  size="sm"
                  options={INSTRUCTION_POS_OPTIONS}
                  value={resolved.instructionPosition}
                  onChange={handleInstructionPositionChange}
                />
              }
            />

            {resolved.instructionPosition === 'depth' && (
              <Slider
                variant="row"
                label="Injection Depth"
                description="0 = after latest message; 4 = 4 messages before the end"
                value={resolved.instructionDepth}
                min={0}
                max={30}
                inputMax={200}
                step={1}
                defaultValue={DEFAULT_INSTRUCTION_DEPTH}
                unit="@D"
                onChange={(val) => onPatchConfig?.({ instructionDepth: val })}
              />
            )}

            <MacroTextarea
              rows={4}
              value={resolved.instructionPrompt}
              onChange={(val) => onPatchConfig?.({ instructionPrompt: val })}
              placeholder={DEFAULT_AUTO_TITLE_INSTRUCTION_PROMPT}
            />
          </SettingsExpander>

          {showNudgeCard && (
            <SettingsExpander
              key={`nudge-${nudgeOpenVersion}`}
              title="Rename Nudge Prompt"
              description="Short reminder injected ONLY on turns when a chat, branch, or checkpoint title is due"
              defaultOpen={nudgeDefaultOpen}
              badge={
                <TokenCountChip
                  tokens={nudgeTokens}
                  prefix="~"
                  label="Estimated rename nudge tokens"
                />
              }
              actions={
                isNudgeCustom ? (
                  <Button
                    variant="b2"
                    size="sm"
                    icon="refresh"
                    title="Restore default rename nudge prompt"
                    onClick={() =>
                      onPatchConfig?.(
                        { nudgePrompt: DEFAULT_AUTO_TITLE_NUDGE_PROMPT },
                        { immediate: true },
                      )
                    }
                  >
                    Reset
                  </Button>
                ) : null
              }
            >
              <SettingsSubRow
                title="Message Role"
                control={
                  <ToggleGroup
                    size="sm"
                    options={ROLE_OPTIONS}
                    value={resolved.nudgeRole}
                    onChange={(val) => onPatchConfig?.({ nudgeRole: val }, { immediate: true })}
                  />
                }
              />

              <SettingsSubRow
                title="Injection Position"
                control={
                  <ToggleGroup
                    size="sm"
                    options={NUDGE_POS_OPTIONS}
                    value={resolved.nudgePosition}
                    onChange={(val) =>
                      onPatchConfig?.({ nudgePosition: val }, { immediate: true })
                    }
                  />
                }
              />

              {resolved.nudgePosition === 'depth' && (
                <Slider
                  variant="row"
                  label="Injection Depth"
                  description="0 = right after latest message"
                  value={resolved.nudgeDepth}
                  min={0}
                  max={30}
                  inputMax={200}
                  step={1}
                  defaultValue={DEFAULT_NUDGE_DEPTH}
                  unit="@D"
                  onChange={(val) => onPatchConfig?.({ nudgeDepth: val })}
                />
              )}

              <MacroTextarea
                rows={3}
                value={resolved.nudgePrompt}
                onChange={(val) => onPatchConfig?.({ nudgePrompt: val })}
                placeholder={DEFAULT_AUTO_TITLE_NUDGE_PROMPT}
              />
            </SettingsExpander>
          )}

          {resolved.startSummaryEnabled && (
            <SettingsExpander
              title="Start Summary Prompt"
              description="Injected once on the configured AI reply to generate the opening plot summary for the START block"
              badge={
                <TokenCountChip
                  tokens={startSummaryTokens}
                  prefix="~"
                  label="Estimated start summary prompt tokens"
                />
              }
              actions={
                isStartSummaryCustom ? (
                  <Button
                    variant="b2"
                    size="sm"
                    icon="refresh"
                    title="Restore default start summary prompt"
                    onClick={() =>
                      onPatchConfig?.(
                        { startSummaryPrompt: DEFAULT_AUTO_START_SUMMARY_PROMPT },
                        { immediate: true },
                      )
                    }
                  >
                    Reset
                  </Button>
                ) : null
              }
            >
              <MacroTextarea
                rows={3}
                value={resolved.startSummaryPrompt}
                onChange={(val) => onPatchConfig?.({ startSummaryPrompt: val })}
                placeholder={DEFAULT_AUTO_START_SUMMARY_PROMPT}
              />
            </SettingsExpander>
          )}
        </SettingsGroup>
      </div>
    </section>
  );
}
