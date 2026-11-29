const STORAGE_KEY = 'bb_e2ee_master_key';
const AUTH_STORAGE_KEY = 'bb_e2ee_auth_id';

let cachedAuthKeyHex = null;
let cachedAuthIdHex = null;
let cachedAuthIdPromise = null;

/**
 * Captures `#bbkey=<64-hex>&bbauth=<64-hex>` from URL hash on QR scan, saves in localStorage,
 * and immediately strips the hash from the address bar so it never leaks.
 */
export function initMobileE2EEKeyFromUrl() {
  if (typeof window === 'undefined') return null;

  const rawHash = window.location.hash || '';
  const rawSearch = window.location.search || '';
  let decodedSource = `${rawHash}&${rawSearch}`;
  try {
    decodedSource = `${decodeURIComponent(rawHash)}&${decodeURIComponent(rawSearch)}`;
  } catch {
    // keep raw string if malformed percent-encoding
  }

  const keyMatch = decodedSource.match(/bbkey=([a-fA-F0-9]{64})/);
  const authMatch = decodedSource.match(/bbauth=([a-fA-F0-9]{64})/);

  if (keyMatch || authMatch) {
    const keyHex = keyMatch ? keyMatch[1].toLowerCase() : null;
    const authHex = authMatch ? authMatch[1].toLowerCase() : null;
    try {
      if (keyHex) {
        window.localStorage.setItem(STORAGE_KEY, keyHex);
      }
      if (authHex) {
        window.localStorage.setItem(AUTH_STORAGE_KEY, authHex);
        cachedAuthIdHex = authHex;
        if (keyHex) cachedAuthKeyHex = keyHex;
      } else if (keyHex) {
        window.localStorage.removeItem(AUTH_STORAGE_KEY);
        cachedAuthIdHex = null;
      }
    } catch {
      // ignore storage errors
    }
    const strippedSearch = rawSearch
      .replace(/([?&])(?:bbkey|bbauth)=[a-fA-F0-9]{64}&?/gi, '$1')
      .replace(/[?&]$/, '');
    const cleanUrl = window.location.pathname + strippedSearch;
    window.history.replaceState(null, '', cleanUrl);
    if (keyHex) return keyHex;
  }

  try {
    if (!cachedAuthIdHex) {
      const storedAuth = window.localStorage.getItem(AUTH_STORAGE_KEY);
      if (storedAuth && /^[a-f0-9]{64}$/i.test(storedAuth)) {
        cachedAuthIdHex = storedAuth.toLowerCase();
      }
    }
    return window.localStorage.getItem(STORAGE_KEY);
  } catch {
    return null;
  }
}

export function getStoredMobileAuthId() {
  initMobileE2EEKeyFromUrl();
  return cachedAuthIdHex;
}

export function hasMobileE2EEKey() {
  return Boolean(initMobileE2EEKeyFromUrl() || cachedAuthIdHex);
}

function hexToBytes(hex) {
  const bytes = new Uint8Array(hex.length / 2);
  for (let i = 0; i < bytes.length; i += 1) {
    bytes[i] = parseInt(hex.substr(i * 2, 2), 16);
  }
  return bytes;
}

function bytesToHex(bytes) {
  return Array.from(bytes)
    .map((b) => b.toString(16).padStart(2, '0'))
    .join('');
}

function base64ToBytes(b64) {
  const decodeB64 = (typeof window !== 'undefined' && window.atob) || globalThis.atob;
  const binString = decodeB64(b64);
  const len = binString.length;
  const bytes = new Uint8Array(len);
  for (let i = 0; i < len; i += 1) {
    bytes[i] = binString.charCodeAt(i);
  }
  return bytes;
}

function bytesToBase64(bytes) {
  const encodeB64 = (typeof window !== 'undefined' && window.btoa) || globalThis.btoa;
  const chunkSize = 0x4000;
  let binString = '';
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const sub = bytes.subarray(i, i + chunkSize);
    binString += String.fromCharCode(...sub);
  }
  return encodeB64(binString);
}

const utf8Encoder = new TextEncoder();
const utf8Decoder = new TextDecoder('utf-8');

let cachedAesKeyHex = null;
let cachedAesKeyPromise = null;

function isLoopbackWindowHost() {
  if (typeof window === 'undefined') return true;
  const h = window.location.hostname;
  return h === 'localhost' || h === '127.0.0.1' || h === '[::1]' || h === '::1';
}

async function resolveClientAuthId(masterKeyHex) {
  const storedAuth = getStoredMobileAuthId();
  if (storedAuth) return storedAuth;
  if (!masterKeyHex || !window.crypto?.subtle) return null;

  if (cachedAuthKeyHex === masterKeyHex) {
    if (cachedAuthIdHex) return cachedAuthIdHex;
    if (cachedAuthIdPromise) return cachedAuthIdPromise;
  }

  cachedAuthKeyHex = masterKeyHex;
  cachedAuthIdHex = null;
  const targetKeyHex = masterKeyHex;

  const pending = window.crypto.subtle
    .digest('SHA-256', utf8Encoder.encode(`bb-auth-v1:${targetKeyHex}`))
    .then((hashBuffer) => {
      const derived = bytesToHex(new Uint8Array(hashBuffer));
      if (cachedAuthKeyHex === targetKeyHex) {
        cachedAuthIdHex = derived;
        try {
          window.localStorage.setItem(AUTH_STORAGE_KEY, derived);
        } catch {
          // ignore storage errors
        }
      }
      return derived;
    })
    .catch((err) => {
      if (cachedAuthIdPromise === pending) {
        cachedAuthKeyHex = null;
        cachedAuthIdPromise = null;
      }
      throw err;
    });

  cachedAuthIdPromise = pending;
  return pending;
}

/**
 * Appends `?auth=<derivedAuthId>` to image/thumbnail URLs when accessed over LAN or remote tunnel.
 */
export function getAuthorizedAssetUrl(url) {
  if (!url || typeof window === 'undefined') return url;
  if (isLoopbackWindowHost()) return url;
  const authId = getStoredMobileAuthId();
  if (!authId) return url;
  if (url.includes('auth=')) return url;
  const sep = url.includes('?') ? '&' : '?';
  return `${url}${sep}auth=${authId}`;
}

function importAesKey(masterKeyHex) {
  if (cachedAesKeyHex === masterKeyHex && cachedAesKeyPromise) {
    return cachedAesKeyPromise;
  }

  const cryptoApi =
    (typeof window !== 'undefined' && window.crypto) || globalThis.crypto;
  cachedAesKeyHex = masterKeyHex;
  const rawKey = hexToBytes(masterKeyHex);
  const pending = cryptoApi.subtle
    .importKey('raw', rawKey, { name: 'AES-GCM' }, false, ['encrypt', 'decrypt'])
    .catch((err) => {
      if (cachedAesKeyPromise === pending) {
        cachedAesKeyHex = null;
        cachedAesKeyPromise = null;
      }
      throw err;
    });

  cachedAesKeyPromise = pending;
  return pending;
}

function supportsGzipStreams() {
  return (
    typeof DecompressionStream === 'function' &&
    typeof Response === 'function' &&
    typeof Blob === 'function'
  );
}

async function gzipCompressBytes(uint8) {
  if (typeof CompressionStream !== 'function' || !supportsGzipStreams()) {
    return null;
  }
  const stream = new Blob([uint8]).stream().pipeThrough(new CompressionStream('gzip'));
  const ab = await new Response(stream).arrayBuffer();
  return new Uint8Array(ab);
}

async function gzipDecompressToText(bufferSource) {
  const stream = new Blob([bufferSource]).stream().pipeThrough(new DecompressionStream('gzip'));
  return new Response(stream).text();
}

export async function encryptPayloadClient(payload, masterKeyHex) {
  const cryptoApi =
    (typeof window !== 'undefined' && window.crypto) || globalThis.crypto;
  const aesKey = await importAesKey(masterKeyHex);
  const iv = cryptoApi.getRandomValues(new Uint8Array(12));
  const encoded = utf8Encoder.encode(JSON.stringify(payload));
  let bytesToEncrypt = encoded;
  let usedGzip = false;

  if (encoded.byteLength >= 1024) {
    const compressed = await gzipCompressBytes(encoded).catch(() => null);
    if (compressed && compressed.byteLength < encoded.byteLength) {
      bytesToEncrypt = compressed;
      usedGzip = true;
    }
  }

  const cipherBuffer = await cryptoApi.subtle.encrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    bytesToEncrypt,
  );

  const envelope = {
    e2ee: true,
    alg: 'AES-256-GCM',
    iv: bytesToBase64(iv),
    data: bytesToBase64(new Uint8Array(cipherBuffer)),
  };
  if (usedGzip) {
    envelope.enc = 'gzip';
  }
  return envelope;
}

export async function decryptPayloadClient(envelope, masterKeyHex) {
  const cryptoApi =
    (typeof window !== 'undefined' && window.crypto) || globalThis.crypto;
  const aesKey = await importAesKey(masterKeyHex);
  const iv = base64ToBytes(envelope.iv);
  const cipherBytes = base64ToBytes(envelope.data);
  const plainBuffer = await cryptoApi.subtle.decrypt(
    { name: 'AES-GCM', iv },
    aesKey,
    cipherBytes,
  );
  const text =
    envelope.enc === 'gzip'
      ? await gzipDecompressToText(plainBuffer)
      : utf8Decoder.decode(plainBuffer);
  return JSON.parse(text);
}

/**
 * Universal API JSON fetcher:
 * - On Local PC (localhost / 127.0.0.1): zero-overhead direct fetch.
 * - On LAN (HTTP): attaches derived SHA-256 `X-BB-Auth` token from QR pairing hash.
 * - On Remote Tunnel (HTTPS): attaches `X-BB-Auth` and encrypts/decrypts all JSON payloads
 *   end-to-end with `AES-256-GCM` (`WebCrypto`).
 */
export async function apiFetchJson(url, options = {}) {
  const masterKeyHex = initMobileE2EEKeyFromUrl();
  const isLocalHost = isLoopbackWindowHost();

  const headers = {
    ...(options.headers || {}),
  };

  let body = options.body;
  const authId = !isLocalHost ? await resolveClientAuthId(masterKeyHex) : null;
  const canEncrypt = Boolean(!isLocalHost && authId && masterKeyHex && window.crypto?.subtle);

  if (!isLocalHost && authId) {
    headers['X-BB-Auth'] = authId;
  }

  if (canEncrypt) {
    headers['X-BB-E2EE'] = '1';
    if (supportsGzipStreams()) {
      headers['X-BB-E2EE-Comp'] = 'gzip';
    }

    if (body && typeof body === 'object' && !(body instanceof FormData)) {
      const encryptedBody = await encryptPayloadClient(body, masterKeyHex);
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(encryptedBody);
    } else if (typeof body === 'string') {
      try {
        const parsed = JSON.parse(body);
        const encryptedBody = await encryptPayloadClient(parsed, masterKeyHex);
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify(encryptedBody);
      } catch {
        // leave non-JSON string as is
      }
    }
  } else if (body && typeof body === 'object' && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  } else if (typeof body === 'string' && !headers['Content-Type'] && !headers['content-type']) {
    headers['Content-Type'] = 'application/json';
  }

  const response = await fetch(url, {
    cache: options.cache ?? 'no-store',
    ...options,
    headers,
    body,
  });

  const data = await response.json().catch(() => null);

  if (!response.ok) {
    const err = new Error(data?.error || `HTTP ${response.status}`);
    err.status = response.status;
    throw err;
  }

  if (data && data.e2ee === true && masterKeyHex && window.crypto?.subtle) {
    return decryptPayloadClient(data, masterKeyHex);
  }

  return data;
}

/**
 * Universal SSE stream consumer (`POST` or `GET` returning `text/event-stream`).
 * Transparently supports direct localhost, LAN token auth, and E2EE mobile tunnel decryption.
 */
export async function apiFetchSse(url, { body: rawBody, signal, onEvent, headers: extraHeaders } = {}) {
  const masterKeyHex = initMobileE2EEKeyFromUrl();
  const isLocalHost = isLoopbackWindowHost();

  const headers = {
    Accept: 'text/event-stream',
    ...(extraHeaders || {}),
  };

  let body = rawBody;
  const authId = !isLocalHost ? await resolveClientAuthId(masterKeyHex) : null;
  const useE2EE = Boolean(!isLocalHost && authId && masterKeyHex && window.crypto?.subtle);

  if (!isLocalHost && authId) {
    headers['X-BB-Auth'] = authId;
  }

  if (useE2EE) {
    headers['X-BB-E2EE'] = '1';
    if (supportsGzipStreams()) {
      headers['X-BB-E2EE-Comp'] = 'gzip';
    }
    if (body && typeof body === 'object' && !(body instanceof FormData)) {
      const encryptedBody = await encryptPayloadClient(body, masterKeyHex);
      headers['Content-Type'] = 'application/json';
      body = JSON.stringify(encryptedBody);
    }
  } else if (body && typeof body === 'object' && !(body instanceof FormData)) {
    headers['Content-Type'] = 'application/json';
    body = JSON.stringify(body);
  }

  const response = await fetch(url, {
    method: 'POST',
    headers,
    body,
    signal,
  });

  if (!response.ok) {
    const errData = await response.json().catch(() => null);
    const err = new Error(errData?.error || `HTTP ${response.status}`);
    err.status = response.status;
    throw err;
  }

  if (!response.body) {
    throw new Error('Streaming response body is empty');
  }

  const reader = response.body.getReader();
  const decoder = new TextDecoder('utf-8');
  let buffer = '';

  const dispatchDataLine = async (dataStr) => {
    if (!dataStr || dataStr === '[DONE]') return;
    let parsed;
    try {
      parsed = JSON.parse(dataStr);
    } catch {
      return;
    }
    if (parsed && parsed.e2ee === true && useE2EE) {
      parsed = await decryptPayloadClient(parsed, masterKeyHex);
    }
    if (parsed && typeof onEvent === 'function') {
      onEvent(parsed);
    }
  };

  try {
    while (true) {
      const { value, done } = await reader.read();
      if (done) break;
      buffer += decoder.decode(value, { stream: true });
      const lines = buffer.split(/\r?\n/);
      buffer = lines.pop() ?? '';

      for (const rawLine of lines) {
        const line = rawLine.trim();
        if (!line || !line.startsWith('data:')) continue;
        await dispatchDataLine(line.slice(5).trim());
      }
    }

    const tail = buffer.trim();
    if (tail.startsWith('data:')) {
      await dispatchDataLine(tail.slice(5).trim());
    }
  } finally {
    reader.releaseLock();
  }
}

