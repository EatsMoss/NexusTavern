import React, { useState, useEffect, useMemo } from 'react';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Switch } from '../../atoms/Switch/Switch.jsx';
import { ProgressIndicator } from '../../atoms/ProgressIndicator/ProgressIndicator.jsx';
import { ToggleGroup } from '../../molecules/ToggleGroup/ToggleGroup.jsx';
import { Modal } from '../Modal/Modal.jsx';
import { LanAccessCard } from './LanAccessCard.jsx';
import { TunnelAccessCard } from './TunnelAccessCard.jsx';
import './RemoteAccessModal.css';

async function copyTextSafe(text) {
  if (!text) return false;
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    await navigator.clipboard.writeText(text);
    return true;
  }
  if (typeof document === 'undefined') return false;
  const ta = document.createElement('textarea');
  ta.value = text;
  ta.style.position = 'fixed';
  ta.style.opacity = '0';
  document.body.appendChild(ta);
  ta.select();
  document.execCommand('copy');
  ta.remove();
  return true;
}

function resolveDefaultPortMode(serverStatus) {
  if (typeof window !== 'undefined') {
    const curPort = Number(window.location.port);
    if (curPort && curPort === Number(serverStatus?.clientPort)) {
      return 'dev';
    }
  }
  if (serverStatus && serverStatus.hasDistBuild === false) {
    return 'dev';
  }
  return 'server';
}

export function RemoteAccessModal({
  open = false,
  onClose,
  serverStatus = null,
  tunnelBusy = false,
  keyRotating = false,
  onToggleTunnel,
  onRotateKey,
  onRefreshStatus,
  autoOpenBrowser = true,
  onChangeAutoOpenBrowser,
  onNotify,
}) {
  const lanList = useMemo(
    () => (Array.isArray(serverStatus?.lanAddresses) ? serverStatus.lanAddresses : []),
    [serverStatus?.lanAddresses],
  );
  const tunnel = serverStatus?.tunnel || null;
  const tunnelActive = Boolean(tunnel?.active);
  const isHostPc = serverStatus ? Boolean(serverStatus.isLocalHost) : true;
  const serverPort = Number(serverStatus?.serverPort) || 8088;
  const clientPort = Number(serverStatus?.clientPort) || 5173;

  const isRunningOnDevPort =
    typeof window !== 'undefined' && Number(window.location.port) === clientPort;
  const showPortSelector = isRunningOnDevPort || serverStatus?.hasDistBuild === false;

  const [mode, setMode] = useState(() =>
    tunnelActive || lanList.length === 0 ? 'tunnel' : 'lan',
  );
  const [selectedAdapterIdx, setSelectedAdapterIdx] = useState(0);
  const [portMode, setPortMode] = useState(() => resolveDefaultPortMode(serverStatus));

  useEffect(() => {
    if (!open) return;
    setPortMode(resolveDefaultPortMode(serverStatus));
    if (tunnelActive || tunnel?.status === 'starting') {
      setMode('tunnel');
    } else if (lanList.length > 0) {
      setMode((prev) => prev || 'lan');
    }
  }, [open, tunnelActive, tunnel?.status, lanList.length, serverStatus]);

  const safeAdapterIdx =
    lanList.length > 0 ? Math.min(selectedAdapterIdx, lanList.length - 1) : 0;
  const activeLan = lanList[safeAdapterIdx] || null;
  const targetPort = portMode === 'dev' ? clientPort : serverPort;

  const lanBaseUrl = activeLan
    ? portMode === 'dev' ? activeLan.devUrl : activeLan.serverUrl
    : '';
  const lanPairingUrl = activeLan
    ? portMode === 'dev'
      ? activeLan.authorizedDevUrl || activeLan.devUrl
      : activeLan.authorizedServerUrl || activeLan.serverUrl
    : '';
  const lanQrSvg = activeLan
    ? portMode === 'dev' ? activeLan.devQrSvg : activeLan.serverQrSvg
    : null;

  const tunnelPublicUrl = tunnel?.publicUrl || tunnel?.url || '';
  const tunnelPairingUrl = tunnel?.authorizedUrl || tunnelPublicUrl;
  const tunnelQrSvg = tunnel?.qrSvg || null;

  const adapterOptions = useMemo(
    () =>
      lanList.map((item, idx) => ({
        value: String(idx),
        label: `${item.interface} (${item.address})`,
        meta: `:${targetPort}`,
      })),
    [lanList, targetPort],
  );

  const handleCopy = async (text, label) => {
    try {
      const ok = await copyTextSafe(text);
      if (ok) onNotify?.(`Copied ${label} to clipboard`, 'success');
    } catch {
      onNotify?.(`Failed to copy ${label}`, 'error');
    }
  };

  return (
    <Modal
      open={open}
      onClose={onClose}
      title="Remote Access & QR Pairing"
      subtitle="Connect smartphones or tablets over Local Wi-Fi or E2EE SSH Tunnel"
      icon="qr"
      width={620}
      footer={
        <>
          {onRefreshStatus && (
            <Button
              variant="b2"
              icon="refresh"
              disabled={tunnelBusy || keyRotating}
              onClick={onRefreshStatus}
            >
              Refresh
            </Button>
          )}
          <Button variant="b1" emphasis="filled" icon="check" onClick={onClose}>
            Done
          </Button>
        </>
      }
    >
      {serverStatus ? (
        <div className="bb-remote-modal">
          <div className="bb-remote-modal__mode-bar">
            <ToggleGroup
              size="sm"
              value={mode}
              onChange={setMode}
              className="bb-remote-modal__mode-toggle"
              options={[
                { value: 'lan', icon: 'plug', label: 'Local Wi-Fi (LAN)' },
                { value: 'tunnel', icon: 'globe', label: 'Internet Tunnel (E2EE)' },
              ]}
            />
          </div>

          {mode === 'lan' ? (
            <LanAccessCard
              activeLan={activeLan}
              lanList={lanList}
              adapterOptions={adapterOptions}
              safeAdapterIdx={safeAdapterIdx}
              onSelectAdapterIdx={setSelectedAdapterIdx}
              showPortSelector={showPortSelector}
              portMode={portMode}
              onChangePortMode={setPortMode}
              serverPort={serverPort}
              clientPort={clientPort}
              targetPort={targetPort}
              lanBaseUrl={lanBaseUrl}
              lanPairingUrl={lanPairingUrl}
              lanQrSvg={lanQrSvg}
              isHostPc={isHostPc}
              onCopy={handleCopy}
            />
          ) : (
            <TunnelAccessCard
              tunnel={tunnel}
              tunnelActive={tunnelActive}
              tunnelBusy={tunnelBusy}
              tunnelQrSvg={tunnelQrSvg}
              tunnelPublicUrl={tunnelPublicUrl}
              tunnelPairingUrl={tunnelPairingUrl}
              showPortSelector={showPortSelector}
              portMode={portMode}
              onChangePortMode={setPortMode}
              serverPort={serverPort}
              clientPort={clientPort}
              targetPort={targetPort}
              isHostPc={isHostPc}
              onToggleTunnel={onToggleTunnel}
              onCopy={handleCopy}
            />
          )}

          <div className="bb-remote-modal__settings">
            <div className="bb-remote-modal__settings-head">
              <span className="bb-remote-modal__settings-title">
                Connection &amp; Security Settings
              </span>
              <Badge variant="neutral" mono>
                Zero-Trust Vault
              </Badge>
            </div>

            {isHostPc && onRotateKey && (
              <div className="bb-remote-modal__key-row">
                <div className="bb-remote-modal__key-meta">
                  <span className="bb-remote-modal__key-label">Session Pairing Key</span>
                  <span className="bb-caption-text">
                    Rotating invalidates previously scanned QR codes across Wi-Fi and Tunnel.
                  </span>
                </div>
                <Button
                  variant="b2"
                  size="sm"
                  icon="key"
                  disabled={keyRotating || tunnelBusy}
                  onClick={onRotateKey}
                >
                  {keyRotating ? 'Rotating...' : 'Rotate Key'}
                </Button>
              </div>
            )}

            {typeof onChangeAutoOpenBrowser === 'function' && (
              <Switch
                checked={Boolean(autoOpenBrowser)}
                onChange={onChangeAutoOpenBrowser}
                label="Auto-Open Browser on Startup"
                description="Automatically launch your default browser when starting NexusTavern"
              />
            )}

            <div className="bb-remote-modal__meta-strip">
              <span>
                Host Server: <code>http://localhost:{serverPort}</code>
              </span>
              {serverStatus.storage && (
                <span>
                  Data Folders: <strong>{serverStatus.storage.readyDirectories}</strong> /{' '}
                  {serverStatus.storage.totalDirectories} ready
                </span>
              )}
            </div>
          </div>
        </div>
      ) : (
        <div style={{ display: 'flex', alignItems: 'center', gap: 10, padding: '12px 0' }}>
          <ProgressIndicator variant="circular" size="sm" ariaLabel="Connecting to server" />
          <span className="bb-caption-text">Connecting to NexusTavern Server...</span>
        </div>
      )}
    </Modal>
  );
}
