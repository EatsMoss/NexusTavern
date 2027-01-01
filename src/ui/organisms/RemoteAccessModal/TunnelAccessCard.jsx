import React from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { ProgressIndicator } from '../../atoms/ProgressIndicator/ProgressIndicator.jsx';
import { Dropdown } from '../../molecules/Dropdown/Dropdown.jsx';

export function TunnelAccessCard({
  tunnel,
  tunnelActive,
  tunnelBusy,
  tunnelQrSvg,
  tunnelPublicUrl,
  tunnelPairingUrl,
  tunnelProvider = 'serveo',
  onChangeTunnelProvider,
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
  const activeEngineLabel =
    tunnel?.provider === 'cloudflare'
      ? 'Cloudflare'
      : tunnel?.provider === 'lhr'
        ? 'localhost.run'
        : 'Serveo';
  const startingHint =
    tunnel?.statusMessage ||
    (tunnelProvider === 'cloudflare'
      ? 'Registering Cloudflare Edge connection...'
      : tunnelProvider === 'lhr'
        ? 'Negotiating SSH tunnel via localhost.run...'
        : 'Negotiating high-speed Serveo SSH tunnel...');

  return (
    <div className="bb-remote-modal__card">
      {tunnelBusy && (
        <ProgressIndicator
          variant="linear"
          size="sm"
          overlay="top"
          ariaLabel="Connecting internet tunnel..."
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
            <span className="bb-remote-modal__qr-caption">{startingHint}</span>
          </>
        ) : (
          <>
            <Icon name="globe" size={32} />
            <span className="bb-remote-modal__qr-caption">
              Start the tunnel to generate a private pairing QR code
            </span>
          </>
        )}
      </div>

      <div className="bb-remote-modal__details">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="bb-remote-modal__status-row">
            <span className="bb-remote-modal__title">Internet Tunnel</span>
            <Badge
              variant={tunnelActive ? 'tonal' : 'outlined'}
              icon="globe"
            >
              {tunnelActive
                ? `Online · ${activeEngineLabel}`
                : tunnel?.status === 'reconnecting'
                  ? 'Reconnecting...'
                  : 'Stopped'}
            </Badge>
          </div>
          <p className="bb-remote-modal__desc">
            Connect your paired phone from mobile data or external networks using the public
            tunnel endpoint.
          </p>
        </div>

        {!tunnelActive && isHostPc && onChangeTunnelProvider && (
          <div className="bb-remote-modal__controls-grid">
            <Dropdown
              label="Tunnel Transport"
              options={[
                {
                  value: 'serveo',
                  label: 'Serveo Fast SSH (Unthrottled · Recommended)',
                },
                {
                  value: 'cloudflare',
                  label: 'Cloudflare Quick Tunnel (HTTP/2 · Port 7844)',
                },
                {
                  value: 'lhr',
                  label: 'localhost.run SSH (Fallback · Throttled ~30 KB/s)',
                },
              ]}
              value={tunnelProvider}
              onChange={onChangeTunnelProvider}
            />
          </div>
        )}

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
            <Tooltip content={tunnelPublicUrl} mono>
              <code className="bb-remote-modal__url-text">
                {tunnelPublicUrl}
              </code>
            </Tooltip>
            <div className="bb-remote-modal__url-actions">
              <Button
                variant="b1"
                size="sm"
                emphasis="filled"
                icon="copy"
                title="Copy pairing link"
                onClick={() => onCopy(tunnelPairingUrl, 'private tunnel pairing link')}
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
              onClick={() => onToggleTunnel(false, targetPort, tunnelProvider)}
            >
              {tunnelActive ? 'Stop Tunnel' : 'Start Tunnel'}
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
