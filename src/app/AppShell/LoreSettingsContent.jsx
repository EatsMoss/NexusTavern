import React, { lazy, Suspense } from 'react';
import { ProgressIndicator } from '@ui/index.js';
import { resolvePromptTokenBudget } from '@core/presets/promptTokenBudget.js';
import { usePromptPreview } from './usePromptPreview.js';

const LazyJournalScanSettingsView = lazy(() =>
  import('@features/worlds/JournalScanSettingsView.jsx').then((module) => ({ default: module.JournalScanSettingsView })),
);

/** App-owned composition: customization never imports the worlds feature. */
export function LoreSettingsContent({ characterWs, personasWs, worldsWs, chat, activeOpenaiDoc, apiHub, onOpenBeforeLoreEditor, settingsSection = null }) {
  const selection = chat.pluginContext?.getSelection();
  const contextKey = JSON.stringify([worldsWs.scanSettings, worldsWs.scanSettingsPending, worldsWs.scanSettingsSaveError,
    worldsWs.worlds, personasWs.activePersonaObj?.lorebook, selection?.revision, chat.activeChatWorld,
    chat.loadingChat, chat.loadingCardAndChats, chat.isGenerating]);
  const promptPreview = usePromptPreview({ characterWs, chat, presets: { activeOpenaiDoc }, apiHub: apiHub || {}, contextKey });
  return <Suspense fallback={<ProgressIndicator variant="linear" size="sm" ariaLabel="Loading lore settings" />}>
    <LazyJournalScanSettingsView
      showHeader={false}
      settingsSection={settingsSection}
      scanSettings={worldsWs.scanSettings}
      apiHub={apiHub}
      settingsPending={Boolean(worldsWs.scanSettingsPending || worldsWs.scanSettingsSaveError)}
      availableContextTokens={activeOpenaiDoc?.data ? resolvePromptTokenBudget(activeOpenaiDoc.data).tokenBudget : null}
      promptPreview={promptPreview}
      previewDisabled={Boolean(worldsWs.scanSettingsPending || worldsWs.scanSettingsSaveError || chat.loadingChat
        || chat.loadingCardAndChats || chat.isGenerating || !chat.activeChatFile || chat.committedChatCardId !== characterWs.selectedCardId)}
      onPatchScanSettings={worldsWs.handlePatchScanSettings}
      onOpenEntry={(item) => worldsWs.handleOpenInspectorEntry(item, onOpenBeforeLoreEditor)}
    />
  </Suspense>;
}