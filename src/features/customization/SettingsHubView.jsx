import React from 'react';
import { SettingsGroup, ModuleNavCard } from '@ui/index.js';

/**
 * Windows 11 + Plugins-style grouped Settings Hub.
 * Displays clean M3 `ModuleNavCard` items with live status badges and quick master switches.
 */
export function SettingsHubView({
  customization,
  serverStatus = null,
  onSelectScreen,
}) {
  const { config, allPresets, updateConfig } = customization;
  const ai = config.chatAndAi || {};
  const cache = ai.promptCaching || {};
  const sys = config.system || {};

  const activePreset = (allPresets || []).find((p) => p.id === config.activePresetId);
  const presetBadge = activePreset
    ? activePreset.name
    : `Custom · ${config.themeMode === 'light' ? 'Light' : 'Dark'}`;

  const shaderLabel =
    config.shaderStyle === 'off'
      ? 'Shader Off'
      : config.shaderStyle === 'caustics'
        ? 'Caustics'
        : 'Pearl';

  const ambientLabel =
    !config.ambientLightsEnabled || sys.lowGpu
      ? 'Lights Off'
      : config.ambientLightsStyle === 'bokeh'
        ? 'Bokeh'
        : config.ambientLightsStyle === 'fireflies'
          ? 'Fireflies'
          : 'Aura';

  const visibleBadgeCount = [
    ai.showMessageTimer,
    ai.showMessageTimestamps,
    ai.showModelIcons,
    ai.showMessageIds,
    ai.showMessageTokens,
  ].filter(Boolean).length;

  const tunnelActive = Boolean(serverStatus?.tunnel?.active);
  const lanCount = Array.isArray(serverStatus?.lanAddresses)
    ? serverStatus.lanAddresses.length
    : 0;

  return (
    <div className="bb-settings-hub">
      <SettingsGroup title="Personalization" icon="palette">
        <ModuleNavCard
          icon="palette"
          title="Themes & Color Palette"
          badge={presetBadge}
          badgeTone="active"
          subtitle="Theme presets, Dark/Light mode, Auto Portrait & Material You seeds"
          onClick={() => onSelectScreen('themes-palette')}
        />

        <ModuleNavCard
          icon="layers"
          title="Surfaces, Backdrop & Shader"
          badge={`${ambientLabel} · ${shaderLabel}`}
          subtitle="Chat width, glass translucency, ambient stage lights, JRPG patterns & WebGL glow"
          onClick={() => onSelectScreen('surfaces-shader')}
        />

        <ModuleNavCard
          icon="font"
          title="Typography & RP Prose Colors"
          badge={`${config.fontScale}%`}
          subtitle="Font scale, Google/local fonts & 8 live-preview RP dialogue slots"
          onClick={() => onSelectScreen('typography-prose')}
        />

        <ModuleNavCard
          icon="fileCode"
          title="Custom CSS"
          badge={config.customCssEnabled ? 'Active' : 'Off'}
          badgeTone={config.customCssEnabled ? 'active' : 'neutral'}
          subtitle="Live user stylesheet override with instant safe-mode switch"
          toggleChecked={Boolean(config.customCssEnabled)}
          onToggleChange={(customCssEnabled) => updateConfig({ customCssEnabled })}
          onClick={() => onSelectScreen('custom-css')}
        />
      </SettingsGroup>

      <SettingsGroup title="Chat & AI" icon="robot">
        <ModuleNavCard
          icon="keyboard"
          title="Composer, Window & Streaming"
          badge={`${ai.tailLoadCount || 20} msgs`}
          subtitle="Enter key behavior, tail-first history load & word-paced streaming"
          onClick={() => onSelectScreen('composer-streaming')}
        />

        <ModuleNavCard
          icon="eye"
          title="Message Cards & Badges"
          badge={`${visibleBadgeCount}/5 badges`}
          subtitle="Timers, timestamps, model icons, token counts, avatars & swipe gestures"
          onClick={() => onSelectScreen('message-badges')}
        />

        <ModuleNavCard
          icon="brain"
          title="Text Hygiene, Reasoning & Sound"
          badge={ai.reasoningAutoParse ? '<think> On' : 'Formatting'}
          badgeTone={ai.reasoningAutoParse ? 'active' : 'neutral'}
          subtitle="Auto-clean spaces/markdown, Chain-of-Thought blocks & completion chime"
          onClick={() => onSelectScreen('hygiene-reasoning')}
        />

        <ModuleNavCard
          icon="bolt"
          title="Card Context & Prompt Caching"
          badge={cache.enabled ? `Cache · ${cache.ttl || '5m'}` : 'Cache Off'}
          badgeTone={cache.enabled ? 'saved' : 'neutral'}
          subtitle="Example dialogue handling, card prompts & Claude/OpenRouter token saver"
          toggleChecked={Boolean(cache.enabled)}
          onToggleChange={(enabled) =>
            updateConfig({ chatAndAi: { promptCaching: { enabled } } })
          }
          onClick={() => onSelectScreen('context-caching')}
        />
      </SettingsGroup>

      <SettingsGroup title="System & Workspace" icon="settings">
        <ModuleNavCard
          icon="wifi"
          title="Network, LAN & Remote Tunnel"
          badge={tunnelActive ? 'Tunnel Live' : lanCount > 0 ? `${lanCount} LAN` : 'Local'}
          badgeTone={tunnelActive ? 'saved' : 'neutral'}
          subtitle="Local Wi-Fi QR pairing, E2EE SSH tunnel & startup browser launch"
          onClick={() => onSelectScreen('network-remote')}
        />

        <ModuleNavCard
          icon="gauge"
          title="Performance & Hardware"
          badge={sys.lowGpu ? 'Low-GPU On' : 'Full GPU'}
          badgeTone={sys.lowGpu ? 'active' : 'neutral'}
          subtitle="Disable backdrop blur and heavy GPU shaders for battery & high FPS"
          toggleChecked={Boolean(sys.lowGpu)}
          onToggleChange={(lowGpu) => updateConfig({ system: { lowGpu } })}
          onClick={() => onSelectScreen('performance-gpu')}
        />

        <ModuleNavCard
          icon="database"
          title="Backup, Onboarding & Reset"
          subtitle="Export/import full settings JSON archive, Welcome Guide & factory reset"
          onClick={() => onSelectScreen('backup-reset')}
        />
      </SettingsGroup>
    </div>
  );
}
