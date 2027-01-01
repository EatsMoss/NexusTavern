import fs from 'node:fs';
import path from 'node:path';
import { spawn, execFile, execFileSync } from 'node:child_process';
import QRCode from 'qrcode';
import {
  getMasterKeyHex,
  getDerivedAuthId,
  rotateMasterKey,
} from '../utils/auth.js';
import { DEFAULT_USER_DIR, DIST_DIR, ROOT_DIR } from '../utils/paths.js';
import { ensureCloudflaredBinary } from './cloudflaredBinary.js';
import { redactSecretsForLog } from '../../src/core/security/logSecrets.js';
import { stopOwnedChild } from '../utils/childShutdown.js';

const ANSI_ESCAPE_REGEX = /\x1B\[[0-9;]*[a-zA-Z]/g;
const LHR_URL_REGEX = /https:\/\/[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.lhr\.life\b/i;
const SERVEO_URL_REGEX =
  /https:\/\/[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.(?:serveousercontent\.com|serveo\.net)\b/i;
const TRYCLOUDFLARE_URL_REGEX = /https:\/\/(?!api\.)[a-zA-Z0-9-]+\.trycloudflare\.com\b/i;
const SSH_KEY_PATH = path.join(DEFAULT_USER_DIR, 'user', 'tunnel_ed25519');
const qrSvgCache = new Map();
const startupTimers = new Set();
const startupFinishes = new Set();
let distBuildChild = null;

function startupTimeout(callback, ms) {
  const timer = setTimeout(() => { startupTimers.delete(timer); callback(); }, ms);
  startupTimers.add(timer);
  return timer;
}

export function normalizeTunnelProvider(rawProvider) {
  const clean = String(rawProvider || '').trim().toLowerCase();
  if (clean === 'cloudflare' || clean === 'cf') {
    return 'cloudflare';
  }
  if (clean === 'lhr' || clean === 'localhost.run') {
    return 'lhr';
  }
  return 'serveo';
}

export function extractTunnelPublicUrl(rawText = '') {
  const clean = String(rawText || '').replace(ANSI_ESCAPE_REGEX, '');
  const cfMatch = clean.match(TRYCLOUDFLARE_URL_REGEX);
  if (cfMatch) return cfMatch[0];
  const serveoMatch = clean.match(SERVEO_URL_REGEX);
  if (serveoMatch) return serveoMatch[0];
  const lhrMatch = clean.match(LHR_URL_REGEX);
  return lhrMatch ? lhrMatch[0] : null;
}

export function buildPairingUrl(baseUrl) {
  if (!baseUrl) return null;
  const cleanBase = String(baseUrl).replace(/\/+$/, '');
  const masterKey = getMasterKeyHex();
  const authId = getDerivedAuthId();
  const isServeo = /\.(?:serveousercontent\.com|serveo\.net)$/i.test(cleanBase);
  const queryPart = isServeo ? '?serveo-skip-browser-warning=true' : '';
  return `${cleanBase}/${queryPart}#bbkey=${masterKey}&bbauth=${authId}`;
}

function ensureTunnelSshKey() {
  try {
    const keyDir = path.dirname(SSH_KEY_PATH);
    if (!fs.existsSync(keyDir)) {
      fs.mkdirSync(keyDir, { recursive: true });
    }
    if (!fs.existsSync(SSH_KEY_PATH)) {
      execFileSync(
        'ssh-keygen',
        ['-t', 'ed25519', '-f', SSH_KEY_PATH, '-N', '', '-q'],
        { windowsHide: true },
      );
    }
    return fs.existsSync(SSH_KEY_PATH) ? SSH_KEY_PATH : null;
  } catch {
    return null;
  }
}

const tunnelState = {
  active: false,
  desired: false,
  provider: 'serveo', // 'serveo' | 'cloudflare' | 'lhr'
  requestedProvider: 'serveo',
  status: 'idle', // 'idle' | 'starting' | 'online' | 'reconnecting' | 'error'
  statusMessage: null,
  url: null,
  authorizedUrl: null,
  targetPort: 8088,
  targetUrl: null,
  qrSvg: null,
  error: null,
  startedAt: null,
  childProcess: null,
  reconnectTimer: null,
  logs: [],
};

export async function generateQrSvg(url) {
  if (!url) return null;
  if (qrSvgCache.has(url)) {
    return qrSvgCache.get(url);
  }
  try {
    const svg = await QRCode.toString(url, {
      type: 'svg',
      errorCorrectionLevel: 'M',
      margin: 2,
      width: 220,
      color: {
        dark: '#14141a',
        light: '#f8f8fc',
      },
    });
    if (qrSvgCache.size >= 32) {
      const oldestKey = qrSvgCache.keys().next().value;
      qrSvgCache.delete(oldestKey);
    }
    qrSvgCache.set(url, svg);
    return svg;
  } catch {
    return null;
  }
}

export function getTunnelStatus(includeAuthSecret = false) {
  return {
    active: tunnelState.active,
    desired: tunnelState.desired,
    provider: tunnelState.provider,
    requestedProvider: tunnelState.requestedProvider,
    status: tunnelState.status,
    statusMessage: tunnelState.statusMessage,
    url: tunnelState.url,
    publicUrl: tunnelState.url,
    authorizedUrl: includeAuthSecret ? tunnelState.authorizedUrl : null,
    targetPort: tunnelState.targetPort,
    targetUrl: tunnelState.targetUrl,
    qrSvg: includeAuthSecret ? tunnelState.qrSvg : null,
    error: tunnelState.error,
    startedAt: tunnelState.startedAt,
  };
}

export async function refreshActiveTunnelPairing() {
  if (tunnelState.active && tunnelState.url) {
    const authUrl = buildPairingUrl(tunnelState.url);
    tunnelState.authorizedUrl = authUrl;
    tunnelState.qrSvg = await generateQrSvg(authUrl);
  }
  return getTunnelStatus(true);
}

export async function stopTunnel() {
  tunnelState.desired = false;
  for (const timer of startupTimers) clearTimeout(timer);
  startupTimers.clear();
  for (const finish of startupFinishes) finish();
  startupFinishes.clear();
  if (tunnelState.reconnectTimer) {
    clearTimeout(tunnelState.reconnectTimer);
    tunnelState.reconnectTimer = null;
  }
  if (tunnelState.childProcess) {
    const proc = tunnelState.childProcess;
    tunnelState.childProcess = null;
    await stopOwnedChild(proc);
  }
  if (distBuildChild) { const child = distBuildChild; distBuildChild = null; await stopOwnedChild(child); }
  tunnelState.active = false;
  tunnelState.status = 'idle';
  tunnelState.statusMessage = null;
  tunnelState.url = null;
  tunnelState.authorizedUrl = null;
  tunnelState.qrSvg = null;
  tunnelState.error = null;
  tunnelState.startedAt = null;
  return getTunnelStatus(true);
}

function scheduleReconnect() {
  if (!tunnelState.desired || tunnelState.reconnectTimer) return;
  tunnelState.status = 'reconnecting';
  tunnelState.active = false;
  tunnelState.reconnectTimer = setTimeout(() => {
    tunnelState.reconnectTimer = null;
    if (tunnelState.desired) {
      if (tunnelState.provider === 'cloudflare') {
        spawnCloudflareTunnel(tunnelState.targetPort, { allowFallback: false });
      } else {
        spawnSshTunnel(tunnelState.targetPort, tunnelState.provider, { allowFallback: false });
      }
    }
  }, 2500);
}

async function activateDetectedTunnelUrl(publicUrl, provider) {
  if (tunnelState.active && tunnelState.url === publicUrl) return;
  const authUrl = buildPairingUrl(publicUrl);
  tunnelState.provider = provider;
  tunnelState.url = publicUrl;
  tunnelState.authorizedUrl = authUrl;
  tunnelState.active = true;
  tunnelState.status = 'online';
  tunnelState.statusMessage = null;
  tunnelState.error = null;
  tunnelState.startedAt = new Date().toISOString();
  tunnelState.qrSvg = await generateQrSvg(authUrl);
  const label =
    provider === 'cloudflare'
      ? 'Cloudflare HTTP/2'
      : provider === 'serveo'
        ? 'Serveo High-Speed SSH'
        : 'localhost.run SSH';
  console.log(redactSecretsForLog(`\n  [NexusTavern Remote Tunnel · ${label}] Mobile access ready: ${publicUrl}\n`));
}

async function spawnCloudflareTunnel(targetPort, { allowFallback = true } = {}) {
  const targetUrl = `http://127.0.0.1:${targetPort}`;
  tunnelState.targetPort = targetPort;
  tunnelState.targetUrl = targetUrl;
  tunnelState.provider = 'cloudflare';
  tunnelState.statusMessage = 'Preparing Cloudflare HTTP/2 tunnel...';

  const cfBin = await ensureCloudflaredBinary({
    onProgressStatus: (msg) => {
      tunnelState.statusMessage = msg;
    },
  });

  if (!tunnelState.desired) {
    return getTunnelStatus(true);
  }

  if (!cfBin) {
    if (allowFallback) {
      tunnelState.logs.push('cloudflared unavailable — falling back to Serveo SSH');
      return spawnSshTunnel(targetPort, 'serveo', { allowFallback: true });
    }
    tunnelState.status = 'error';
    tunnelState.statusMessage = null;
    tunnelState.error = 'Cloudflared binary could not be downloaded or executed.';
    return getTunnelStatus(true);
  }

  tunnelState.statusMessage = 'Registering Cloudflare Edge connection (port 7844)...';

  return new Promise((resolve) => {
    let resolved = false;
    let fallbackTriggered = false;
    let pendingPublicUrl = null;
    let edgeRegistered = false;

    const finish = (customResult = null) => {
      if (!resolved) {
        resolved = true;
        startupFinishes.delete(finish);
        resolve(customResult || getTunnelStatus(true));
      }
    };
    startupFinishes.add(finish);

    const triggerFallbackOrFail = (reasonMsg) => {
      if (fallbackTriggered) return;
      if (allowFallback && tunnelState.desired && !tunnelState.active) {
        fallbackTriggered = true;
        if (tunnelState.childProcess) {
          try {
            tunnelState.childProcess.kill();
          } catch {
            // ignore
          }
          tunnelState.childProcess = null;
        }
        tunnelState.logs.push(
          redactSecretsForLog(`Cloudflare Edge port 7844 unreachable (${reasonMsg}); switching to Serveo SSH`),
        );
        finish(spawnSshTunnel(targetPort, 'serveo', { allowFallback: true }));
        return;
      }
      tunnelState.active = false;
      tunnelState.status = 'error';
      tunnelState.statusMessage = null;
      tunnelState.error = reasonMsg;
      finish();
      scheduleReconnect();
    };

    const cfArgs = [
      'tunnel',
      '--url',
      targetUrl,
      '--no-autoupdate',
      '--no-prechecks',
      '--protocol',
      'http2',
      '--edge-ip-version',
      '4',
    ];
    const child = spawn(cfBin, cfArgs, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });
    tunnelState.childProcess = child;

    const handleOutput = (chunk) => {
      if (!tunnelState.desired || tunnelState.childProcess !== child) return;
      const text = chunk.toString('utf8');
      const cleanText = text.replace(ANSI_ESCAPE_REGEX, '');
      const lines = cleanText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      tunnelState.logs.push(...lines.map(redactSecretsForLog));
      if (tunnelState.logs.length > 40) {
        tunnelState.logs = tunnelState.logs.slice(-40);
      }

      const detectedUrl = extractTunnelPublicUrl(cleanText);
      if (detectedUrl && detectedUrl.endsWith('.trycloudflare.com')) {
        pendingPublicUrl = detectedUrl;
      }
      if (/Registered tunnel connection/i.test(cleanText)) {
        edgeRegistered = true;
      }

      // Activate ONLY once both the URL and Edge registration succeed (prevents HTTP 530)
      if (pendingPublicUrl && edgeRegistered && !tunnelState.active) {
        activateDetectedTunnelUrl(pendingPublicUrl, 'cloudflare').then(() => finish());
      }
    };

    child.stdout.on('data', handleOutput);
    child.stderr.on('data', handleOutput);

    child.on('error', (err) => {
      triggerFallbackOrFail(err.message || 'Failed to spawn cloudflared');
    });

    child.on('exit', (code) => {
      if (fallbackTriggered) return;
      if (tunnelState.childProcess === child) {
        tunnelState.childProcess = null;
        tunnelState.active = false;
        if (!tunnelState.url && tunnelState.status === 'starting') {
          const tailMsg =
            tunnelState.logs.find((l) =>
              /failed to request quick Tunnel|error|refused|timeout|unreachable/i.test(l),
            ) || (code ? `cloudflared exited with code ${code}` : 'Cloudflare tunnel closed early');
          triggerFallbackOrFail(tailMsg);
          return;
        }
        finish();
        if (tunnelState.desired) {
          scheduleReconnect();
        }
      }
    });

    startupTimeout(() => {
      if (!resolved && !tunnelState.active && tunnelState.status === 'starting') {
        triggerFallbackOrFail('Cloudflare Edge port 7844 blocked by ISP/VPN');
      }
    }, 11_000);
  });
}

function spawnSshTunnel(targetPort, sshProvider = 'serveo', { allowFallback = true } = {}) {
  const isServeo = sshProvider === 'serveo';
  const sshHost = isServeo ? 'serveo.net' : 'nokey@localhost.run';
  const targetUrl = `http://127.0.0.1:${targetPort}`;
  tunnelState.targetPort = targetPort;
  tunnelState.targetUrl = targetUrl;
  tunnelState.provider = isServeo ? 'serveo' : 'lhr';
  tunnelState.statusMessage = isServeo
    ? 'Negotiating high-speed Serveo SSH tunnel...'
    : 'Negotiating SSH tunnel via localhost.run...';

  return new Promise((resolve) => {
    let resolved = false;
    let fallbackTriggered = false;

    const finish = (customResult = null) => {
      if (!resolved) {
        resolved = true;
        startupFinishes.delete(finish);
        resolve(customResult || getTunnelStatus(true));
      }
    };
    startupFinishes.add(finish);

    const fallbackToLhrIfPossible = (reason) => {
      if (fallbackTriggered) return false;
      if (isServeo && allowFallback && tunnelState.desired && !tunnelState.active) {
        fallbackTriggered = true;
        if (tunnelState.childProcess) {
          try {
            tunnelState.childProcess.kill();
          } catch {
            // ignore
          }
          tunnelState.childProcess = null;
        }
        tunnelState.logs.push(`Serveo unavailable (${reason}); falling back to localhost.run`);
        finish(spawnSshTunnel(targetPort, 'lhr', { allowFallback: false }));
        return true;
      }
      return false;
    };

    const sshArgs = [
      '-T',
      '-o',
      'StrictHostKeyChecking=no',
      '-o',
      'ConnectTimeout=10',
      '-o',
      'ServerAliveInterval=15',
      '-o',
      'ServerAliveCountMax=6',
      '-o',
      'TCPKeepAlive=yes',
      '-o',
      'ExitOnForwardFailure=yes',
    ];

    const keyFile = ensureTunnelSshKey();
    if (keyFile) {
      sshArgs.push('-i', keyFile);
    }

    sshArgs.push('-R', `80:127.0.0.1:${targetPort}`, sshHost);

    const child = spawn('ssh', sshArgs, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    tunnelState.childProcess = child;

    const handleOutput = (chunk) => {
      if (!tunnelState.desired || tunnelState.childProcess !== child) return;
      const text = chunk.toString('utf8');
      const cleanText = text.replace(ANSI_ESCAPE_REGEX, '');
      const lines = cleanText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      tunnelState.logs.push(...lines.map(redactSecretsForLog));
      if (tunnelState.logs.length > 30) {
        tunnelState.logs = tunnelState.logs.slice(-30);
      }

      const detectedUrl = extractTunnelPublicUrl(cleanText);
      if (detectedUrl) {
        activateDetectedTunnelUrl(detectedUrl, isServeo ? 'serveo' : 'lhr').then(() => finish());
      }
    };

    child.stdout.on('data', handleOutput);
    child.stderr.on('data', handleOutput);

    child.on('error', (err) => {
      if (fallbackToLhrIfPossible(err.message || 'SSH spawn error')) return;
      tunnelState.active = false;
      tunnelState.status = 'error';
      tunnelState.statusMessage = null;
      tunnelState.error = err.message || 'Failed to start SSH tunnel';
      finish();
      scheduleReconnect();
    });

    child.on('exit', (code) => {
      if (fallbackTriggered) return;
      if (tunnelState.childProcess === child) {
        tunnelState.childProcess = null;
        tunnelState.active = false;
        if (!tunnelState.url && tunnelState.status === 'starting') {
          const tailMsg =
            tunnelState.logs.find((l) => /permission denied|refused|timed out|could not resolve/i.test(l)) ||
            (code ? `SSH exited with code ${code}` : 'SSH tunnel closed before receiving URL');
          if (fallbackToLhrIfPossible(tailMsg)) return;
          tunnelState.status = 'error';
          tunnelState.statusMessage = null;
          tunnelState.error = tailMsg;
        }
        finish();
        if (tunnelState.desired) {
          scheduleReconnect();
        }
      }
    });

    startupTimeout(() => {
      if (!resolved && !tunnelState.active && tunnelState.status === 'starting') {
        if (fallbackToLhrIfPossible('Connection timeout')) return;
        tunnelState.statusMessage = null;
        tunnelState.error = 'Timed out waiting for tunnel URL (retrying in background)';
        finish();
      }
    }, 10_000);
  });
}

function findNewestSourceMtimeMs(dirPath) {
  let maxMs = 0;
  try {
    const entries = fs.readdirSync(dirPath, { withFileTypes: true });
    for (let i = 0; i < entries.length; i += 1) {
      const entry = entries[i];
      const fullPath = path.join(dirPath, entry.name);
      if (entry.isDirectory()) {
        const subMax = findNewestSourceMtimeMs(fullPath);
        if (subMax > maxMs) maxMs = subMax;
      } else if (entry.isFile()) {
        const mtime = fs.statSync(fullPath).mtimeMs;
        if (mtime > maxMs) maxMs = mtime;
      }
    }
  } catch {
    // ignore missing folders
  }
  return maxMs;
}

let inFlightDistBuildPromise = null;

/**
 * Ensures `dist/` exists and reflects the latest `index.html` & `src/` files before
 * exposing the standalone server over an external SSH tunnel.
 * Forwarding Vite Dev Server (`:5173`) over `localhost.run` causes ~400 unbundled module
 * waterfall requests and HMR WebSocket reload loops on smartphones; serving `dist/`
 * from `:8088` delivers 6 compressed chunks in ~1 second.
 */
export async function ensureFreshDistBuild() {
  if (inFlightDistBuildPromise) {
    return inFlightDistBuildPromise;
  }

  const distIndexPath = path.join(DIST_DIR, 'index.html');
  let distMtimeMs = 0;
  try {
    if (fs.existsSync(distIndexPath)) {
      distMtimeMs = fs.statSync(distIndexPath).mtimeMs;
    }
  } catch {
    distMtimeMs = 0;
  }

  const rootIndexPath = path.join(ROOT_DIR, 'index.html');
  const rootIndexMtime = fs.existsSync(rootIndexPath) ? fs.statSync(rootIndexPath).mtimeMs : 0;
  const newestSrcMtime = Math.max(rootIndexMtime, findNewestSourceMtimeMs(path.join(ROOT_DIR, 'src')));

  // Rebuild only if `dist/index.html` is missing or older than source edits (> 1s tolerance)
  if (distMtimeMs > 0 && newestSrcMtime <= distMtimeMs + 1000) {
    return true;
  }

  const viteCliPath = path.join(ROOT_DIR, 'node_modules', 'vite', 'bin', 'vite.js');
  if (!fs.existsSync(viteCliPath)) {
    return distMtimeMs > 0;
  }

  inFlightDistBuildPromise = new Promise((resolve) => {
    distBuildChild = execFile(
      process.execPath,
      [viteCliPath, 'build'],
      { cwd: ROOT_DIR, windowsHide: true, timeout: 90_000 },
      (err) => {
        inFlightDistBuildPromise = null;
        distBuildChild = null;
        if (err) {
          resolve(fs.existsSync(distIndexPath));
          return;
        }
        resolve(true);
      },
    );
  });

  return inFlightDistBuildPromise;
}

export async function startTunnel(targetPort = 8088, rotateToken = false, rawProvider = 'serveo') {
  if (process.env.NODE_TEST_CONTEXT) throw new Error('External tunnels are disabled in tests. Use a mock transport.');
  const provider = normalizeTunnelProvider(rawProvider);

  if (rotateToken) {
    rotateMasterKey();
    if (
      tunnelState.active &&
      tunnelState.url &&
      tunnelState.targetPort === targetPort &&
      tunnelState.provider === provider
    ) {
      return refreshActiveTunnelPairing();
    }
  }
  if (
    tunnelState.status === 'starting' ||
    (tunnelState.active &&
      tunnelState.url &&
      tunnelState.targetPort === targetPort &&
      tunnelState.provider === provider &&
      !rotateToken)
  ) {
    return getTunnelStatus(true);
  }

  await stopTunnel();
  tunnelState.desired = true;
  tunnelState.requestedProvider = provider;
  tunnelState.provider = provider;
  tunnelState.status = 'starting';
  tunnelState.statusMessage = null;
  tunnelState.error = null;
  tunnelState.logs = [];

  if (provider === 'cloudflare') {
    return spawnCloudflareTunnel(targetPort, { allowFallback: true });
  }
  return spawnSshTunnel(targetPort, provider, { allowFallback: provider === 'serveo' });
}

process.on('exit', () => {
  if (tunnelState.childProcess) {
    try {
      tunnelState.childProcess.kill();
    } catch {
      // ignore
    }
  }
});


