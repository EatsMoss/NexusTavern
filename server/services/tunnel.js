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

const ANSI_ESCAPE_REGEX = /\x1B\[[0-9;]*[a-zA-Z]/g;
const LHR_URL_REGEX = /https:\/\/[a-zA-Z0-9-]+(?:\.[a-zA-Z0-9-]+)*\.lhr\.life\b/i;
const SSH_KEY_PATH = path.join(DEFAULT_USER_DIR, 'user', 'tunnel_ed25519');
const qrSvgCache = new Map();

export function extractTunnelPublicUrl(rawText = '') {
  const clean = String(rawText || '').replace(ANSI_ESCAPE_REGEX, '');
  const match = clean.match(LHR_URL_REGEX);
  return match ? match[0] : null;
}

export function buildPairingUrl(baseUrl) {
  if (!baseUrl) return null;
  const cleanBase = String(baseUrl).replace(/\/+$/, '');
  const masterKey = getMasterKeyHex();
  const authId = getDerivedAuthId();
  return `${cleanBase}/#bbkey=${masterKey}&bbauth=${authId}`;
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
  status: 'idle', // 'idle' | 'starting' | 'online' | 'reconnecting' | 'error'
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
    status: tunnelState.status,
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
  if (tunnelState.reconnectTimer) {
    clearTimeout(tunnelState.reconnectTimer);
    tunnelState.reconnectTimer = null;
  }
  if (tunnelState.childProcess) {
    const proc = tunnelState.childProcess;
    tunnelState.childProcess = null;
    try {
      proc.kill();
    } catch {
      // ignore kill error
    }
  }
  tunnelState.active = false;
  tunnelState.status = 'idle';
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
      spawnSshTunnel(tunnelState.targetPort);
    }
  }, 2500);
}

function spawnSshTunnel(targetPort) {
  const targetUrl = `http://127.0.0.1:${targetPort}`;
  tunnelState.targetPort = targetPort;
  tunnelState.targetUrl = targetUrl;

  return new Promise((resolve) => {
    let resolved = false;

    const finish = () => {
      if (!resolved) {
        resolved = true;
        resolve(getTunnelStatus(true));
      }
    };

    const activateUrl = async (publicUrl) => {
      if (tunnelState.active && tunnelState.url === publicUrl) return;
      const authUrl = buildPairingUrl(publicUrl);
      tunnelState.url = publicUrl;
      tunnelState.authorizedUrl = authUrl;
      tunnelState.active = true;
      tunnelState.status = 'online';
      tunnelState.error = null;
      tunnelState.startedAt = new Date().toISOString();
      tunnelState.qrSvg = await generateQrSvg(authUrl);
      console.log(`\n  [NexusTavern Remote Tunnel] Mobile access ready: ${publicUrl}\n`);
      finish();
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

    sshArgs.push('-R', `80:127.0.0.1:${targetPort}`, 'nokey@localhost.run');

    const child = spawn('ssh', sshArgs, {
      windowsHide: true,
      stdio: ['ignore', 'pipe', 'pipe'],
    });

    tunnelState.childProcess = child;

    const handleOutput = (chunk) => {
      const text = chunk.toString('utf8');
      const cleanText = text.replace(ANSI_ESCAPE_REGEX, '');
      const lines = cleanText.split(/\r?\n/).map((s) => s.trim()).filter(Boolean);
      tunnelState.logs.push(...lines);
      if (tunnelState.logs.length > 30) {
        tunnelState.logs = tunnelState.logs.slice(-30);
      }

      const detectedUrl = extractTunnelPublicUrl(cleanText);
      if (detectedUrl) {
        activateUrl(detectedUrl);
      }
    };

    child.stdout.on('data', handleOutput);
    child.stderr.on('data', handleOutput);

    child.on('error', (err) => {
      tunnelState.active = false;
      tunnelState.status = 'error';
      tunnelState.error = err.message || 'Failed to start SSH tunnel';
      finish();
      scheduleReconnect();
    });

    child.on('exit', (code) => {
      if (tunnelState.childProcess === child) {
        tunnelState.childProcess = null;
        tunnelState.active = false;
        if (!tunnelState.url && tunnelState.status === 'starting') {
          const tailMsg =
            tunnelState.logs.find((l) => /permission denied|refused|timed out|could not resolve/i.test(l)) ||
            (code ? `SSH exited with code ${code}` : 'SSH tunnel closed before receiving URL');
          tunnelState.status = 'error';
          tunnelState.error = tailMsg;
        }
        finish();
        if (tunnelState.desired) {
          scheduleReconnect();
        }
      }
    });

    setTimeout(() => {
      if (!tunnelState.url && tunnelState.status === 'starting') {
        tunnelState.error = 'Timed out waiting for tunnel URL (retrying in background)';
        finish();
      }
    }, 12000);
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
    execFile(
      process.execPath,
      [viteCliPath, 'build'],
      { cwd: ROOT_DIR, windowsHide: true, timeout: 90_000 },
      (err) => {
        inFlightDistBuildPromise = null;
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

export async function startTunnel(targetPort = 8088, rotateToken = false) {
  if (rotateToken) {
    rotateMasterKey();
    if (tunnelState.active && tunnelState.url && tunnelState.targetPort === targetPort) {
      return refreshActiveTunnelPairing();
    }
  }
  if (
    tunnelState.status === 'starting' ||
    (tunnelState.active && tunnelState.url && tunnelState.targetPort === targetPort && !rotateToken)
  ) {
    return getTunnelStatus(true);
  }

  await stopTunnel();
  tunnelState.desired = true;
  tunnelState.status = 'starting';
  tunnelState.error = null;
  tunnelState.logs = [];

  return spawnSshTunnel(targetPort);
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


