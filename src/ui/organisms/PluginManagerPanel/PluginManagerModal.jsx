import React, { useEffect, useRef, useState } from 'react';
import { Modal } from '../Modal/Modal.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Checkbox } from '../../atoms/Checkbox/Checkbox.jsx';
import { Input, SearchInput } from '../../atoms/Input/Input.jsx';
import { SettingsCard, SettingsGroup } from '../../molecules/SettingsCard/SettingsCard.jsx';
import { PluginManagerPanel } from './PluginManagerPanel.jsx';
import { PluginConnectorSettings } from './PluginConnectorSettings.jsx';
import { PluginHelp } from './PluginHelp.jsx';
import { defaultPluginInstallPermissions } from './pluginInstallPermissions.js';
import { getPluginCapabilityCatalog } from '../../../core/plugins/capabilities.js';
import { PluginPackageError, pluginPackageDiagnostic, PLUGIN_PACKAGE_MAX_BYTES, PLUGIN_PACKAGE_RUNTIME_CAPABILITIES } from '../../../core/plugins/packageContracts.js';
import { pluginManagerDiagnostic } from '../../../core/plugins/managerContracts.js';
import { reviewLocalPluginPackage, resolveGithubPluginPackage, reviewGithubPluginPackage, commitPluginPackage,
   removePluginPackage } from '../../../core/api/pluginsApi.js';
import './PluginManagerPanel.css';

const permissions = getPluginCapabilityCatalog();
const readArchive = (file) => new Promise((resolve, reject) => {
  if (!file || file.size > PLUGIN_PACKAGE_MAX_BYTES) { reject(new PluginPackageError('PLUGIN_PACKAGE_LIMIT')); return; }
  const reader = new FileReader(); reader.onerror = () => reject(new PluginPackageError('PLUGIN_PACKAGE_INVALID'));
  reader.onload = () => resolve(String(reader.result).split(',')[1]); reader.readAsDataURL(file);
});

export function PluginManagerModal({ open, onClose, manager, contributions, onNotifyToast, returnFocusRef, initialId = null, onOpenSettings, embedded = false }) {
  const [selected, setSelected] = useState(initialId);
  const [review, setReview] = useState(null);
  const [resolution, setResolution] = useState(null);
  const [grants, setGrants] = useState([]);
  const [accepted, setAccepted] = useState(false);
  const [remove, setRemove] = useState(null);
  const [retain, setRetain] = useState(true);
  const [url, setUrl] = useState('');
  const [search, setSearch] = useState('');
  const [busy, setBusy] = useState(false);
  const operation = useRef(null); const fileInput = useRef(null); const body = useRef(null);
  const item = contributions.find((entry) => entry.id === selected);
  const installed = manager.packages ?? [];
  const packageItem = installed.find((entry) => entry.id === selected);
  const canManage = manager.snapshot.connected && manager.snapshot.canManage;
  useEffect(() => { if (selected && !contributions.some((entry) => entry.id === selected)) setSelected(null); }, [selected, contributions]);
  const notify = (message, tone = 'info') => onNotifyToast?.(message, tone);
  const run = async (work, success) => {
    if (operation.current) return;
    const controller = new AbortController(); operation.current = controller; setBusy(true);
    try { await work(controller.signal); if (!controller.signal.aborted && success) notify(success, 'success'); }
    catch (error) { if (!controller.signal.aborted) {
      const diagnostic = error?.code?.startsWith('PLUGIN_PACKAGE_') || error?.code?.startsWith('PLUGIN_GITHUB_')
        ? pluginPackageDiagnostic(error) : pluginManagerDiagnostic(error);
      notify(`${diagnostic.code}: ${diagnostic.error}`, 'error');
    } }
    finally { if (operation.current === controller) { operation.current = null; setBusy(false); } }
  };
  useEffect(() => {
    if (!open) { operation.current?.abort(); return undefined; }
    if (embedded) return () => { operation.current?.abort(); };
    const previous = returnFocusRef?.current ?? document.activeElement;
    const frame = body.current?.closest('.bb-modal-frame');
    const elements = () => [...(frame?.querySelectorAll('button:not([disabled]), input:not([disabled]), [tabindex="0"]') ?? [])]
      .filter((element) => element.getClientRects().length);
    frame?.querySelector('.bb-modal-close-btn')?.focus();
    const trap = (event) => {
      if (event.key !== 'Tab') return;
      const focusable = elements(); const first = focusable[0]; const last = focusable.at(-1);
      if (event.shiftKey && (document.activeElement === first || !frame?.contains(document.activeElement))) { event.preventDefault(); last?.focus(); }
      else if (!event.shiftKey && (document.activeElement === last || !frame?.contains(document.activeElement))) { event.preventDefault(); first?.focus(); }
    };
    frame?.addEventListener('keydown', trap);
    return () => { frame?.removeEventListener('keydown', trap); operation.current?.abort(); if (previous?.isConnected) previous.focus(); };
  }, [open, returnFocusRef, embedded]);
  const back = () => { setSelected(null); setReview(null); setResolution(null); setRemove(null); };
  const setCandidate = (candidate) => { setResolution(null); setReview(candidate);
    setSelected(null);
    setGrants(defaultPluginInstallPermissions(candidate)); setAccepted(false); };
  const github = async (source, id, signal) => {
    const result = await resolveGithubPluginPackage(source, id, signal);
    if (signal.aborted) return;
    if (result.resolution.assets.length === 1) {
      const candidate = await reviewGithubPluginPackage(result.resolution.token, result.resolution.assets[0].id, signal);
      if (!signal.aborted) setCandidate(candidate.review);
    } else setResolution(result.resolution);
  };
  const lifecycle = async (action, entry, draft) => {
    if (action === 'enable' && entry.runtime === 'document') { onOpenSettings(entry, true); return; }
    try { return await manager.actions[action](entry.id, entry.registrationId, draft); }
    catch (error) { const diagnostic = manager.actions.getSnapshot().entries.find((value) => value.id === entry.id)?.diagnostic;
      if (diagnostic) throw Object.assign(new Error(diagnostic.error), { code: diagnostic.code }); throw error; }
  };
  const close = () => { operation.current?.abort(); back(); onClose(); };
  const statusHelp = manager.packageDiagnostic || manager.policyStatus.diagnostic || manager.hostStatus?.state === 'blocked';
  const Container = embedded ? 'section' : Modal;
  const containerProps = embedded ? { 'aria-label': 'Manage plugins' } : { open, onClose: close, title: 'Manage plugins', icon: 'puzzle', width: 680 };
  const help = <PluginHelp label="About extension management">{statusHelp
      ? 'Management could not be refreshed. Reconnect before enabling or changing extensions.'
      : !canManage ? 'Installation and plugin management are available only on the host PC. Paired clients can view installed packages.'
        : 'Install a ready ZIP or public GitHub release, enable, disable or remove plugins. Open settings from the Plugins page. Installation never builds source or enables code automatically. Document panels can navigate and block the renderer: install only code you trust.'}</PluginHelp>;
  return <Container {...containerProps}
    className="bb-plugin-manager-modal"
    {...(!embedded ? { bodyClassName: 'bb-plugin-manager-modal__body', headerActions: help } : {})}>
    {embedded && <div className="bb-plugins-manager-help">{help}</div>}
    <div ref={body} className="bb-plugin-manager" aria-busy={busy}>
      {busy && <div className="bb-plugin-manager__toolbar"><Button size="sm" variant="b2" onClick={() => operation.current?.abort()}>Cancel operation</Button></div>}
      {(selected || review || resolution || remove) && <div className="bb-plugin-manager__toolbar">
        <Button size="sm" variant="b2" icon={<Icon name="arrowLeft" size={16} />} disabled={busy} onClick={back}>Back to extensions</Button>
      </div>}
      {review ? <>
        <SettingsGroup title={review.installedVersion ? 'Review update' : 'Review installation'} icon="puzzle">
          <SettingsCard title={review.manifest.name} description={`${review.installedVersion ? `${review.installedVersion} → ` : ''}${review.manifest.version}`}
            tooltip={<PluginHelp label="About this package">{review.manifest.description || review.manifest.id} · {review.origin.type === 'github' ? review.origin.repository : 'Local ZIP'} · SHA-256 {review.digest}. Source and checksum do not establish author trust.</PluginHelp>} />
        </SettingsGroup>
        <SettingsGroup title="Permissions" icon="shield" actions={<PluginHelp label="About installation permissions">Supported required and optional permissions are preselected for review; you can change them. Nothing is granted until you confirm installation. Document-mode risks require separate explicit acceptance. Updates always stop old code and remain disabled. Data schema {review.previousDataVersion} → {review.dataVersion}; the complete previous package and data are backed up atomically.</PluginHelp>}>
          {[...review.manifest.permissions.required, ...review.manifest.permissions.optional].map((capability) => {
            const supported = PLUGIN_PACKAGE_RUNTIME_CAPABILITIES[review.runtime].includes(capability);
            return <SettingsCard key={capability} title={capability}
              badge={review.installedVersion && review.newPermissions.includes(capability) ? <Badge size="xs">New</Badge> : null}
              tooltip={<PluginHelp label={`About ${capability}`}>{permissions.find((permission) => permission.id === capability)?.description} {review.manifest.permissions.required.includes(capability) ? 'Required.' : 'Optional.'} {!supported && 'Not available in this package runtime.'}</PluginHelp>}
              control={<Checkbox aria-label={`${capability} permission`} checked={grants.includes(capability)} disabled={busy || !supported}
                onChange={(checked) => setGrants((previous) => checked ? [...previous, capability] : previous.filter((value) => value !== capability))} />} />;
          })}
          {review.runtime === 'document' && <SettingsCard title="Accept document-mode risks"
            tooltip={<PluginHelp label="Document-mode risks">The isolated panel cannot access host DOM or storage directly, but can navigate its iframe and send a request before detection, or block the shared renderer. This is not worker-grade isolation. Do not grant sensitive context to untrusted code.</PluginHelp>}
            control={<Checkbox aria-label="Accept document-mode risks" checked={accepted} disabled={busy} onChange={setAccepted} />} />}
        </SettingsGroup>
        <div className="bb-plugin-manager__actions">
          <Button disabled={busy || !canManage || review.runtime === 'document' && !accepted
            || review.manifest.permissions.required.some((capability) => !grants.includes(capability))}
            onClick={() => run(async (signal) => { const entry = contributions.find((value) => value.id === review.manifest.id);
              if (entry) await manager.actions.disable(entry.id, entry.registrationId);
              await commitPluginPackage(review, grants, accepted, signal); await manager.reconnect(); back(); }, 'Extension installed; ready to enable.')}>{review.installedVersion ? 'Install update' : 'Install extension'}</Button>
        </div>
      </> : resolution ? <SettingsGroup title="Choose release asset" icon="download">
        {resolution.assets.map((asset) => <SettingsCard key={asset.id} title={asset.name} description={`${Math.ceil(asset.size / 1024)} KB`}
          control={<Button size="sm" disabled={busy || !canManage} onClick={() => run(async (signal) => {
            const candidate = await reviewGithubPluginPackage(resolution.token, asset.id, signal); if (!signal.aborted) setCandidate(candidate.review);
          })}>Review package</Button>} />)}
      </SettingsGroup> : remove ? <SettingsGroup title={`Remove ${remove.manifest.name}`} icon="trash">
        <SettingsCard title="Keep extension data" tooltip={<PluginHelp label="About removing extension data">Only this extension's global data namespace is affected. Recovery backups are retained even when live data is deleted; removal is not secure erasure. Other extensions and library data remain untouched.</PluginHelp>}
          control={<Checkbox aria-label="Keep extension data" checked={retain} disabled={busy} onChange={setRetain} />} />
        <div className="bb-plugin-manager__actions">
          <Button disabled={busy || !canManage} onClick={() => run(async (signal) => { const entry = contributions.find((value) => value.id === remove.id);
            if (entry) await manager.actions.disable(entry.id, entry.registrationId);
            await removePluginPackage(remove, retain ? 'retain' : 'delete', signal); await manager.reconnect(); back(); }, 'Extension removed.')}>Remove extension</Button>
        </div>
      </SettingsGroup> : item ? <SettingsGroup title={item.name} icon="puzzle" actions={<PluginHelp label="About this extension">{item.diagnostic ? `${item.diagnostic.code}: ${item.diagnostic.error}` : 'Permissions are saved at installation. Open settings from the Plugins page.'}</PluginHelp>}>
        <SettingsCard title="State" description={<span aria-label="Plugin lifecycle state">{item.operation || item.state}</span>}
          control={<Button size="sm" disabled={busy || !canManage || Boolean(item.operation) || item.blocked || item.recoveryRequired || manager.snapshot.safeMode && item.state !== 'active'}
            onClick={() => run(() => lifecycle(item.state === 'active' ? 'disable' : 'enable', item))}>{item.state === 'active' ? 'Disable plugin' : 'Enable plugin'}</Button>} />
        {packageItem && <SettingsCard title="Remove plugin" control={<Button size="sm" variant="b2" disabled={busy || !canManage || Boolean(item.operation) || item.blocked}
          onClick={() => { setRemove(packageItem); setRetain(true); }}>Remove</Button>} />}
        {packageItem?.manifest.connections?.length > 0 && <PluginConnectorSettings key={packageItem.digest} pack={packageItem}
          disabled={busy || !canManage || manager.snapshot.safeMode} />}
      </SettingsGroup> : <>
        <SettingsGroup title="Install plugin" icon="download" actions={<PluginHelp label="About extension installation">Paste a public GitHub repository, release or ZIP asset link, or choose a local self-contained ZIP (maximum 2 MiB). No npm scripts or repository builds are executed. Multiple ready release assets require selection.</PluginHelp>}>
          <form className="bb-plugin-manager__install" onSubmit={(event) => { event.preventDefault(); void run((signal) => github(url.trim(), null, signal)); }}>
            <Input label="GitHub repository or release" aria-label="GitHub extension link" placeholder="https://github.com/author/plugin" value={url} disabled={busy || !canManage} onChange={(event) => setUrl(event.target.value)} />
            <Button type="submit" disabled={busy || !canManage || !url.trim()}>Review</Button>
          </form>
          <SettingsCard title="From this device" description="Plugin ZIP up to 2 MiB" wrapNarrow
            control={<Button emphasis="outlined" icon={<Icon name="upload" size={16} />} disabled={busy || !canManage} onClick={() => fileInput.current?.click()}>Local ZIP</Button>} />
          <input ref={fileInput} type="file" accept=".zip,application/zip" hidden onChange={(event) => {
            const file = event.target.files?.[0]; event.target.value = ''; if (!file) return;
            void run(async (signal) => { const archive = await readArchive(file); signal.throwIfAborted();
              const candidate = await reviewLocalPluginPackage(archive, signal); if (!signal.aborted) setCandidate(candidate.review); });
          }} />
        </SettingsGroup>
        <PluginManagerPanel contributions={contributions.filter((entry) => `${entry.name} ${entry.id}`.toLowerCase().includes(search.trim().toLowerCase()))}
          filtering={Boolean(search.trim())}
          toolbar={<div className="bb-plugin-manager__search">
            <SearchInput aria-label="Search plugins" value={search} onChange={setSearch} onClear={() => setSearch('')} placeholder="Search by name or ID" />
            <Button variant="b2" icon={<Icon name="refresh" size={18} />} aria-label={manager.snapshot.connected ? 'Refresh' : 'Reconnect plugin manager'}
              disabled={busy} onClick={() => run(() => manager.reconnect(), 'Extensions refreshed.')}>{!manager.snapshot.connected && 'Reconnect'}</Button>
          </div>}
          snapshot={manager.snapshot} policyStatus={manager.policyStatus} hostStatus={manager.hostStatus}
          onOpen={(entry) => setSelected(entry.id)} onToggle={(entry, enabled) => run(() => lifecycle(enabled ? 'enable' : 'disable', entry))} />
        {installed.filter((entry) => !entry.manifest && entry.retained).map((entry) => <SettingsGroup key={entry.id}>
          <SettingsCard title={entry.id} description="Retained data" />
        </SettingsGroup>)}
      </>}
    </div>
  </Container>;
}
