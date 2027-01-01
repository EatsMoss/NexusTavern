import { createApiError } from './apiErrors.js';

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

function getWindowUrl() {
  return new URL(window.location.href ||
    `${window.location.protocol || 'http:'}//${window.location.host || window.location.hostname}/`);
}

function isPrivateHttpLan() {
  const { protocol, hostname } = getWindowUrl();
  if (protocol !== 'http:') return false;
  const octets = hostname.split('.').map(Number);
  if (/^\d+\.\d+\.\d+\.\d+$/.test(hostname)) {
    return octets[0] === 10 || (octets[0] === 172 && octets[1] >= 16 && octets[1] <= 31) ||
      (octets[0] === 192 && octets[1] === 168) || (octets[0] === 169 && octets[1] === 254);
  }
  return /^\[(?:f[cd][0-9a-f]{2}:|fe[89ab][0-9a-f]:)/i.test(hostname);
}

function clientSecurityError(code, message, status) {
  const err = new Error(message);
  err.code = code;
  if (status !== undefined) err.status = status;
  return err;
}

function assertSameOriginApiUrl(url) {
  if (typeof window === 'undefined') return;
  try {
    const base = getWindowUrl();
    const target = new URL(url, base);
    if (target.origin === base.origin && /^https?:$/.test(target.protocol) &&
        !target.username && !target.password) return;
  } catch {
    // Reject malformed URLs without including credentials in the error.
  }
  throw clientSecurityError('UNTRUSTED_API_URL', 'Authenticated API requests must stay on the application origin.');
}

async function prepareRequestSecurity(url, extraHeaders) {
  assertSameOriginApiUrl(url);
  const masterKeyHex = initMobileE2EEKeyFromUrl();
  const headers = new Headers(extraHeaders);
  // Callers cannot override the security mode or supply stale pairing credentials.
  for (const name of ['X-BB-Auth', 'X-BB-E2EE', 'X-BB-E2EE-Comp']) headers.delete(name);
  if (isLoopbackWindowHost()) return { headers, useE2EE: false, masterKeyHex };

  const authId = await resolveClientAuthId(masterKeyHex);
  if (!authId) {
    throw clientSecurityError('PAIRING_REQUIRED', 'Scan the active QR code displayed on the host PC.');
  }
  const useE2EE = Boolean(masterKeyHex && window.crypto?.subtle);
  if (!isPrivateHttpLan() && (window.location.protocol !== 'https:' || !useE2EE)) {
    throw clientSecurityError('E2EE_UNAVAILABLE', 'Remote JSON and SSE require HTTPS and Web Crypto. No request was sent.');
  }
  headers.set('X-BB-Auth', authId);
  if (useE2EE) {
    headers.set('X-BB-E2EE', '1');
    if (supportsGzipStreams()) headers.set('X-BB-E2EE-Comp', 'gzip');
  }
  return { headers, useE2EE, masterKeyHex };
}

async function prepareRequestBody(body, { headers, useE2EE, masterKeyHex }) {
  if (useE2EE && body !== undefined && body !== null) {
    let payload = body;
    if (typeof body === 'string') {
      try {
        payload = JSON.parse(body);
      } catch {
        throw clientSecurityError('E2EE_UNSUPPORTED_BODY', 'Only JSON request bodies support E2EE. No request was sent.');
      }
    } else if (typeof body !== 'object' ||
        (!Array.isArray(body) && Object.getPrototypeOf(body) !== Object.prototype &&
          Object.getPrototypeOf(body) !== null)) {
      throw clientSecurityError('E2EE_UNSUPPORTED_BODY', 'Only JSON request bodies support E2EE. No request was sent.');
    }
    try {
      const encrypted = await encryptPayloadClient(payload, masterKeyHex);
      headers.set('Content-Type', 'application/json');
      return JSON.stringify(encrypted);
    } catch {
      throw clientSecurityError('E2EE_ENCRYPTION_FAILED', 'Failed to encrypt the request. No request was sent.');
    }
  }
  if (body && typeof body === 'object' && !(body instanceof FormData)) {
    headers.set('Content-Type', 'application/json');
    return JSON.stringify(body);
  }
  if (typeof body === 'string' && !headers.has('Content-Type')) headers.set('Content-Type', 'application/json');
  return body;
}

async function decodeResponsePayload(data, security, status) {
  if (data?.e2ee === true) {
    if (!security.useE2EE) {
      throw clientSecurityError('E2EE_UNAVAILABLE', 'Cannot decrypt this response. Please rescan the QR code.', status);
    }
    try {
      return await decryptPayloadClient(data, security.masterKeyHex);
    } catch {
      throw clientSecurityError('E2EE_DECRYPTION_FAILED', 'Failed to decrypt the response. Please rescan the QR code.', status);
    }
  }
  if (security.useE2EE) {
    throw clientSecurityError('E2EE_RESPONSE_REQUIRED', 'Expected an encrypted response; unencrypted data was rejected.', status);
  }
  return data;
}

async function readJsonResponse(response, security) {
  let wire;
  try { wire = await response.json(); }
  catch (error) {
    if (error?.name === 'AbortError' || error?.name === 'TimeoutError') throw error;
    throw createApiError({ code: 'INVALID_RESPONSE', error: 'The server returned an invalid JSON response. No success was confirmed.' }, response.status);
  }
  // Pre-auth/parser/proxy errors may be plaintext: preserve status but never trust their text remotely.
  const data = !response.ok && security.useE2EE && wire?.e2ee !== true
    ? null : await decodeResponsePayload(wire, security, response.status);
  if (!response.ok) {
    throw createApiError(data, response.status);
  }
  if (!data || typeof data !== 'object' || Array.isArray(data)) throw createApiError({ code: 'INVALID_RESPONSE', error: 'The server returned an empty or invalid response.' }, response.status);
  if (data.ok === false) throw createApiError(data, response.status);
  return data;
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
 * Authorizes same-origin protected media URLs. Binary media is not application-layer E2EE.
 */
export function getAuthorizedAssetUrl(url) {
  if (!url || typeof url !== 'string' || typeof window === 'undefined') return url;
  if (isLoopbackWindowHost()) return url;
  try {
    const base = getWindowUrl();
    const target = new URL(url, base);
    if (target.origin !== base.origin || !/^https?:$/.test(target.protocol) ||
        target.username || target.password || !/^\/(?:api|user-data)(?:\/|$)/i.test(target.pathname)) return url;
  } catch {
    return url;
  }
  const authId = getStoredMobileAuthId();
  if (!authId) return url;
  const hashIndex = url.indexOf('#');
  const hash = hashIndex < 0 ? '' : url.slice(hashIndex);
  const withoutHash = hashIndex < 0 ? url : url.slice(0, hashIndex);
  const queryIndex = withoutHash.indexOf('?');
  const baseUrl = queryIndex < 0 ? withoutHash : withoutHash.slice(0, queryIndex);
  const query = queryIndex < 0 ? [] : withoutHash.slice(queryIndex + 1).split('&')
    .filter((param) => param && !new URLSearchParams(param).has('auth'));
  query.push(`auth=${authId}`);
  return `${baseUrl}?${query.join('&')}${hash}`;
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
  const { timeoutMs = 120_000, ...fetchOptions } = options;
  const controller = new AbortController();
  const signal = options.signal ? AbortSignal.any([options.signal, controller.signal]) : controller.signal;
  const timer = setTimeout(() => controller.abort(), timeoutMs);
  try {
    const security = await prepareRequestSecurity(url, options.headers);
    const body = await prepareRequestBody(options.body, security);
    signal.throwIfAborted();

    const response = await fetch(url, {
      cache: options.cache ?? 'no-store',
      ...fetchOptions,
      signal,
      headers: security.headers,
      body,
      redirect: 'error',
      referrerPolicy: 'no-referrer',
    });
    return await readJsonResponse(response, security);
  } catch (error) {
    if (options.signal?.aborted) throw options.signal.reason;
    if (controller.signal.aborted && !options.signal?.aborted) throw createApiError({ code: 'REQUEST_TIMEOUT', error: 'The request timed out. Check its state before retrying a mutation.' }, 504);
    throw error;
  } finally { clearTimeout(timer); }
}

/**
 * Universal POST SSE stream consumer (`text/event-stream`).
 * Transparently supports direct localhost, LAN token auth, and E2EE mobile tunnel decryption.
 */
export async function apiFetchSse(url, { body: rawBody, signal, onEvent, headers: extraHeaders } = {}) {
  const security = await prepareRequestSecurity(url, extraHeaders);
  security.headers.set('Accept', 'text/event-stream');
  const body = await prepareRequestBody(rawBody, security);

  const response = await fetch(url, {
    method: 'POST',
    headers: security.headers,
    body,
    signal,
    redirect: 'error',
    referrerPolicy: 'no-referrer',
    cache: 'no-store',
  });

  if (!response.ok) {
    await readJsonResponse(response, security);
  }
  if (!/^text\/event-stream\b/i.test(response.headers.get('Content-Type') || '')) {
    await response.body?.cancel().catch(() => {});
    throw clientSecurityError(security.useE2EE ? 'E2EE_INVALID_RESPONSE' : 'INVALID_RESPONSE', 'Expected an event stream.', response.status);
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
      if (security.useE2EE) {
        throw clientSecurityError('E2EE_INVALID_RESPONSE', 'Invalid encrypted stream event.', response.status);
      }
      throw createApiError({ code: 'INVALID_RESPONSE', error: 'Invalid stream event.' }, response.status);
    }
    parsed = await decodeResponsePayload(parsed, security, response.status);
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
  } catch (err) {
    await reader.cancel().catch(() => {});
    throw err;
  } finally {
    reader.releaseLock();
  }
}

