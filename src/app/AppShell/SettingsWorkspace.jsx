import React, { lazy, Suspense } from 'react';
import { CategoryWorkspaceModal, ProgressIndicator } from '@ui/index.js';
import { LoreSettingsContent } from './LoreSettingsContent.jsx';

const LazyPromptsSettingsContent = lazy(() => import('./PromptsSettingsContent.jsx')
  .then((module) => ({ default: module.PromptsSettingsContent })));

const LazySettingsTomePanel = lazy(() => import('@features/customization/SettingsTomePanel.jsx')
  .then((module) => ({ default: module.SettingsTomePanel })));

export function SettingsWorkspace({ modal = false, open = true, onClose, characterWs, personasWs, worldsWs, chat,
  promptsProps, onOpenBeforeLoreEditor, customization, onNotifyToast, serverStatus, tunnelBusy,
  onToggleTunnelWithToast, onRefreshStatus, onOpenQrModal, onOpenWelcomeGuide }) {
  const content = <Suspense fallback={<ProgressIndicator variant="linear" size="sm" ariaLabel="Loading settings" />}>
    <LazySettingsTomePanel customization={customization} onNotify={onNotifyToast} onClose={onClose}
      promptsSettingsContent={promptsProps?.presets && <LazyPromptsSettingsContent presets={promptsProps.presets}
        activeModelMeta={promptsProps.apiHub?.activeModelMeta} />}
      serverStatus={serverStatus} tunnelBusy={tunnelBusy} onToggleTunnelWithToast={onToggleTunnelWithToast}
      onRefreshStatus={onRefreshStatus} onOpenQrModal={onOpenQrModal} onOpenWelcomeGuide={onOpenWelcomeGuide}
      loreSettingsContent={worldsWs && <LoreSettingsContent characterWs={characterWs} personasWs={personasWs}
        worldsWs={worldsWs} chat={chat} activeOpenaiDoc={promptsProps?.presets?.activeOpenaiDoc} apiHub={promptsProps?.apiHub}
        onOpenBeforeLoreEditor={() => { onClose?.(); onOpenBeforeLoreEditor?.(); }} />} />
  </Suspense>;
  return modal ? <CategoryWorkspaceModal open={open} title="Application settings" widthStorageKey="settings" onClose={onClose}>
    {content}
  </CategoryWorkspaceModal> : content;
}