import assert from 'node:assert/strict';
import { createCipheriv, createDecipheriv, randomBytes, webcrypto } from 'node:crypto';
import { test } from 'node:test';

// Synthetic keys only: this test never imports server stores or touches project data.
const masterKey = 'a1'.repeat(32);
const authId = 'b2'.repeat(32);
let importId = 0;

async function withClient(origin, options, run) {
  const previousWindow = globalThis.window;
  const previousFetch = globalThis.fetch;
  const location = new URL(origin);
  const store = new Map([
    ['bb_e2ee_master_key', masterKey],
    ['bb_e2ee_auth_id', authId],
  ]);
  if (options.authOnly) store.delete('bb_e2ee_master_key');
  if (options.unpaired) store.clear();
  globalThis.window = {
    location,
    isSecureContext: location.protocol === 'https:' || location.hostname === 'localhost',
    crypto: options.crypto ?? (location.protocol === 'https:' ? webcrypto : {}),
    localStorage: {
      getItem: (key) => store.get(key) ?? null,
      setItem: (key, value) => store.set(key, String(value)),
      removeItem: (key) => store.delete(key),
    },
    history: { replaceState: () => {} },
  };
  const calls = [];
  globalThis.fetch = async (url, request) => {
    calls.push({ url, request });
    return options.fetch?.(url, request) ?? Response.json({ ok: true });
  };
  try {
    const client = await import(`../src/core/api/apiClient.js?security-test=${++importId}`);
    await run(client, calls);
  } finally {
    globalThis.window = previousWindow;
    globalThis.fetch = previousFetch;
  }
}

function encryptServerPayload(payload) {
  const iv = randomBytes(12);
  const cipher = createCipheriv('aes-256-gcm', Buffer.from(masterKey, 'hex'), iv);
  const encrypted = Buffer.concat([cipher.update(JSON.stringify(payload), 'utf8'), cipher.final()]);
  return {
    e2ee: true,
    alg: 'AES-256-GCM',
    iv: iv.toString('base64'),
    data: Buffer.concat([encrypted, cipher.getAuthTag()]).toString('base64'),
  };
}

function decryptClientBody(body) {
  const envelope = JSON.parse(body);
  assert.equal(envelope.e2ee, true);
  const bytes = Buffer.from(envelope.data, 'base64');
  const decipher = createDecipheriv(
    'aes-256-gcm', Buffer.from(masterKey, 'hex'), Buffer.from(envelope.iv, 'base64'),
  );
  decipher.setAuthTag(bytes.subarray(-16));
  return JSON.parse(Buffer.concat([decipher.update(bytes.subarray(0, -16)), decipher.final()]).toString());
}

function sseResponse(frames, { onCancel } = {}) {
  return new Response(new ReadableStream({
    start(controller) {
      for (const frame of frames) controller.enqueue(new TextEncoder().encode(frame));
      if (!onCancel) controller.close();
    },
    cancel: onCancel,
  }), { headers: { 'Content-Type': 'text/event-stream' } });
}

test('localhost JSON and SSE retain direct access without pairing or Web Crypto', async () => {
  await withClient('http://localhost:8088', {
    unpaired: true,
    fetch: (url) => url.endsWith('/stream')
      ? sseResponse(['data: {"type":"done"}\n\ndata: [DONE]\n\n'])
      : Response.json({ ok: true }),
  }, async (client, calls) => {
    assert.deepEqual(await client.apiFetchJson('/api/echo', { body: { message: 'Local' } }), { ok: true });
    const events = [];
    await client.apiFetchSse('/api/stream', { body: { message: 'Local' }, onEvent: (evt) => events.push(evt) });
    assert.deepEqual(events, [{ type: 'done' }]);
    for (const { request } of calls) {
      assert.equal(new Headers(request.headers).has('X-BB-Auth'), false);
      assert.equal(new Headers(request.headers).has('X-BB-E2EE'), false);
      assert.deepEqual(JSON.parse(request.body), { message: 'Local' });
    }
  });
});

test('paired private HTTP LAN retains token-authenticated plaintext JSON and SSE', async () => {
  for (const host of ['10.0.0.2', '172.16.0.2', '192.168.1.42', '[fd12::42]']) {
    await withClient(`http://${host}:8088`, {
      fetch: (url) => url.endsWith('/stream')
        ? sseResponse(['data: {"type":"done"}\n\n'])
        : Response.json({ ok: true }),
    }, async (client, calls) => {
      assert.deepEqual(await client.apiFetchJson('/api/echo', { body: { message: 'LAN' } }), { ok: true });
      await client.apiFetchSse('/api/stream', { body: { message: 'LAN' } });
      for (const { request } of calls) {
        const headers = new Headers(request.headers);
        assert.equal(headers.get('X-BB-Auth'), authId);
        assert.equal(headers.has('X-BB-E2EE'), false);
        assert.deepEqual(JSON.parse(request.body), { message: 'LAN' });
      }
    });
  }
});

test('external requests fail before fetch when E2EE cannot be used', async () => {
  for (const [origin, options] of [
    ['https://active-tunnel.example', { crypto: {} }],
    ['https://active-tunnel.example', { authOnly: true }],
    ['https://active-tunnel.example', { unpaired: true }],
    ['http://active-tunnel.example', {}],
    ['http://172.32.0.2:8088', {}],
    ['http://192.168.1.42.evil.example:8088', {}],
  ]) {
    await withClient(origin, options, async (client, calls) => {
      for (const send of [client.apiFetchJson, client.apiFetchSse]) {
        await assert.rejects(send('/api/echo', { body: { message: 'Do not send' } }),
          (err) => ['E2EE_UNAVAILABLE', 'PAIRING_REQUIRED'].includes(err.code));
      }
      assert.equal(calls.length, 0);
    });
  }
});

test('remote JSON and SSE requests encrypt bodies and prevent redirect/referrer leakage', async () => {
  await withClient('https://active-tunnel.example', {
    fetch: (url) => url.endsWith('/stream')
      ? sseResponse([`data: ${JSON.stringify(encryptServerPayload({ type: 'done' }))}\n\n`])
      : Response.json(encryptServerPayload({ ok: true })),
  }, async (client, calls) => {
    assert.deepEqual(await client.apiFetchJson('/api/echo', {
      body: JSON.stringify({ message: 'Secret' }), redirect: 'follow', referrerPolicy: 'unsafe-url',
      headers: new Headers({ 'x-bb-auth': 'wrong', 'content-type': 'text/plain', 'x-custom': 'retained' }),
    }), { ok: true });
    const events = [];
    await client.apiFetchSse('/api/stream', {
      body: JSON.stringify({ message: 'Secret' }), onEvent: (evt) => events.push(evt),
    });
    assert.deepEqual(events, [{ type: 'done' }]);
    for (const { request } of calls) {
      const headers = new Headers(request.headers);
      assert.equal(headers.get('X-BB-Auth'), authId);
      assert.equal(headers.get('X-BB-E2EE'), '1');
      assert.equal(headers.get('Content-Type'), 'application/json');
      assert.equal(request.redirect, 'error');
      assert.equal(request.referrerPolicy, 'no-referrer');
      assert.deepEqual(decryptClientBody(request.body), { message: 'Secret' });
      assert.equal(request.body.includes('Secret'), false);
    }
    assert.equal(new Headers(calls[0].request.headers).get('X-Custom'), 'retained');
  });
});

test('encrypted JSON and SSE HTTP errors are decrypted before status handling', async () => {
  await withClient('https://active-tunnel.example', {
    fetch: () => Response.json(encryptServerPayload({ ok: false, error: 'Safe route failure' }), { status: 409 }),
  }, async (client) => {
    for (const send of [client.apiFetchJson, client.apiFetchSse]) {
      await assert.rejects(send('/api/error'), (err) => err.status === 409 && err.message === 'Safe route failure');
    }
  });
});

test('unencrypted remote HTTP errors expose only status, not unauthenticated error text', async () => {
  await withClient('https://active-tunnel.example', {
    fetch: () => Response.json({ error: 'Untrusted intermediary text' }, { status: 401 }),
  }, async (client) => {
    for (const send of [client.apiFetchJson, client.apiFetchSse]) {
      await assert.rejects(send('/api/error'), (err) => err.status === 401 && err.code === 'UNAUTHORIZED' && !err.message.includes('Untrusted'));
    }
  });
});

test('remote successful plaintext JSON and SSE are rejected instead of silently downgrading', async () => {
  await withClient('https://active-tunnel.example', {
    fetch: (url) => url.endsWith('/stream')
      ? sseResponse(['data: {"type":"done","text":"Unencrypted"}\n\n'])
      : Response.json({ private: 'Unencrypted' }),
  }, async (client) => {
    await assert.rejects(client.apiFetchJson('/api/echo'), { code: 'E2EE_RESPONSE_REQUIRED' });
    const events = [];
    await assert.rejects(client.apiFetchSse('/api/stream', { onEvent: (evt) => events.push(evt) }),
      { code: 'E2EE_RESPONSE_REQUIRED' });
    assert.deepEqual(events, []);
  });
});

test('tampered remote envelopes fail safely and preserve HTTP error status', async () => {
  const corrupted = encryptServerPayload({ error: 'Never trust corrupted data' });
  const bytes = Buffer.from(corrupted.data, 'base64');
  bytes[0] ^= 1;
  corrupted.data = bytes.toString('base64');
  await withClient('https://active-tunnel.example', {
    fetch: () => Response.json(corrupted, { status: 500 }),
  }, async (client) => {
    for (const send of [client.apiFetchJson, client.apiFetchSse]) {
      await assert.rejects(send('/api/error'), (err) => err.status === 500 && err.code === 'E2EE_DECRYPTION_FAILED');
    }
  });
});

test('string-body encryption failures never send the original JSON', async () => {
  const brokenCrypto = {
    getRandomValues: (bytes) => webcrypto.getRandomValues(bytes),
    subtle: {
      importKey: (...args) => webcrypto.subtle.importKey(...args),
      encrypt: async () => { throw new Error('Simulated crypto failure'); },
    },
  };
  await withClient('https://active-tunnel.example', { crypto: brokenCrypto }, async (client, calls) => {
    for (const send of [client.apiFetchJson, client.apiFetchSse]) {
      await assert.rejects(send('/api/echo', { body: '{"message":"Never send plaintext"}' }),
        { code: 'E2EE_ENCRYPTION_FAILED' });
    }
    assert.equal(calls.length, 0);
  });
});

test('unsupported non-JSON and multipart bodies are not sent under a remote E2EE claim', async () => {
  await withClient('https://active-tunnel.example', {}, async (client, calls) => {
    const form = new FormData();
    form.append('private', 'Not E2EE');
    for (const body of ['not JSON', form, new Blob(['Not E2EE']), new URLSearchParams('private=value')]) {
      for (const send of [client.apiFetchJson, client.apiFetchSse]) {
        await assert.rejects(send('/api/upload', { body }), { code: 'E2EE_UNSUPPORTED_BODY' });
      }
    }
    assert.equal(calls.length, 0);
  });
});

test('authenticated API helpers reject cross-origin targets without transmitting secrets', async () => {
  await withClient('https://active-tunnel.example', {}, async (client, calls) => {
    for (const url of ['https://evil.example/api/echo', '//evil.example/api/echo', '/\\evil.example/api/echo']) {
      for (const send of [client.apiFetchJson, client.apiFetchSse]) {
        await assert.rejects(send(url, { body: { message: 'Private' } }), { code: 'UNTRUSTED_API_URL' });
      }
    }
    assert.equal(calls.length, 0);
  });
});

test('malformed encrypted SSE frames reject and cancel the underlying reader', { timeout: 2000 }, async () => {
  let cancelled = false;
  await withClient('https://active-tunnel.example', {
    fetch: () => sseResponse(['data: not-json\n\n'], { onCancel: () => { cancelled = true; } }),
  }, async (client) => {
    await assert.rejects(client.apiFetchSse('/api/stream'), { code: 'E2EE_INVALID_RESPONSE' });
    assert.equal(cancelled, true);
  });
});

test('remote SSE requires the stream content type and tolerates encrypted frame chunking', async () => {
  await withClient('https://active-tunnel.example', {
    fetch: () => Response.json(encryptServerPayload({ ok: true })),
  }, async (client) => {
    await assert.rejects(client.apiFetchSse('/api/stream'), { code: 'E2EE_INVALID_RESPONSE' });
  });
  const wire = `: ping\n\ndata: ${JSON.stringify(encryptServerPayload({ type: 'delta', text: 'Secret' }))}\r\n\r\ndata: [DONE]\n\n`;
  await withClient('https://active-tunnel.example', {
    fetch: () => sseResponse([wire.slice(0, 27), wire.slice(27, 83), wire.slice(83)]),
  }, async (client) => {
    const events = [];
    await client.apiFetchSse('/api/stream', { onEvent: (evt) => events.push(evt) });
    assert.deepEqual(events, [{ type: 'delta', text: 'Secret' }]);
  });
});

test('media auth is restricted to same-origin protected paths and stays before URL fragments', async () => {
  await withClient('https://active-tunnel.example', {}, async (client) => {
    for (const url of [
      'https://evil.example/avatar.png', '//evil.example/api/avatar.png', '/\\evil.example/api/avatar.png',
      'data:image/png;base64,AAAA', 'blob:https://active-tunnel.example/id', 'javascript:alert(1)',
      '/public/avatar.png', '/apiculture/avatar.png', '/user-data-other/avatar.png',
    ]) {
      assert.equal(client.getAuthorizedAssetUrl(url), url);
    }
    assert.equal(client.getAuthorizedAssetUrl('/api/avatar.png?size=chat#preview'),
      `/api/avatar.png?size=chat&auth=${authId}#preview`);
    assert.equal(client.getAuthorizedAssetUrl('/USER-DATA/avatar.png#preview'),
      `/USER-DATA/avatar.png?auth=${authId}#preview`);
    assert.equal(client.getAuthorizedAssetUrl('/api/avatar.png?auth=old'), `/api/avatar.png?auth=${authId}`);
    assert.equal(client.getAuthorizedAssetUrl('/api/avatar.png?note=auth=old'),
      `/api/avatar.png?note=auth=old&auth=${authId}`);
    assert.equal(client.getAuthorizedAssetUrl('https://active-tunnel.example/user-data/avatar.png'),
      `https://active-tunnel.example/user-data/avatar.png?auth=${authId}`);
  });
});