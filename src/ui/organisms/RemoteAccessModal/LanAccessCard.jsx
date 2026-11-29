import React from 'react';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { Badge } from '../../atoms/Badge/Badge.jsx';
import { Button } from '../../atoms/Button/Button.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { Dropdown } from '../../molecules/Dropdown/Dropdown.jsx';

export function LanAccessCard({
  activeLan,
  lanList,
  adapterOptions,
  safeAdapterIdx,
  onSelectAdapterIdx,
  showPortSelector,
  portMode,
  onChangePortMode,
  serverPort,
  clientPort,
  targetPort,
  lanBaseUrl,
  lanPairingUrl,
  lanQrSvg,
  isHostPc,
  onCopy,
}) {
  return (
    <div className="bb-remote-modal__card">
      <div className={`bb-remote-modal__qr-slot ${lanQrSvg ? '' : 'is-placeholder'}`.trim()}>
        {lanQrSvg ? (
          <div
            className="bb-remote-modal__qr-svg"
            dangerouslySetInnerHTML={{ __html: lanQrSvg }}
          />
        ) : (
          <>
            <Icon name="qr" size={32} />
            <span className="bb-remote-modal__qr-caption">
              {isHostPc
                ? 'No active LAN IPv4 adapter found'
                : 'Open on Host PC to view pairing QR'}
            </span>
          </>
        )}
      </div>

      <div className="bb-remote-modal__details">
        <div style={{ display: 'flex', flexDirection: 'column', gap: 6 }}>
          <div className="bb-remote-modal__status-row">
            <span className="bb-remote-modal__title">Local Wi-Fi Direct Access</span>
            <Badge variant={activeLan ? 'tonal' : 'outlined'} icon="plug">
              {activeLan ? `Ready · Port ${targetPort}` : 'No Adapter'}
            </Badge>
          </div>
          <p className="bb-remote-modal__desc">
            Scan with your phone camera while connected to the same Wi-Fi router. Uses zero-latency
            local routing protected by a SHA-256 session token.
          </p>
        </div>

        {(lanList.length > 1 || showPortSelector) && (
          <div className="bb-remote-modal__controls-grid">
            {lanList.length > 1 && (
              <Dropdown
                label="Network Adapter"
                options={adapterOptions}
                value={String(safeAdapterIdx)}
                onChange={(val) => onSelectAdapterIdx(Number(val) || 0)}
              />
            )}
            {showPortSelector && (
              <Dropdown
                label="Target Port"
                options={[
                  { value: 'server', label: `Standalone Server (:${serverPort})` },
                  { value: 'dev', label: `Vite Dev Server (:${clientPort})` },
                ]}
                value={portMode}
                onChange={onChangePortMode}
              />
            )}
          </div>
        )}

        {lanBaseUrl && (
          <div className="bb-remote-modal__url-box">
            <Tooltip content={lanBaseUrl} mono>
              <code className="bb-remote-modal__url-text">
                {lanBaseUrl}
              </code>
            </Tooltip>
            <div className="bb-remote-modal__url-actions">
              <Button
                variant="b1"
                size="sm"
                emphasis="filled"
                icon="copy"
                title="Copy authorized pairing link with #bbkey token"
                onClick={() => onCopy(lanPairingUrl, 'Wi-Fi pairing link')}
              >
                Copy Link
              </Button>
            </div>
          </div>
        )}
      </div>
    </div>
  );
}
