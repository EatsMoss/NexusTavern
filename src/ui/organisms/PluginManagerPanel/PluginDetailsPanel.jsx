import React, { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '../../atoms/Button/Button.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Switch } from '../../atoms/Switch/Switch.jsx';
import { SettingsCard, SettingsGroup } from '../../molecules/SettingsCard/SettingsCard.jsx';
import { PanelScreenHeader } from '../../molecules/PanelScreenHeader/PanelScreenHeader.jsx';
import { PluginHelp } from './PluginHelp.jsx';
import { pluginManagerDiagnostic } from '../../../core/plugins/managerContracts.js';
import { pluginPackageDiagnostic } from '../../../core/plugins/packageContracts.js';
import { readPluginConsents, updatePluginConsents } from '../../../core/api/pluginsApi.js';
import './PluginManagerPanel.css';
import { PluginUiSlot } from '../../molecules/PluginUiAttachments/PluginUiAttachments.jsx';

export function PluginDetailsPanel({ item, canManage, executionBlocked, onAction, onNotifyToast,
  busy = false, setPackageSlot, onBack, hideBackButton = false, enableOnOpen = false }) {
  const [pending, setPending] = useState(false);
  const [consents, setConsents] = useState(null);
  const [revokingConsents, setRevokingConsents] = useState(false);
  const started = useRef(false);
  useEffect(() => {
    if (!enableOnOpen || started.current || !canManage || executionBlocked || item.blocked || item.recoveryRequired) return;
    started.current = true;
    if (item.state !== 'active') void execute('enable');
  });
  const isPackage = typeof item.origin === 'object';
  useEffect(() => {
    if (!isPackage || !canManage) { setConsents(null); return undefined; }
    const controller = new AbortController();
    readPluginConsents(item.id, controller.signal)
      .then((res) => { if (!controller.signal.aborted) setConsents(res?.consents ?? null); })
      .catch(() => { if (!controller.signal.aborted) setConsents(null); });
    return () => controller.abort();
  }, [isPackage, canManage, item.id, item.revision]);
  const execute = async (operation) => {
    if (pending) return; setPending(true);
    try { await onAction(operation, item);
    } catch (error) { const diagnostic = error?.code?.startsWith('PLUGIN_PACKAGE_') ? pluginPackageDiagnostic(error) : pluginManagerDiagnostic(item.diagnostic ?? error);
      onNotifyToast?.(`${diagnostic.code}: ${diagnostic.error}`, 'error'); }
    finally { setPending(false); }
  };
  const revokeAllConsents = async () => {
    if (revokingConsents || !isPackage || !canManage) return;
    setRevokingConsents(true);
    try {
      const res = await updatePluginConsents(item.id, {
        connectors: [], connections: [], generationTarget: null, autoHistoryWrite: false,
      });
      setConsents(res?.consents ?? { connectors: [], connections: [], generationTarget: null, autoHistoryWrite: false });
      onNotifyToast?.('Saved background approvals revoked.', 'info');
    } catch {
      onNotifyToast?.('Could not revoke saved approvals.', 'error');
    } finally { setRevokingConsents(false); }
  };
  const hasSavedConsents = Boolean(consents && (consents.connectors?.length || consents.connections?.length
    || consents.generationTarget || consents.autoHistoryWrite));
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
      {hasSavedConsents && <SettingsCard title="Saved background approvals"
        description={[
          consents.connections?.length ? `API Hub connections: ${consents.connections.join(', ')}` : null,
          consents.connectors?.length ? `HTTP connectors: ${consents.connectors.join(', ')}` : null,
          consents.generationTarget ? `Auto generation: ${consents.generationTarget.connectionId} / ${consents.generationTarget.modelId}` : null,
          consents.autoHistoryWrite ? 'Background message edits' : null,
        ].filter(Boolean).join(' · ')}
        actions={<Button size="sm" variant="b2" disabled={disabled || revokingConsents} onClick={revokeAllConsents}>Revoke all</Button>} />}
      {(item.state === 'failed' || item.diagnostic) && <div className="bb-plugin-manager__actions">
        <Button size="sm" variant="b2" disabled={disabled || executionBlocked || item.recoveryRequired}
          onClick={() => execute('retry')}>Retry plugin locally</Button>
      </div>}
    </SettingsGroup>
    <PluginUiSlot slot="settings" pluginId={item.id} />
    {item.runtime === 'document' && <div ref={slot} className="bb-plugin-manager__panel" aria-label={`${item.name} panel`} />}
  </section>;
}
