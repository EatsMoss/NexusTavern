import React, { useState, useRef } from 'react';
import {
  Badge,
  Button,
  SettingsGroup,
  SettingsCard,
  SettingsExpander,
  Modal,
  ProgressIndicator,
} from '@ui/index.js';

function downloadJsonFile(fileName, dataObj) {
  const blob = new Blob([JSON.stringify(dataObj, null, 2)], { type: 'application/json' });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = fileName;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

async function copyTextToClipboard(text) {
  if (navigator?.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return;
  }
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  ta.remove();
}

function resolvePreferredLanUrls(lanItem, serverStatus) {
  if (!lanItem) return { displayUrl: '', copyUrl: '' };
  const currentPort = typeof window !== 'undefined' ? String(window.location.port || '') : '';
  const isDev = currentPort && Number(currentPort) === Number(serverStatus?.clientPort);
  if (isDev && lanItem.devUrl) {
    return {
      displayUrl: lanItem.devUrl,
      copyUrl: lanItem.authorizedDevUrl || lanItem.devUrl,
    };
  }
  const displayUrl = lanItem.serverUrl || lanItem.devUrl || `http://${lanItem.address}:8088`;
  return {
    displayUrl,
    copyUrl: lanItem.authorizedServerUrl || displayUrl,
  };
}

export function SystemSection({
  customization,
  forceOpen = false,
  visibleKeys = null,
  onNotify,
  serverStatus = null,
  tunnelBusy = false,
  onToggleTunnelWithToast,
  onRefreshStatus,
  onOpenQrModal,
  onOpenWelcomeGuide,
}) {
  const {
    config,
    customPresets,
    updateConfig,
    handleImportBackup,
    resetAllSettingsToDefault,
  } = customization;

  const sys = config.system;
  const patchSys = (patch) => updateConfig({ system: patch });
  const show = (key) => !visibleKeys || visibleKeys.has(key);

  const [importingBackup, setImportingBackup] = useState(false);
  const [confirmResetAllOpen, setConfirmResetAllOpen] = useState(false);
  const backupInputRef = useRef(null);

  const tunnelActive = Boolean(serverStatus?.tunnel?.active);
  const isHostPc = serverStatus ? Boolean(serverStatus.isLocalHost) : true;
  const lanList = Array.isArray(serverStatus?.lanAddresses) ? serverStatus.lanAddresses : [];

  const handleCopyUrl = async (url, label = 'URL') => {
    if (!url) return;
    try {
      await copyTextToClipboard(url);
      onNotify?.(`Copied ${label} to clipboard`, 'success');
    } catch {
      onNotify?.(`Could not copy ${label}`, 'error');
    }
  };

  const handleExportWorkspaceBackup = () => {
    const stamp = new Date().toISOString().slice(0, 10);
    const payload = {
      schema: 'nexustavern-customization-backup',
      version: 1,
      exportedAt: new Date().toISOString(),
      config,
      customPresets: Array.isArray(customPresets) ? customPresets : [],
    };
    downloadJsonFile(`nexustavern-settings-backup-${stamp}.json`, payload);
    onNotify?.('Exported workspace settings & custom themes JSON', 'success');
  };

  const handleImportWorkspaceFile = async (e) => {
    const file = e.target.files?.[0];
    e.target.value = '';
    if (!file) return;
    setImportingBackup(true);
    try {
      const rawText = await file.text();
      const parsed = JSON.parse(rawText);
      await handleImportBackup(parsed);
    } catch (err) {
      onNotify?.(err.message || 'Invalid workspace backup JSON file', 'error');
    } finally {
      setImportingBackup(false);
    }
  };

  return (
    <>
      {show('system-network') && (
        <>
          <SettingsGroup title="Remote Pairing & Encrypted Tunnel" icon="wifi">
            {onOpenQrModal && (
              <SettingsCard
                icon="qr"
                title="QR Pairing & Remote Access Hub"
                description="Scan a QR code to pair smartphones over local Wi-Fi or encrypted SSH tunnel"
                control={
                  <Button variant="b1" size="sm" emphasis="tonal" icon="qr" onClick={onOpenQrModal}>
                    QR &amp; Pairing
                  </Button>
                }
              />
            )}

            <SettingsExpander
              icon="lock"
              title="Mobile E2EE Internet Tunnel"
              description="AES-256-GCM zero-trust remote access via Cloudflare HTTP/2 or SSH fallback"
              defaultOpen
              forceOpen={forceOpen}
              paddedContent
              badge={
                <Badge
                  variant={tunnelActive ? 'tonal' : 'neutral'}
                  size="sm"
                  icon={tunnelActive ? 'chatLock' : 'globe'}
                >
                  {tunnelActive
                    ? `Active · ${
                        serverStatus?.tunnel?.provider === 'cloudflare'
                          ? 'Cloudflare'
                          : serverStatus?.tunnel?.provider === 'lhr'
                            ? 'localhost.run'
                            : 'Serveo'
                      }`
                    : 'Local Only'}
                </Badge>
              }
            >
              {tunnelBusy && (
                <ProgressIndicator
                  variant="linear"
                  size="sm"
                  ariaLabel="Updating encrypted mobile tunnel"
                />
              )}

              {tunnelActive && (serverStatus?.tunnel?.publicUrl || serverStatus?.tunnel?.url) && (
                <div className="bb-cust-net-row">
                  <div className="bb-cust-net-row__meta">
                    <span className="bb-cust-net-row__label">Public Tunnel Endpoint</span>
                    <code className="bb-cust-net-row__url">
                      {serverStatus.tunnel.publicUrl || serverStatus.tunnel.url}
                    </code>
                  </div>
                  <Button
                    variant="b2"
                    size="sm"
                    icon="copy"
                    onClick={() =>
                      handleCopyUrl(
                        serverStatus.tunnel.authorizedUrl ||
                          serverStatus.tunnel.publicUrl ||
                          serverStatus.tunnel.url,
                        'authorized tunnel link',
                      )
                    }
                  >
                    Copy
                  </Button>
                </div>
              )}

              <div className="bb-cust-toolbar">
                {isHostPc && onToggleTunnelWithToast && (
                  <Button
                    variant="b1"
                    size="sm"
                    emphasis="filled"
                    icon={tunnelActive ? 'stopCircle' : 'link'}
                    disabled={tunnelBusy}
                    onClick={() => onToggleTunnelWithToast(false)}
                  >
                    {tunnelActive ? 'Stop Tunnel' : 'Enable Mobile Tunnel'}
                  </Button>
                )}
                {isHostPc && tunnelActive && onToggleTunnelWithToast && (
                  <Button
                    variant="b2"
                    size="sm"
                    icon="key"
                    disabled={tunnelBusy}
                    onClick={() => onToggleTunnelWithToast(true)}
                  >
                    Rotate Key
                  </Button>
                )}
                {onRefreshStatus && (
                  <Button
                    variant="b2"
                    size="sm"
                    icon="refresh"
                    disabled={tunnelBusy}
                    onClick={onRefreshStatus}
                  >
                    Refresh
                  </Button>
                )}
              </div>

              {!isHostPc && (
                <span className="bb-caption-text">
                  Connected from a remote or LAN client — starting/stopping the SSH tunnel is
                  restricted to the host PC.
                </span>
              )}
            </SettingsExpander>

            <SettingsExpander
              icon="wifi"
              title="Host PC LAN Addresses"
              description="Private IPv4 endpoints for devices connected to the same router"
              defaultOpen={lanList.length > 0}
              forceOpen={forceOpen}
              paddedContent
              badge={
                <Badge variant="neutral" size="sm" mono>
                  {lanList.length} {lanList.length === 1 ? 'adapter' : 'adapters'}
                </Badge>
              }
            >
              {lanList.length > 0 ? (
                <div className="bb-cust-net-list">
                  {lanList.map((item) => {
                    const { displayUrl, copyUrl } = resolvePreferredLanUrls(item, serverStatus);
                    return (
                      <div key={`${item.interface}-${item.address}`} className="bb-cust-net-row">
                        <div className="bb-cust-net-row__meta">
                          <span className="bb-cust-net-row__label">{item.interface}</span>
                          <code className="bb-cust-net-row__url">{displayUrl}</code>
                        </div>
                        <Button
                          variant="b2"
                          size="sm"
                          icon="copy"
                          onClick={() => handleCopyUrl(copyUrl, 'authorized LAN link')}
                        >
                          Copy
                        </Button>
                      </div>
                    );
                  })}
                </div>
              ) : (
                <span className="bb-caption-text">
                  {serverStatus
                    ? 'No active private LAN IPv4 interfaces detected on the host.'
                    : 'Reading network status from NexusTavern Server...'}
                </span>
              )}
            </SettingsExpander>
          </SettingsGroup>

          <SettingsGroup title="Standalone Startup" icon="globe">
            <SettingsCard
              icon="globe"
              title="Auto-Open Browser on Startup"
              description="Automatically launch your default browser when starting NexusTavern in standalone mode"
              checked={Boolean(sys.autoOpenBrowser)}
              onToggle={(autoOpenBrowser) => patchSys({ autoOpenBrowser })}
            />
          </SettingsGroup>
        </>
      )}

      {show('system-performance') && (
        <SettingsGroup title="GPU & Motion Efficiency" icon="gauge">
          <SettingsCard
            icon="cpu"
            title="Low-GPU Mode"
            description="Disables the pearlescent shader, frosted backdrop-blur filters, and heavy compositing for higher FPS and lower battery drain"
            checked={Boolean(sys.lowGpu)}
            onToggle={(lowGpu) => patchSys({ lowGpu })}
          />
          <SettingsCard
            icon="eye"
            title="Reduced Motion"
            description="Disable non-essential UI animations and floating avatar motion"
            checked={Boolean(config.reducedMotion)}
            onToggle={(reducedMotion) => updateConfig({ reducedMotion })}
          />
        </SettingsGroup>
      )}

      {show('system-backup') && (
        <>
          <SettingsGroup title="Workspace Configuration Archive" icon="database">
            <SettingsCard
              icon="save"
              title="Export or Restore Settings JSON"
              description="Bundles customization.json and custom theme presets (cards, chats, and API keys stay untouched)"
              wrapNarrow
              control={
                <div className="bb-cust-toolbar">
                  <Button
                    variant="b1"
                    size="sm"
                    emphasis="filled"
                    icon="fileExport"
                    onClick={handleExportWorkspaceBackup}
                  >
                    Export Backup
                  </Button>
                  <Button
                    variant="b2"
                    size="sm"
                    icon="fileImport"
                    disabled={importingBackup}
                    onClick={() => backupInputRef.current?.click()}
                  >
                    {importingBackup ? 'Importing...' : 'Import Backup'}
                  </Button>
                  <input
                    ref={backupInputRef}
                    type="file"
                    accept=".json,application/json"
                    hidden
                    onChange={handleImportWorkspaceFile}
                  />
                </div>
              }
            />

            {serverStatus?.storage && (
              <SettingsCard
                icon="folder"
                title="SillyTavern-Compatible Data Directories"
                description="Verified local user-data folders on disk"
                badge={
                  <Badge variant="tonal" size="sm" mono>
                    {serverStatus.storage.readyDirectories}/{serverStatus.storage.totalDirectories} ready
                  </Badge>
                }
              />
            )}
          </SettingsGroup>

          <SettingsGroup title="Onboarding & Factory Defaults" icon="refresh">
            {onOpenWelcomeGuide && (
              <SettingsCard
                icon="bookOpen"
                title="Welcome & Migration Guide"
                description="Reopen the interactive onboarding & SillyTavern import assistant"
                control={
                  <Button variant="b2" size="sm" icon="bookOpen" onClick={onOpenWelcomeGuide}>
                    Open Guide
                  </Button>
                }
              />
            )}

            <SettingsCard
              icon="refresh"
              title="Reset All Workspace Settings"
              description="Restore Appearance, Chat & AI, and System options to factory baseline"
              control={
                <Button
                  variant="b2"
                  size="sm"
                  icon="refresh"
                  onClick={() => setConfirmResetAllOpen(true)}
                >
                  Reset All
                </Button>
              }
            />
          </SettingsGroup>
        </>
      )}

      <Modal
        open={confirmResetAllOpen}
        onClose={() => setConfirmResetAllOpen(false)}
        title="Reset All Workspace Settings?"
        subtitle="Restores Appearance, Chat & AI, and System options to factory defaults."
        icon="refresh"
        width={430}
        footer={
          <div style={{ display: 'flex', justifyContent: 'flex-end', gap: 8 }}>
            <Button variant="b2" onClick={() => setConfirmResetAllOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="b4"
              icon="refresh"
              onClick={() => {
                resetAllSettingsToDefault();
                setConfirmResetAllOpen(false);
              }}
            >
              Reset All Settings
            </Button>
          </div>
        }
      >
        <p className="bb-caption-text">
          Your saved custom theme presets, uploaded fonts, characters, chats, and API connections
          will not be deleted.
        </p>
      </Modal>
    </>
  );
}
