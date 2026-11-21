import fs from 'node:fs';
import path from 'node:path';
import crypto from 'node:crypto';
import zlib from 'node:zlib';
import { NEXUSTAVERN_PAIRING_SECRET_FILE } from './paths.js';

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
  try {
    const dir = path.dirname(NEXUSTAVERN_PAIRING_SECRET_FILE);
    if (!fs.existsSync(dir)) {
      fs.mkdirSync(dir, { recursive: true });
    }
    const tmpFile = `${NEXUSTAVERN_PAIRING_SECRET_FILE}.tmp`;
    fs.writeFileSync(
      tmpFile,
      JSON.stringify({ masterKeyHex: hex, updatedAt: new Date().toISOString() }, null, 2),
      { encoding: 'utf8', mode: 0o600 },
    );
    fs.renameSync(tmpFile, NEXUSTAVERN_PAIRING_SECRET_FILE);
  } catch {
    // Fallback to in-memory key if disk is read-only
  }
}

function loadOrCreateMasterKeyHex() {
  try {
    if (fs.existsSync(NEXUSTAVERN_PAIRING_SECRET_FILE)) {
      const raw = JSON.parse(fs.readFileSync(NEXUSTAVERN_PAIRING_SECRET_FILE, 'utf8'));
      if (isValidHexKey(raw?.masterKeyHex)) {
        return raw.masterKeyHex.trim().toLowerCase();
      }
    }
  } catch {
    // Regenerate below if corrupted
  }
  const fresh = crypto.randomBytes(32).toString('hex');
  persistMasterKeyToDisk(fresh);
  return fresh;
}

function applyMasterKeyHex(nextHex, persist = false) {
  const normalized = String(nextHex).trim().toLowerCase();
  masterKeyHex = normalized;
  masterKeyBuffer = Buffer.from(normalized, 'hex');
  derivedAuthIdHex = crypto
    .createHash('sha256')
    .update(`bb-auth-v1:${normalized}`, 'utf8')
    .digest('hex');
  derivedAuthIdBuffer = Buffer.from(derivedAuthIdHex, 'utf8');
  if (persist) {
    persistMasterKeyToDisk(normalized);
  }
  return masterKeyHex;
}

applyMasterKeyHex(loadOrCreateMasterKeyHex(), false);

export function getMasterKeyHex() {
  return masterKeyHex;
}

export function rotateMasterKey() {
  return applyMasterKeyHex(crypto.randomBytes(32).toString('hex'), true);
}

/**
 * Derives a public authentication token from the master key using SHA-256('bb-auth-v1:' + masterKeyHex).
 * The phone sends this derived hash in X-BB-Auth header or query param to prove possession
 * without ever revealing the master encryption key over the network.
 */
export function getDerivedAuthId() {
  return derivedAuthIdHex;
}

/**
 * Constant-time verification of a client-supplied authentication token against the derived SHA-256 token.
 */
export function isValidAuthToken(candidate) {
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
  const utf8Buf = envelope.enc === 'gzip' ? zlib.gunzipSync(decrypted) : decrypted;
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
  if (!clean) return true;
  if (clean.startsWith('[')) {
    const endIdx = clean.indexOf(']');
    const bracketHost = endIdx !== -1 ? clean.slice(0, endIdx + 1) : clean;
    return isLoopbackAddress(bracketHost);
  }
  const hostOnly = clean.split(':')[0];
  return isLoopbackAddress(hostOnly);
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
    const allHostsLoopback = forwardedHost
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .every(isLoopbackHostHeader);
    if (!allHostsLoopback) return false;
  }

  if (forwardedFor) {
    const allAddrsLoopback = forwardedFor
      .split(',')
      .map((s) => s.trim())
      .filter(Boolean)
      .every(isLoopbackAddress);
    if (!allAddrsLoopback) return false;
  }

  const remoteAddr = req.socket?.remoteAddress || '';
  return isLoopbackAddress(remoteAddr);
}

/**
 * Security & End-to-End Encryption (E2EE) Middleware:
 * - Static HTML/JS/CSS shells are served so the phone browser can boot and read #bbkey=... from the URL hash.
 * - All /api/* and /user-data/* requests from non-localhost MUST carry a valid X-BB-Auth header (derived SHA-256).
 * - When X-BB-E2EE: 1 is present, incoming encrypted JSON bodies are decrypted transparently,
 *   and outgoing res.json() responses are encrypted with AES-256-GCM so the tunnel server sees only ciphertext.
 */
export function securityGuard(req, res, next) {
  if (isLocalHostRequest(req)) {
    return next();
  }

  const isApiOrData =
    req.path.startsWith('/api/') || req.path.startsWith('/user-data/');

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

  // Decrypt incoming E2EE request body if encrypted
  if (req.body && req.body.e2ee === true) {
    try {
      req.body = decryptJsonPayload(req.body);
    } catch {
      return res.status(400).json({
        ok: false,
        error: 'Failed to decrypt E2EE payload. Please rescan the QR code.',
      });
    }
  }

  // Wrap res.json to encrypt outgoing API responses with AES-256-GCM when requested by mobile client
  if (req.headers['x-bb-e2ee'] === '1') {
    const allowCompression = req.headers['x-bb-e2ee-comp'] === 'gzip';
    const originalJson = res.json.bind(res);
    res.json = (body) => {
      if (body && body.e2ee === true) {
        return originalJson(body);
      }
      const encryptedEnvelope = encryptJsonPayload(body, { allowCompression });
      return originalJson(encryptedEnvelope);
    };
  }

  return next();
}

