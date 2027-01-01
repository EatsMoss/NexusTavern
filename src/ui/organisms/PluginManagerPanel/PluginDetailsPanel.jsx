import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '../../atoms/Button/Button.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Switch } from '../../atoms/Switch/Switch.jsx';
import { SettingsCard, SettingsGroup } from '../../molecules/SettingsCard/SettingsCard.jsx';
import { PanelScreenHeader } from '../../molecules/PanelScreenHeader/PanelScreenHeader.jsx';
import { PluginHelp } from './PluginHelp.jsx';
import { pluginManagerDiagnostic } from '../../../core/plugins/managerContracts.js';
import { pluginPackageDiagnostic } from '../../../core/plugins/packageContracts.js';
import './PluginManagerPanel.css';
import { PluginUiSlot } from '../../molecules/PluginUiAttachments/PluginUiAttachments.jsx';

export function PluginDetailsPanel({ item, canManage, executionBlocked, onAction, onNotifyToast,
  busy = false, setPackageSlot, onBack, hideBackButton = false, enableOnOpen = false }) {
  const [pending, setPending] = useState(false);
  const started = useRef(false);
  useEffect(() => {
    if (!enableOnOpen || started.current || !canManage || executionBlocked || item.blocked || item.recoveryRequired) return;
    started.current = true;
    if (item.state !== 'active') void execute('enable');
  });
  const execute = async (operation) => {
    if (pending) return; setPending(true);
    try { await onAction(operation, item);
    } catch (error) { const diagnostic = error?.code?.startsWith('PLUGIN_PACKAGE_') ? pluginPackageDiagnostic(error) : pluginManagerDiagnostic(item.diagnostic ?? error);
      onNotifyToast?.(`${diagnostic.code}: ${diagnostic.error}`, 'error'); }
    finally { setPending(false); }
  };
  const slot = useCallback((element) => setPackageSlot?.(item.id, element), [item.id, setPackageSlot]);
  const disabled = !canManage || Boolean(item.operation) || item.blocked || pending || busy;
  const origin = typeof item.origin === 'object' ? item.origin.type === 'github' ? item.origin.repository : 'Local ZIP' : item.origin;
  return <section className="bb-plugin-manager" aria-label={`${item.name} details`}>
    <PanelScreenHeader title={item.name} icon="puzzle" badge={<Badge size="xs">v{item.version}</Badge>}
      subtitle={item.description} backLabel="Back to Plugins" onBack={onBack} hideBackButton={hideBackButton}
      actions={<Switch bare checked={item.state === 'active'} title={`Toggle ${item.name}`} busy={pending || Boolean(item.operation)}
        disabled={disabled || item.recoveryRequired || executionBlocked && item.state !== 'active'}
        onChange={(enabled) => execute(enabled ? 'enable' : 'disable')} />} />
    <SettingsGroup title={item.name} icon="puzzle" actions={<PluginHelp label="About this extension">{item.description || 'External plugin'} · ID {item.id}. {item.manifest?.author && `Author claim: ${item.manifest.author}. `}
      {item.diagnostic ? `${item.diagnostic.code}: ${item.diagnostic.error}` : 'Errors affect this extension, not the application.'}
      {item.recoveryRequired && ' Cleanup could not be verified. Restart the host before retrying.'}</PluginHelp>}>
      <SettingsCard title="Source" description={origin} badge={<Badge size="xs">v{item.version}</Badge>} />
      {(item.state === 'failed' || item.diagnostic) && <div className="bb-plugin-manager__actions">
        <Button size="sm" variant="b2" disabled={disabled || executionBlocked || item.recoveryRequired}
          onClick={() => execute('retry')}>Retry plugin locally</Button>
      </div>}
    </SettingsGroup>
    <PluginUiSlot slot="settings" pluginId={item.id} />
    {item.runtime === 'document' && <div ref={slot} className="bb-plugin-manager__panel" aria-label={`${item.name} panel`} />}
  </section>;
}
