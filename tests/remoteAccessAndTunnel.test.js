import { EventEmitter } from 'node:events';
import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  extractTunnelPublicUrl,
  normalizeTunnelProvider,
  buildPairingUrl,
  generateQrSvg,
} from '../server/services/tunnel.js';
import {
  createOrGetGenerationSession,
  pushGenerationEvent,
  finalizeGenerationSession,
  attachResponseToGenerationSession,
  abortGenerationByRequestId,
  cleanupGenerationSession,
} from '../server/services/generationSessionHub.js';
import {
  getMasterKeyHex,
  getDerivedAuthId,
  rotateMasterKey,
  isValidAuthToken,
  isLocalHostRequest,
  encryptJsonPayload,
  decryptJsonPayload,
} from '../server/utils/auth.js';
import {
  initMobileE2EEKeyFromUrl,
  getAuthorizedAssetUrl,
  encryptPayloadClient,
  decryptPayloadClient,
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

    const cfBanner =
      'INF |  https://swift-amber-falcon-99.trycloudflare.com                                  |';
    assert.equal(
      extractTunnelPublicUrl(cfBanner),
      'https://swift-amber-falcon-99.trycloudflare.com',
    );
    assert.equal(
      extractTunnelPublicUrl('INF Requesting new quick Tunnel on https://api.trycloudflare.com...'),
      null,
    );
    assert.equal(
      extractTunnelPublicUrl(
        'Forwarding HTTP traffic from https://c016b2bdff706a71-185-191-119-45.serveousercontent.com',
      ),
      'https://c016b2bdff706a71-185-191-119-45.serveousercontent.com',
    );
    assert.ok(
      buildPairingUrl('https://demo.serveousercontent.com/').startsWith(
        'https://demo.serveousercontent.com/?serveo-skip-browser-warning=true#bbkey=',
      ),
    );
    assert.equal(normalizeTunnelProvider('serveo'), 'serveo');
    assert.equal(normalizeTunnelProvider('cloudflare'), 'cloudflare');
    assert.equal(normalizeTunnelProvider('lhr'), 'lhr');
    assert.equal(normalizeTunnelProvider('localhost.run'), 'lhr');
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

  it('compresses large JSON payloads with Gzip inside AES-256-GCM E2EE envelopes in both directions', async () => {
    const keyHex = getMasterKeyHex();
    const largeCardsPayload = {
      ok: true,
      characters: Array.from({ length: 80 }, (_, idx) => ({
        id: `char_${idx}.png`,
        name: `Scenario Character #${idx}`,
        latestChatPreview: 'A long atmospheric roleplay paragraph repeated across many cards. '.repeat(3),
      })),
    };

    const rawEnvelope = encryptJsonPayload(largeCardsPayload, { allowCompression: false });
    const compressedEnvelope = encryptJsonPayload(largeCardsPayload, { allowCompression: true });

    assert.equal(rawEnvelope.enc, undefined);
    assert.equal(compressedEnvelope.enc, 'gzip');
    assert.ok(
      compressedEnvelope.data.length < rawEnvelope.data.length * 0.35,
      'Inner Gzip before AES-256-GCM must shrink repetitive JSON ciphertext by >65%',
    );

    const decodedOnClient = await decryptPayloadClient(compressedEnvelope, keyHex);
    assert.deepEqual(decodedOnClient, largeCardsPayload);

    const clientEnvelope = await encryptPayloadClient(largeCardsPayload, keyHex);
    assert.equal(clientEnvelope.enc, 'gzip');
    const decodedOnServer = decryptJsonPayload(clientEnvelope);
    assert.deepEqual(decodedOnServer, largeCardsPayload);
  });

  it('buffers SSE generation deltas across tunnel socket drops and replays exact cursor on resume', () => {
    const reqId = `test_gen_${Date.now()}`;
    const { session } = createOrGetGenerationSession(reqId, {
      orphanGraceMs: 5000,
      completedTtlMs: 5000,
    });

    const createMockReqRes = () => {
      const req = new EventEmitter();
      req.headers = {};
      const res = new EventEmitter();
      res.writableEnded = false;
      res.chunks = [];
      res.status = () => res;
      res.setHeader = () => {};
      res.flushHeaders = () => {};
      res.write = (str) => {
        res.chunks.push(str);
      };
      res.end = () => {
        res.writableEnded = true;
      };
      return { req, res };
    };

    try {
      const conn1 = createMockReqRes();
      attachResponseToGenerationSession(conn1.req, conn1.res, session, 0);

      pushGenerationEvent(session, { type: 'delta', textDelta: 'Hello ' });
      pushGenerationEvent(session, { type: 'delta', textDelta: 'world' });

      // Simulate Serveo 10-second proxy socket drop: must NOT abort upstream generation
      conn1.res.emit('close');
      assert.equal(session.abortCtrl.signal.aborted, false);

      // Server continues generating while phone reconnects
      pushGenerationEvent(session, { type: 'delta', textDelta: '!' });
      pushGenerationEvent(session, { type: 'done', text: 'Hello world!' });
      finalizeGenerationSession(session);

      // Phone resumes from afterSeq = 2 and receives only event #3 ('!') + #4 ('done') + [DONE]
      const conn2 = createMockReqRes();
      attachResponseToGenerationSession(conn2.req, conn2.res, session, 2);

      const resumedData = conn2.res.chunks
        .filter((c) => c.startsWith('data: ') && !c.includes('[DONE]'))
        .map((c) => JSON.parse(c.slice(6).trim()));

      assert.equal(resumedData.length, 2);
      assert.equal(resumedData[0].textDelta, '!');
      assert.equal(resumedData[0]._seq, 3);
      assert.equal(resumedData[1].type, 'done');
      assert.equal(resumedData[1]._seq, 4);
      assert.equal(conn2.res.writableEnded, true);

      // Explicit user stop must abort immediately
      const reqId2 = `${reqId}_stop`;
      const { session: s2 } = createOrGetGenerationSession(reqId2);
      assert.equal(abortGenerationByRequestId(reqId2), 1);
      assert.equal(s2.abortCtrl.signal.aborted, true);
      cleanupGenerationSession(reqId2);
    } finally {
      cleanupGenerationSession(reqId);
    }
  });
});
