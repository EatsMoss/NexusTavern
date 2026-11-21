import React from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { ProgressIndicator } from '../../atoms/ProgressIndicator/ProgressIndicator.jsx';
import { Dropdown } from '../../molecules/Dropdown/Dropdown.jsx';

export function TunnelAccessCard({
  tunnel,
  tunnelActive,
  tunnelBusy,
  tunnelQrSvg,
  tunnelPublicUrl,
  tunnelPairingUrl,
  showPortSelector,
  portMode,
  onChangePortMode,
  serverPort,
  clientPort,
  targetPort,
  isHostPc,
  onToggleTunnel,
  onCopy,
}) {
  return (
    <div className="bb-remote-modal__card">
      {tunnelBusy && (
        <ProgressIndicator
          variant="linear"
          size="sm"
          overlay="top"
          ariaLabel="Connecting encrypted SSH tunnel..."
        />
      )}

      <div
        className={`bb-remote-modal__qr-slot ${
          tunnelActive && tunnelQrSvg ? '' : 'is-placeholder'
        }`.trim()}
      >
        {tunnelActive && tunnelQrSvg ? (
          <div
            className="bb-remote-modal__qr-svg"
            dangerouslySetInnerHTML={{ __html: tunnelQrSvg }}
          />
        ) : tunnelBusy || tunnel?.status === 'starting' ? (
          <>
            <ProgressIndicator variant="circular" size="sm" ariaLabel="Starting tunnel" />
            <span className="bb-remote-modal__qr-caption">
              Negotiating SSH tunnel via localhost.run...
            </span>
          </>
        ) : (
          <>
            <Icon name="globe" size={32} />
            <span className="bb-remote-modal__qr-caption">
              Start the SSH tunnel to generate an encrypted public QR code
            </span>
          </>
        )}
      </div>

      <div className="bb-remote-modal__details">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="bb-remote-modal__status-row">
            <span className="bb-remote-modal__title">Encrypted SSH Tunnel</span>
            <Badge
              variant={tunnelActive ? 'tonal' : 'outlined'}
              icon={tunnelActive ? 'lock' : 'globe'}
            >
              {tunnelActive
                ? 'Online · AES-256-GCM'
                : tunnel?.status === 'reconnecting'
                  ? 'Reconnecting...'
                  : 'Stopped'}
            </Badge>
          </div>
          <p className="bb-remote-modal__desc">
            Connect from mobile data or external networks. The 256-bit key stays inside the optical
            QR <code>#hash</code> and all API traffic is encrypted end-to-end.
          </p>
        </div>

        {showPortSelector && !tunnelActive && isHostPc && (
          <div className="bb-remote-modal__controls-grid">
            <Dropdown
              label="Forward Local Port"
              options={[
                { value: 'server', label: `Standalone Server (:${serverPort})` },
                { value: 'dev', label: `Vite Dev Server (:${clientPort})` },
              ]}
              value={portMode}
              onChange={onChangePortMode}
            />
          </div>
        )}

        {tunnel?.error && !tunnelActive && (
          <div className="bb-remote-modal__error">{tunnel.error}</div>
        )}

        {tunnelActive && tunnelPublicUrl && (
          <div className="bb-remote-modal__url-box">
            <code className="bb-remote-modal__url-text" title={tunnelPublicUrl}>
              {tunnelPublicUrl}
            </code>
            <div className="bb-remote-modal__url-actions">
              <Button
                variant="b1"
                size="sm"
                emphasis="filled"
                icon="copy"
                title="Copy authorized E2EE pairing link with optical key"
                onClick={() => onCopy(tunnelPairingUrl, 'encrypted tunnel link')}
              >
                Copy Link
              </Button>
            </div>
          </div>
        )}

        {isHostPc && onToggleTunnel && (
          <div className="bb-remote-modal__actions-row">
            <Button
              variant={tunnelActive ? 'b4' : 'b1'}
              size="sm"
              emphasis={tunnelActive ? undefined : 'filled'}
              icon={tunnelActive ? 'stopCircle' : 'link'}
              disabled={tunnelBusy}
              onClick={() => onToggleTunnel(false, targetPort)}
            >
              {tunnelActive ? 'Stop Tunnel' : 'Start Encrypted Tunnel'}
            </Button>
          </div>
        )}

        {!isHostPc && (
          <span className="bb-caption-text">
            Connected from a remote device — tunnel start/stop is restricted to the host PC.
          </span>
        )}
      </div>
    </div>
  );
}
