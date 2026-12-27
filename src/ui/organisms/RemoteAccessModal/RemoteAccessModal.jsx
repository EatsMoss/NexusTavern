import React, { useState, useEffect, useMemo } from 'react';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { ProgressIndicator } from '../../atoms/ProgressIndicator/ProgressIndicator.jsx';
import { ToggleGroup } from '../../molecules/ToggleGroup/ToggleGroup.jsx';
import { SettingsGroup, SettingsCard } from '../../molecules/SettingsCard/SettingsCard.jsx';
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

function resolveDefaultLanPortMode(serverStatus) {
  if (!serverStatus?.devLanEnabled) return 'server';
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
  const showPortSelector =
    Boolean(serverStatus?.devLanEnabled) &&
    (isRunningOnDevPort || serverStatus?.hasDistBuild === false);

  const [mode, setMode] = useState(() =>
    tunnelActive || lanList.length === 0 ? 'tunnel' : 'lan',
  );
  const [selectedAdapterIdx, setSelectedAdapterIdx] = useState(0);
  const [lanPortMode, setLanPortMode] = useState(() =>
    resolveDefaultLanPortMode(serverStatus),
  );
  const [tunnelProvider, setTunnelProvider] = useState(() =>
    serverStatus?.tunnel?.provider || 'serveo',
  );

  useEffect(() => {
    if (!open) return;
    setLanPortMode(resolveDefaultLanPortMode(serverStatus));
    if (tunnelActive && tunnel?.provider) {
      setTunnelProvider(tunnel.provider);
    }
    if (tunnelActive || tunnel?.status === 'starting') {
      setMode('tunnel');
    } else if (lanList.length > 0) {
      setMode((prev) => prev || 'lan');
    }
  }, [open, tunnelActive, tunnel?.status, tunnel?.provider, lanList.length, serverStatus]);

  const safeAdapterIdx =
    lanList.length > 0 ? Math.min(selectedAdapterIdx, lanList.length - 1) : 0;
  const activeLan = lanList[safeAdapterIdx] || null;
  const lanTargetPort = lanPortMode === 'dev' ? clientPort : serverPort;

  const lanBaseUrl = activeLan
    ? lanPortMode === 'dev' ? activeLan.devUrl : activeLan.serverUrl
    : '';
  const lanPairingUrl = activeLan
    ? lanPortMode === 'dev'
      ? activeLan.authorizedDevUrl || activeLan.devUrl
      : activeLan.authorizedServerUrl || activeLan.serverUrl
    : '';
  const lanQrSvg = activeLan
    ? lanPortMode === 'dev' ? activeLan.devQrSvg : activeLan.serverQrSvg
    : null;

  const tunnelPublicUrl = tunnel?.publicUrl || tunnel?.url || '';
  const tunnelPairingUrl = tunnel?.authorizedUrl || tunnelPublicUrl;
  const tunnelQrSvg = tunnel?.qrSvg || null;

  const adapterOptions = useMemo(
    () =>
      lanList.map((item, idx) => ({
        value: String(idx),
        label: `${item.interface} (${item.address})`,
        meta: `:${lanTargetPort}`,
      })),
    [lanList, lanTargetPort],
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
      subtitle="Pair smartphones or tablets over trusted LAN or an internet tunnel"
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
          <SettingsGroup
            title="Connection Transport & QR Pairing"
            icon="wifi"
            actions={
              <ToggleGroup
                size="sm"
                value={mode}
                onChange={setMode}
                className="bb-remote-modal__mode-toggle"
                options={[
                  { value: 'lan', icon: 'plug', label: 'Local Wi-Fi (LAN)' },
                  { value: 'tunnel', icon: 'globe', label: 'Internet Tunnel' },
                ]}
              />
            }
          >
            {mode === 'lan' ? (
              <LanAccessCard
                activeLan={activeLan}
                lanList={lanList}
                adapterOptions={adapterOptions}
                safeAdapterIdx={safeAdapterIdx}
                onSelectAdapterIdx={setSelectedAdapterIdx}
                showPortSelector={showPortSelector}
                portMode={lanPortMode}
                onChangePortMode={setLanPortMode}
                serverPort={serverPort}
                clientPort={clientPort}
                targetPort={lanTargetPort}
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
                tunnelProvider={tunnelProvider}
                onChangeTunnelProvider={setTunnelProvider}
                showPortSelector={false}
                portMode="server"
                onChangePortMode={() => {}}
                serverPort={serverPort}
                clientPort={clientPort}
                targetPort={serverPort}
                isHostPc={isHostPc}
                onToggleTunnel={onToggleTunnel}
                onCopy={handleCopy}
              />
            )}
          </SettingsGroup>

          <SettingsGroup
            title="Connection & Security Settings"
            icon="key"
            actions={
              <Badge variant="neutral" size="sm" mono>
                Host Controls
              </Badge>
            }
          >
            {isHostPc && onRotateKey && (
              <SettingsCard
                icon="key"
                title="Session Pairing Key"
                description="Rotating invalidates previously scanned QR codes across Wi-Fi and Tunnel"
                control={
                  <Button
                    variant="b1"
                    size="sm"
                    emphasis="tonal"
                    icon="key"
                    disabled={keyRotating || tunnelBusy}
                    onClick={onRotateKey}
                  >
                    {keyRotating ? 'Rotating...' : 'Rotate Key'}
                  </Button>
                }
              />
            )}

            <SettingsCard
              icon="plug"
              title="Host Server Telemetry"
              description={`Local server running at http://localhost:${serverPort}`}
              badge={
                serverStatus.storage ? (
                  <Badge counter variant="neutral" size="sm" mono>
                    {serverStatus.storage.readyDirectories}/{serverStatus.storage.totalDirectories} folders ready
                  </Badge>
                ) : null
              }
            />
          </SettingsGroup>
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
