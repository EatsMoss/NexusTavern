import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractTunnelPublicUrl,
  buildPairingUrl,
  generateQrSvg,
} from '../server/services/tunnel.js';
import {
  getMasterKeyHex,
  getDerivedAuthId,
  rotateMasterKey,
  isValidAuthToken,
  isLocalHostRequest,
} from '../server/utils/auth.js';
import {
  initMobileE2EEKeyFromUrl,
  getAuthorizedAssetUrl,
} from '../src/core/api/apiClient.js';

describe('remoteAccess & tunnel — localhost.run URL detection, QR pairing & Zero-Trust guard', () => {
  it('extracts both classic *.lhr.life and multi-label *.app.lhr.life URLs with ANSI stripping', () => {
    const modernOutput =
      '\x1B[32mc782b6c9aa67ab.app.lhr.life\x1B[0m tunneled with tls termination, https://c782b6c9aa67ab.app.lhr.life\r\n';
    assert.equal(
      extractTunnelPublicUrl(modernOutput),
      'https://c782b6c9aa67ab.app.lhr.life',
    );

    const classicOutput = 'tunneled at https://abc-123.lhr.life, open QR below';
    assert.equal(extractTunnelPublicUrl(classicOutput), 'https://abc-123.lhr.life');
    assert.equal(extractTunnelPublicUrl('Welcome to localhost.run!'), null);
  });

  it('builds optical #bbkey & #bbauth pairing URLs and generates high-contrast QR SVG', async () => {
    const pairingUrl = buildPairingUrl('https://demo123.app.lhr.life/');
    assert.ok(pairingUrl.startsWith('https://demo123.app.lhr.life/#bbkey='));
    assert.ok(pairingUrl.includes(`&bbauth=${getDerivedAuthId()}`));
    assert.ok(pairingUrl.includes(`#bbkey=${getMasterKeyHex()}`));

    const qrSvg = await generateQrSvg(pairingUrl);
    assert.ok(typeof qrSvg === 'string' && qrSvg.includes('<svg'));

    const oldAuthId = getDerivedAuthId();
    rotateMasterKey();
    assert.notEqual(getDerivedAuthId(), oldAuthId);
    assert.equal(isValidAuthToken(oldAuthId), false);
    assert.equal(isValidAuthToken(getDerivedAuthId()), true);
  });

  it('distinguishes host PC (direct & Vite loopback proxy) from LAN and Tunnel clients', () => {
    assert.equal(
      isLocalHostRequest({
        headers: { host: 'localhost:8088' },
        socket: { remoteAddress: '127.0.0.1' },
      }),
      true,
    );

    assert.equal(
      isLocalHostRequest({
        headers: {
          host: '127.0.0.1:8088',
          'x-forwarded-for': '::1',
          'x-forwarded-host': 'localhost:5173',
        },
        socket: { remoteAddress: '127.0.0.1' },
      }),
      true,
    );

    assert.equal(
      isLocalHostRequest({
        headers: {
          host: '127.0.0.1:8088',
          'x-forwarded-for': '192.168.1.50',
          'x-forwarded-host': '192.168.1.10:5173',
        },
        socket: { remoteAddress: '127.0.0.1' },
      }),
      false,
    );

    assert.equal(
      isLocalHostRequest({
        headers: { host: '192.168.1.10:8088' },
        socket: { remoteAddress: '::ffff:192.168.1.50' },
      }),
      false,
    );

    assert.equal(
      isLocalHostRequest({
        headers: { host: 'c782b6c9aa67ab.app.lhr.life' },
        socket: { remoteAddress: '127.0.0.1' },
      }),
      false,
    );
  });

  it('captures #bbkey & #bbauth on HTTP LAN (without WebCrypto) and authorizes asset URLs immediately', () => {
    const store = new Map();
    const prevWindow = globalThis.window;
    const keyHex = 'a'.repeat(64);
    const authHex = 'b'.repeat(64);

    try {
      globalThis.window = {
        location: {
          hostname: '192.168.1.42',
          pathname: '/',
          search: '',
          hash: `#bbkey=${keyHex}&bbauth=${authHex}`,
        },
        localStorage: {
          getItem: (k) => (store.has(k) ? store.get(k) : null),
          setItem: (k, v) => store.set(k, String(v)),
          removeItem: (k) => store.delete(k),
        },
        history: {
          replaceState: (_s, _t, nextUrl) => {
            globalThis.window.location.hash = '';
            globalThis.window.location.replacedUrl = nextUrl;
          },
        },
        crypto: {}, // simulate insecure HTTP LAN where crypto.subtle is undefined
      };

      const extractedKey = initMobileE2EEKeyFromUrl();
      assert.equal(extractedKey, keyHex);
      assert.equal(globalThis.window.location.hash, '');

      const assetUrl = getAuthorizedAssetUrl('/api/thumbnails/avatar/test.png?size=chat');
      assert.equal(
        assetUrl,
        `/api/thumbnails/avatar/test.png?size=chat&auth=${authHex}`,
      );
    } finally {
      globalThis.window = prevWindow;
    }
  });
});
