import React from 'react';
import { SettingsGroup, ModuleNavCard } from '@ui/index.js';

/**
 * Canonical M3 Settings Hub.
 * Consolidates all customization, chat UX, AI context, and system options into
 * Clear, scannable categories without nested sub-tab labyrinths.
 */
export function SettingsHubView({
  customization,
  hasLoreSettings = false,
  serverStatus = null,
  onSelectScreen,
}) {
  const { config, allPresets } = customization;
  const ai = config.chatAndAi || {};
  const cache = ai.promptCaching || {};
  const sys = config.system || {};

  const modeSuffix = config.themeMode === 'light' ? 'Light' : 'Dark';
  const activePreset = (allPresets || []).find((p) => p.id === config.activePresetId);
  const presetBadge = activePreset
    ? activePreset.name
    : config.activePresetId === 'backdrop-auto'
      ? `Auto Backdrop · ${modeSuffix}`
      : config.activePresetId === 'portrait-auto'
        ? `Auto Portrait · ${modeSuffix}`
        : `Custom · ${modeSuffix}`;

  const ambientLabel =
    !config.ambientLightsEnabled || (sys.lowGpu && !sys.lowGpuOverrides?.ambientLights)
      ? 'Lights Off'
      : config.ambientLightsStyle === 'bokeh'
        ? 'Bokeh'
        : config.ambientLightsStyle === 'fireflies'
          ? 'Fireflies'
          : config.ambientLightsStyle === 'psp'
            ? 'Waves'
            : 'Aura';

  const backdropLabel =
    customization.effectiveBackdropState?.mode === 'image' &&
    customization.effectiveBackdropState?.imageFile
      ? customization.effectiveBackdropState.isCharacterBound
        ? 'Bound Bg'
        : 'Image Bg'
      : config.backdropMode === 'jrpg-pattern'
        ? 'Pattern'
        : ambientLabel;

  const visibleBadgeCount = [
    ai.showMessageTimer,
    ai.showMessageTimestamps,
    ai.showModelIcons,
    ai.showMessageIds,
    ai.showMessageTokens,
  ].filter(Boolean).length;

  const sendShortcutLabel =
    ai.enterToSend === 'ctrl-enter'
      ? 'Ctrl+Enter'
      : ai.enterToSend === 'button-only'
        ? 'Button'
        : 'Enter';

  const aiBadge = cache.enabled
    ? `Cache · ${cache.ttl || '5m'}`
    : ai.reasoningAutoParse
      ? '<think> On'
      : 'Standard';

  const tunnelActive = Boolean(serverStatus?.tunnel?.active);
  const lanCount = Array.isArray(serverStatus?.lanAddresses)
    ? serverStatus.lanAddresses.length
    : 0;
  const systemBadge = tunnelActive
    ? 'Tunnel Live'
    : sys.lowGpu
      ? 'Low-GPU'
      : lanCount > 0
        ? `${lanCount} LAN`
        : 'Local';

  return (
    <div className="bb-settings-hub">
      <SettingsGroup title="Appearance" icon="palette">
        <ModuleNavCard
          icon="palette"
          title="Themes & Color Palette"
          badge={presetBadge}
          badgeTone="active"
          subtitle="Presets, Dark/Light mode, Auto Portrait, M3 seeds & RP text colors"
          onClick={() => onSelectScreen('themes-palette')}
        />

        <ModuleNavCard
          icon="layers"
          title="Stage, Layout & Fonts"
          badge={`${config.fontScale}% · ${backdropLabel}`}
          subtitle="Backgrounds & gallery, chat width, glass blur, stage effects & fonts"
          onClick={() => onSelectScreen('stage-layout-fonts')}
        />
      </SettingsGroup>

      <SettingsGroup title="Chat, AI & System" icon="sliders">
        <ModuleNavCard
          icon="comments"
          title="Chat Experience"
          badge={`${sendShortcutLabel} · ${visibleBadgeCount}/5`}
          subtitle="Input shortcuts, streaming timeouts & retries, chime, badges & text hygiene"
          onClick={() => onSelectScreen('chat-experience')}
        />

        <ModuleNavCard
          icon="lightbulb"
          title="AI Context & Reasoning"
          badge={aiBadge}
          badgeTone={cache.enabled ? 'saved' : ai.reasoningAutoParse ? 'active' : 'neutral'}
          subtitle="Chain-of-Thought (<think>), prompt caching & character card overrides"
          onClick={() => onSelectScreen('ai-context-reasoning')}
        />

        <ModuleNavCard
          icon="settings"
          title="System, Network & Backup"
          badge={systemBadge}
          badgeTone={tunnelActive ? 'saved' : sys.lowGpu ? 'active' : 'neutral'}
          subtitle="Wi-Fi QR & E2EE tunnel, GPU & history load, JSON backup & reset"
          onClick={() => onSelectScreen('system-network-backup')}
        />
        {hasLoreSettings && <ModuleNavCard
          icon="bookAtlas"
          title="Scan & Budget Rules"
          subtitle="Lore retrieval, scanning, budget, providers & Lore Inspector"
          onClick={() => onSelectScreen('lore-scan-budget')}
        />}
      </SettingsGroup>
    </div>
  );
}
