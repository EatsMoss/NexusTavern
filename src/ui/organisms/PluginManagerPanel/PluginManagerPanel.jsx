import React from 'react';
import { ModuleNavCard } from '../../molecules/ModuleNavCard/ModuleNavCard.jsx';
import { SettingsCard, SettingsGroup } from '../../molecules/SettingsCard/SettingsCard.jsx';
import { PluginHelp } from './PluginHelp.jsx';
import './PluginManagerPanel.css';

/** Presentation only: contributions are projections, not registries or grant authority. */
export function PluginManagerPanel({ contributions, snapshot, policyStatus, onOpen,
  onToggle, hostStatus, toolbar, filtering = false }) {
  return <SettingsGroup title={toolbar ? 'Installed plugins' : 'Third-party plugins'} icon="puzzle" actions={<PluginHelp label="About extension status">{!snapshot.connected
      ? 'Disconnected. Reconnect before changing extensions.' : !snapshot.canManage ? 'Read-only client. Manage extensions on the host PC.'
        : snapshot.safeMode ? 'Safe mode is active. External execution is disabled by host policy.'
          : policyStatus.diagnostic || hostStatus?.state === 'blocked' ? 'Host management is unavailable. Reconnect or restart the host.'
            : toolbar ? 'Enable, disable or remove installed plugins. Permissions are reviewed only during installation.'
              : 'Open a plugin to view its settings and version. Enabling a document plugin opens its isolated settings panel; closing that panel stops it.'}</PluginHelp>}>
      {toolbar}
      {!contributions.length && <SettingsCard icon="puzzle"
        title={filtering ? 'No matching plugins' : 'No third-party plugins installed'}
        description={filtering ? 'Try another name or ID.' : toolbar ? 'Choose a source above to install a plugin.' : 'Use Manage plugins to install from GitHub or a local ZIP.'} />}
      {contributions.map((item) => <ModuleNavCard key={`${item.id}:${item.registrationId}`} title={item.name} icon={item.icon} badge={item.state}
          ariaLabel={`${item.name} plugin`}
          badgeTone={item.state === 'failed' ? 'danger' : item.state === 'active' ? 'active' : 'neutral'}
          subtitle={item.description || 'External plugin'} onClick={(event) => onOpen(item, event)}
          toggleChecked={item.state === 'active'} onToggleChange={(value) => onToggle(item, value)}
          toggleBusy={Boolean(item.operation)}
          toggleDisabled={!snapshot.connected || !snapshot.canManage || Boolean(item.operation) || item.recoveryRequired || item.blocked
             || (snapshot.safeMode && item.state !== 'active')} />)}
    </SettingsGroup>;
}
