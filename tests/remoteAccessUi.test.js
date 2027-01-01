import assert from 'node:assert/strict';
import { after, before, test } from 'node:test';
import { fileURLToPath } from 'node:url';
import React from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { createServer } from 'vite';

const root = fileURLToPath(new URL('../', import.meta.url));
let server;
let LanAccessCard;
let TunnelAccessCard;
let RemoteAccessModal;
let SystemSection;

before(async () => {
  server = await createServer({
    configFile: false, root, appType: 'custom', logLevel: 'error',
    resolve: { alias: {
      '@core': fileURLToPath(new URL('../src/core', import.meta.url)),
      '@ui': fileURLToPath(new URL('../src/ui', import.meta.url)),
    } },
    plugins: [{
      name: 'remote-access-ssr-modal-fixture',
      enforce: 'pre',
      load(id) {
        if (id.replace(/\\/g, '/').endsWith('/src/ui/organisms/Modal/Modal.jsx')) {
          // Test the modal's actual content without a browser-only portal.
          return "import React from 'react'; export function Modal({ children }) { return React.createElement('section', null, children); }";
        }
        return null;
      },
    }],
    server: { middlewareMode: true, hmr: false, ws: false, watch: null },
    optimizeDeps: { noDiscovery: true, include: [] },
  });
  ({ LanAccessCard } = await server.ssrLoadModule('/src/ui/organisms/RemoteAccessModal/LanAccessCard.jsx'));
  ({ TunnelAccessCard } = await server.ssrLoadModule('/src/ui/organisms/RemoteAccessModal/TunnelAccessCard.jsx'));
  ({ RemoteAccessModal } = await server.ssrLoadModule('/src/ui/organisms/RemoteAccessModal/RemoteAccessModal.jsx'));
  ({ SystemSection } = await server.ssrLoadModule('/src/features/customization/sections/SystemSection.jsx'));
});

after(async () => { await server?.close(); });

const render = (Component, props = {}) => renderToStaticMarkup(React.createElement(Component, props));
const text = (markup) => markup.replace(/<[^>]*>/g, ' ').replace(/\s+/g, ' ');

test('LAN card keeps pairing instructions without warning banners or latency claims', () => {
  const content = text(render(LanAccessCard, { lanList: [], isHostPc: true }));
  assert.match(content, /Scan with your phone camera/);
  assert.doesNotMatch(content, /Trusted network only|unencrypted|zero-latency/);
});

test('active and stopped tunnel cards keep controls without warning banners or E2EE overclaims', () => {
  for (const active of [false, true]) {
    const content = text(render(TunnelAccessCard, {
      tunnelActive: active, tunnel: { provider: 'cloudflare' },
      isHostPc: true, onToggleTunnel: () => {},
    }));
    assert.match(content, /Connect your paired phone/);
    assert.ok(content.includes(active ? 'Stop Tunnel' : 'Start Tunnel'));
    assert.doesNotMatch(content, /Tunnel status does not|not application-layer E2EE|all API traffic|Online · Cloudflare · AES-256-GCM|Start Encrypted Tunnel/);
  }
});

test('remote modal has no protection notice while loading or showing host controls', () => {
  for (const serverStatus of [null, { isLocalHost: true, lanAddresses: [] }]) {
    const content = text(render(RemoteAccessModal, { open: true, serverStatus }));
    assert.doesNotMatch(content, /Keep pairing links and logs private|This browser:|Zero-Trust Vault/);
    assert.ok(content.includes(serverStatus ? 'Host Controls' : 'Connecting to NexusTavern Server'));
  }
});

test('system network settings keep tunnel controls without the removed notices', () => {
  const content = text(render(SystemSection, {
    customization: { config: { system: {}, chatAndAi: {} }, customPresets: [] },
    visibleKeys: new Set(['sys-network']),
    serverStatus: { isLocalHost: true, lanAddresses: [], tunnel: { active: false } },
  }));
  assert.match(content, /Mobile Internet Tunnel/);
  assert.doesNotMatch(content, /Keep pairing links and logs private|This browser:|zero-trust remote access|Mobile E2EE Internet Tunnel/);
});