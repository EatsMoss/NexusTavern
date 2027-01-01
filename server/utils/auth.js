import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { NEXUSTAVERN_PAIRING_SECRET_FILE } from './paths.js';
import { readStoredJson, StoredDataError } from './storedJson.js';
import { safeWriteFileAtomicSync } from './safeWriteFile.js';

/**
 * 256-bit (32 bytes = 64 hex chars) Master Key for Mobile QR E2EE & Auth.
 * Transmitted ONLY optically via QR URL fragment (#bbkey=...), so the tunnel
 * intermediary server never sees this key in HTTP requests.
 * Persisted in private `.nexustavern/pairing-secret.json` so server restarts
 * (e.g. `node --watch-path=server`) do not unexpectedly invalidate paired phones.
 */
let masterKeyHex = '';
let masterKeyBuffer = null;
let derivedAuthIdHex = '';
let derivedAuthIdBuffer = null;

function isValidHexKey(val) {
  return typeof val === 'string' && /^[a-f0-9]{64}$/i.test(val.trim());
}

function persistMasterKeyToDisk(hex) {
    const dir = path.dirname(NEXUSTAVERN_PAIRING_SECRET_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    safeWriteFileAtomicSync(
      NEXUSTAVERN_PAIRING_SECRET_FILE,
      JSON.stringify({ masterKeyHex: hex, updatedAt: new Date().toISOString() }, null, 2),
      { encoding: 'utf8', mode: 0o600 },
    );
}

function loadOrCreateMasterKeyHex() {
    if (fs.existsSync(NEXUSTAVERN_PAIRING_SECRET_FILE)) {
      const raw = readStoredJson(NEXUSTAVERN_PAIRING_SECRET_FILE);
      if (isValidHexKey(raw?.masterKeyHex)) {
        return raw.masterKeyHex.trim().toLowerCase();
      }
      throw new StoredDataError('pairing JSON');
    }
  const fresh = crypto.randomBytes(32).toString('hex');
  persistMasterKeyToDisk(fresh);
  return fresh;
}

function applyMasterKeyHex(nextHex, persist = false) {
  const normalized = String(nextHex).trim().toLowerCase();
  if (persist) persistMasterKeyToDisk(normalized);
  masterKeyHex = normalized;
  masterKeyBuffer = Buffer.from(normalized, 'hex');
  derivedAuthIdHex = crypto
    .createHash('sha256')
    .update(`bb-auth-v1:${normalized}`, 'utf8')
    .digest('hex');
  derivedAuthIdBuffer = Buffer.from(derivedAuthIdHex, 'utf8');
  return masterKeyHex;
}

export function initializePairingKey() {
  if (!masterKeyHex) applyMasterKeyHex(loadOrCreateMasterKeyHex(), false);
}

export function getMasterKeyHex() {
  initializePairingKey();
  return masterKeyHex;
}

export function rotateMasterKey() {
  return applyMasterKeyHex(crypto.randomBytes(32).toString('hex'), true);
}

/**
 * Derives a secret bearer authentication token using SHA-256('bb-auth-v1:' + masterKeyHex).
 * The phone sends this derived hash in X-BB-Auth header or query param to prove possession
 * without ever revealing the master encryption key over the network.
 */
export function getDerivedAuthId() {
  initializePairingKey();
  return derivedAuthIdHex;
}

/**
 * Constant-time verification of a client-supplied authentication token against the derived SHA-256 token.
 */
export function isValidAuthToken(candidate) {
  initializePairingKey();
  if (typeof candidate !== 'string' || candidate.length !== derivedAuthIdBuffer.length) {
    return false;
  }
  const candidateBuf = Buffer.from(candidate, 'utf8');
  if (candidateBuf.length !== derivedAuthIdBuffer.length) {
    return false;
  }
  return crypto.timingSafeEqual(candidateBuf, derivedAuthIdBuffer);
}

function getMasterKeyBuffer() {
  initializePairingKey();
  return masterKeyBuffer;
}

const MIN_E2EE_GZIP_BYTES = 512;

/**
 * Encrypts any JSON-serializable payload using AES-256-GCM compatible with Web Crypto API.
 * When `allowCompression` is enabled and plaintext >= 512 bytes, compresses JSON with Gzip
 * BEFORE encryption so ciphertext shrinks by 3.5-5x over remote tunnels while preserving Zero-Trust E2EE.
 */
export function encryptJsonPayload(payload, { allowCompression = false } = {}) {
  const iv = crypto.randomBytes(12);
  const key = getMasterKeyBuffer();
  const cipher = crypto.createCipheriv('aes-256-gcm', key, iv);

  const rawPlaintext = Buffer.from(JSON.stringify(payload), 'utf8');
  const useGzip = allowCompression && rawPlaintext.length >= MIN_E2EE_GZIP_BYTES;
  const bytesToEncrypt = useGzip ? zlib.gzipSync(rawPlaintext) : rawPlaintext;

  const encrypted = Buffer.concat([cipher.update(bytesToEncrypt), cipher.final()]);
  const authTag = cipher.getAuthTag();
  const combined = Buffer.concat([encrypted, authTag]);

  const envelope = {
    e2ee: true,
    alg: 'AES-256-GCM',
    iv: iv.toString('base64'),
    data: combined.toString('base64'),
  };
  if (useGzip) {
    envelope.enc = 'gzip';
  }
  return envelope;
}

/**
 * Decrypts an AES-256-GCM envelope (with optional inner Gzip compression) sent from the Web Crypto client.
 */
export function decryptJsonPayload(envelope) {
  if (!envelope || !envelope.e2ee || !envelope.iv || !envelope.data) {
    throw new Error('Invalid E2EE envelope');
  }
  const iv = Buffer.from(envelope.iv, 'base64');
  const combined = Buffer.from(envelope.data, 'base64');
  if (combined.length < 16) {
    throw new Error('Ciphertext too short');
  }

  const authTag = combined.subarray(combined.length - 16);
  const ciphertext = combined.subarray(0, combined.length - 16);

  const key = getMasterKeyBuffer();
  const decipher = crypto.createDecipheriv('aes-256-gcm', key, iv);
  decipher.setAuthTag(authTag);

  const decrypted = Buffer.concat([
    decipher.update(ciphertext),
    decipher.final(),
  ]);
  // Bound the decoded payload too: a tiny gzip envelope must not expand without limit.
  const utf8Buf = envelope.enc === 'gzip' ? zlib.gunzipSync(decrypted, { maxOutputLength: 50 * 1024 * 1024 }) : decrypted;
  return JSON.parse(utf8Buf.toString('utf8'));
}

function isLoopbackAddress(rawAddr = '') {
  const addr = String(rawAddr || '').trim().toLowerCase();
  return (
    addr === '127.0.0.1' ||
    addr === '::1' ||
    addr === '[::1]' ||
    addr === '::ffff:127.0.0.1' ||
    addr === 'localhost'
  );
}

function isLoopbackHostHeader(rawHost = '') {
  const clean = String(rawHost || '').trim().toLowerCase();
  if (!clean || /[\s/@?#\\]/.test(clean)) return false;
  try {
    const parsed = new URL(`http://${clean}`);
    return ['localhost', '127.0.0.1', '[::1]'].includes(parsed.hostname) &&
      parsed.pathname === '/' && !parsed.username && !parsed.password;
  } catch {
    return false;
  }
}

/**
 * Checks whether the incoming request originates directly from the host PC
 * (and NOT forwarded through an external tunnel proxy or LAN client).
 */
export function isLocalHostRequest(req) {
  const forwardedFor = String(req.headers['x-forwarded-for'] || '').trim();
  const forwardedHost = String(req.headers['x-forwarded-host'] || '').trim();
  const host = String(req.headers.host || '').trim().toLowerCase();

  if (
    host.endsWith('.lhr.life') ||
    host.endsWith('.trycloudflare.com') ||
    host.endsWith('.serveousercontent.com') ||
    host.endsWith('.serveo.net')
  ) {
    return false;
  }

  if (!isLoopbackHostHeader(host)) {
    return false;
  }

  if (forwardedHost) {
    const allHostsLoopback = forwardedHost.split(',').every(isLoopbackHostHeader);
    if (!allHostsLoopback) return false;
  }

  if (forwardedFor) {
    const allAddrsLoopback = forwardedFor.split(',').every(isLoopbackAddress);
    if (!allAddrsLoopback) return false;
  }

  const remoteAddr = req.socket?.remoteAddress || '';
  return isLoopbackAddress(remoteAddr);
}

/** Matches protected mount points using Express's default case-insensitive semantics. */
export function isProtectedRequestPath(requestPath = '') {
  return /^\/(?:api|user-data)(?:\/|$)/i.test(requestPath);
}

/**
 * Authorize before parsers and install JSON response encryption for paired remote clients.
 * - Static HTML/JS/CSS shells are served so the phone browser can boot and read #bbkey=... from the URL hash.
 * - All /api/* and /user-data/* requests from non-localhost MUST carry a valid X-BB-Auth header (derived SHA-256).
 * - When X-BB-E2EE: 1 is present, res.json() responses (including parser errors) are encrypted.
 * - Decrypt incoming JSON only after a body parser has completed.
 */
export function authorizeRequest(req, res, next) {
  if (isLocalHostRequest(req)) {
    return next();
  }

  const isApiOrData = isProtectedRequestPath(req.path);

  // Allow static app shell (index.html, JS/CSS bundles) to load so client JS can read #bbkey from URL hash
  if (!isApiOrData) {
    return next();
  }

  const clientAuthHeader = req.headers['x-bb-auth'];
  const queryAuth = req.query?.auth;

  if (!isValidAuthToken(clientAuthHeader) && !isValidAuthToken(queryAuth)) {
    return res.status(401).json({
      ok: false,
      error: 'Unauthorized. Scan the active QR code displayed on the host PC.',
    });
  }

  // Wrap res.json to encrypt outgoing API responses with AES-256-GCM when requested by mobile client
  if (req.headers['x-bb-e2ee'] === '1') {
    const allowCompression = req.headers['x-bb-e2ee-comp'] === 'gzip';
    const originalJson = res.json.bind(res);
    res.json = (body) => {
      const encryptedEnvelope = encryptJsonPayload(body, { allowCompression });
      return originalJson(encryptedEnvelope);
    };
  }

  return next();
}

/** Run after authorization and the JSON parser; malformed envelopes are encrypted errors. */
export function decryptRequestBody(req, res, next) {
  if (!isLocalHostRequest(req) && isProtectedRequestPath(req.path) && req.body?.e2ee === true) {
    try {
      req.body = decryptJsonPayload(req.body);
    } catch {
      return res.status(400).json({
        ok: false,
        error: 'Failed to decrypt E2EE payload. Please rescan the QR code.',
      });
    }
  }
  return next();
}

/** Combined guard for callers that already parsed their body. */
export function securityGuard(req, res, next) {
  return authorizeRequest(req, res, () => decryptRequestBody(req, res, next));
}

