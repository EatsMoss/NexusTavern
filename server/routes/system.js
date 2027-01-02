import { respondHttpError } from '../utils/httpErrorHandler.js';
import { respondStoredDataError } from '../utils/storedJson.js';
import fs from 'node:fs';
import path from 'node:path';
import { Router } from 'express';
import { APP_VERSION } from '../../src/core/appVersion.js';
import { getLanAddresses } from '../utils/network.js';
import {
  isLocalHostRequest,
  encryptJsonPayload,
  rotateMasterKey,
} from '../utils/auth.js';
import {
  DEFAULT_USER_DIR,
  DIST_DIR,
  ensureUserDirectories,
  countFilesInUserDir,
} from '../utils/paths.js';
import {
  getTunnelStatus,
  startTunnel,
  stopTunnel,
  buildPairingUrl,
  generateQrSvg,
  refreshActiveTunnelPairing,
  ensureFreshDistBuild,
} from '../services/tunnel.js';
import { readSession, saveSession } from '../services/sessionStore.js';
import { modelIconStore } from '../services/modelIconStore.js';
import {
  recordConsoleLog,
  getConsoleLogsSnapshot,
  clearConsoleLogs,
  subscribeConsoleLogs,
} from '../services/consoleLogger.js';

export const systemRouter = Router();

systemRouter.get('/model-icons', async (req, res, next) => {
  try {
    const { version, icons } = await modelIconStore.getSnapshot();
    const clientVersion = typeof req.query?.version === 'string' ? req.query.version.trim() : '';
    if (clientVersion && version && clientVersion === version) {
      res.json({ ok: true, version, unchanged: true });
      return;
    }
    res.json({ ok: true, version, icons });
  } catch (error) { next(error); }
});

systemRouter.post('/model-icons/refresh', async (req, res, next) => {
  try {
    const { version, icons } = await modelIconStore.refresh();
    const rawVersion = req.body?.version ?? req.query?.version;
    const clientVersion = typeof rawVersion === 'string' ? rawVersion.trim() : '';
    if (clientVersion && version && clientVersion === version) {
      res.json({ ok: true, version, unchanged: true });
      return;
    }
    res.json({ ok: true, version, icons });
  } catch (error) { next(error); }
});

async function buildLanPayloadList(isLocalHost, serverPort, clientPort) {
  const rawList = getLanAddresses();
  const devLanEnabled = process.env.npm_lifecycle_event === 'dev:lan';
  return Promise.all(
    rawList.map(async (item) => {
      const serverUrl = `http://${item.address}:${serverPort}`;
      const devUrl = devLanEnabled ? `http://${item.address}:${clientPort}` : null;
      if (!isLocalHost) {
        return {
          ...item,
          serverUrl,
          devUrl,
        };
      }
      const authorizedServerUrl = buildPairingUrl(serverUrl);
      const authorizedDevUrl = devUrl ? buildPairingUrl(devUrl) : null;
      const [serverQrSvg, devQrSvg] = await Promise.all([
        generateQrSvg(authorizedServerUrl),
        authorizedDevUrl ? generateQrSvg(authorizedDevUrl) : null,
      ]);
      return {
        ...item,
        serverUrl,
        devUrl,
        authorizedServerUrl,
        authorizedDevUrl,
        serverQrSvg,
        devQrSvg,
      };
    }),
  );
}

systemRouter.get('/status', async (req, res) => {
  const directories = ensureUserDirectories();
  const serverPort = Number(process.env.NEXUSTAVERN_SERVER_PORT) || 8088;
  const clientPort = Number(process.env.NEXUSTAVERN_CLIENT_PORT) || 5173;
  const isLocalHost = isLocalHostRequest(req);
  const hasDistBuild = fs.existsSync(path.join(DIST_DIR, 'index.html'));
  const lanAddresses = await buildLanPayloadList(isLocalHost, serverPort, clientPort);

  res.json({
    ok: true,
    app: 'NexusTavern',
    version: APP_VERSION,
    timestamp: new Date().toISOString(),
    serverPort,
    clientPort,
    devLanEnabled: process.env.npm_lifecycle_event === 'dev:lan',
    hasDistBuild,
    isLocalHost,
    security: {
      qrTokenProtected: true,
      secretsIsolatedOnServer: true,
    },
    tunnel: getTunnelStatus(isLocalHost),
    lanAddresses,
    storage: {
      root: DEFAULT_USER_DIR,
      totalDirectories: directories.length,
      readyDirectories: directories.filter((d) => d.exists).length,
      directories,
      counts: {
        characters: countFilesInUserDir('characters', ['.png', '.json']),
        personas: countFilesInUserDir('User Avatars', ['.png', '.jpg', '.jpeg', '.webp']),
        backgrounds: countFilesInUserDir('backgrounds', ['.png', '.jpg', '.jpeg', '.webp', '.gif', '.avif']),
        openaiPresets: countFilesInUserDir('OpenAI Settings', ['.json', '.settings']),
        textgenPresets: countFilesInUserDir('TextGen Settings', ['.json', '.settings']),
        worlds: countFilesInUserDir('worlds', ['.json']),
        themes: countFilesInUserDir('themes', ['.json']),
      },
    },
  });
});

systemRouter.post('/tunnel/start', async (req, res) => {
  if (!isLocalHostRequest(req)) {
    return res.status(403).json({ ok: false, error: 'Tunnel management is restricted to the host PC.' });
  }
  try {
    const serverPort = Number(process.env.NEXUSTAVERN_SERVER_PORT) || 8088;
    const requestedPort = Number(req.body?.targetPort);
    if (requestedPort && requestedPort !== serverPort) {
      return res.status(400).json({ ok: false, error: 'Internet tunnels can only target the standalone server.' });
    }
    // Never fall back to exposing Vite if the standalone frontend cannot be built.
    const effectivePort = serverPort;
    const distReady = await ensureFreshDistBuild();
    if (req.shutdownSignal?.aborted) {
      return res.status(503).json({ ok: false });
    }
    if (req.operationSignal?.aborted) return;
    if (!distReady && !fs.existsSync(path.join(DIST_DIR, 'index.html'))) {
      return res.status(503).json({ ok: false, error: 'Build the standalone frontend before starting an internet tunnel.' });
    }

    const rotate = Boolean(req.body?.rotateToken);
    const provider = req.body?.provider || 'serveo';
    const status = await startTunnel(effectivePort, rotate, provider);
    const engineLabel =
      status?.provider === 'cloudflare'
        ? 'Cloudflare Tunnel'
        : status?.provider === 'lhr'
          ? 'localhost.run Tunnel'
          : 'Serveo Tunnel';
    recordConsoleLog({
      category: 'system',
      level: status?.active ? 'success' : 'warning',
      scope: 'Tunnel',
      title: status?.active ? `${engineLabel} started` : `${engineLabel} connecting`,
      summary:
        status?.publicUrl ||
        status?.error ||
        `Forwarding port ${effectivePort} via ${engineLabel}`,
      badges: [
        {
          label:
            status?.provider === 'cloudflare'
              ? 'Cloudflare HTTP/2'
              : status?.provider === 'lhr'
                ? 'localhost.run'
                : 'Serveo Fast SSH',
          tone: status?.active ? 'ok' : 'neutral',
        },
        { label: `Port ${effectivePort}`, tone: status?.active ? 'ok' : 'neutral' },
      ],
    });
    res.json({ ok: true, tunnel: status });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    recordConsoleLog({
      category: 'error',
      level: 'error',
      scope: 'Tunnel',
      title: 'Failed to start SSH Tunnel',
      summary: err.message,
    });
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

systemRouter.post('/auth/rotate', async (req, res) => {
  if (!isLocalHostRequest(req)) {
    return res.status(403).json({ ok: false, error: 'Key rotation is restricted to the host PC.' });
  }
  try {
    const serverPort = Number(process.env.NEXUSTAVERN_SERVER_PORT) || 8088;
    const clientPort = Number(process.env.NEXUSTAVERN_CLIENT_PORT) || 5173;
    rotateMasterKey();
    const tunnel = await refreshActiveTunnelPairing();
    const lanAddresses = await buildLanPayloadList(true, serverPort, clientPort);
    recordConsoleLog({
      category: 'system',
      level: 'info',
      scope: 'Security',
      title: 'Pairing key rotated',
      summary: 'All previous QR pairing links have been invalidated.',
    });
    res.json({ ok: true, tunnel, lanAddresses });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

systemRouter.post('/tunnel/stop', async (req, res) => {
  if (!isLocalHostRequest(req)) {
    return res.status(403).json({ ok: false, error: 'Tunnel management is restricted to the host PC.' });
  }
  try {
    const status = await stopTunnel();
    recordConsoleLog({
      category: 'system',
      level: 'info',
      scope: 'Tunnel',
      title: 'SSH Tunnel stopped',
    });
    res.json({ ok: true, tunnel: status });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});


/**
 * GET /api/system/session
 * Returns the persisted UI session pointer used to restore the last opened chat on boot.
 */
systemRouter.get('/session', (_req, res) => {
  try {
    const session = readSession();
    res.json({ ok: true, session });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

/**
 * PUT /api/system/session
 * Partially updates persisted UI session state (`lastChat`, `lastChats`, `uiState`, `presetDraft`).
 */
systemRouter.put('/session', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const patch = {};
    if ('lastChat' in body) patch.lastChat = body.lastChat;
    if ('lastChats' in body) patch.lastChats = body.lastChats;
    if ('uiState' in body) patch.uiState = body.uiState;
    if ('presetDraft' in body) patch.presetDraft = body.presetDraft;
    if ('worldDraft' in body) patch.worldDraft = body.worldDraft;
    if ('preAutoSwitchPresets' in body) patch.preAutoSwitchPresets = body.preAutoSwitchPresets;
    if ('onboardingDismissed' in body) patch.onboardingDismissed = body.onboardingDismissed;
    const session = await saveSession(patch);
    res.json({ ok: true, session });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

/**
 * GET /api/system/logs
 * Returns buffered console output entries (`afterSeq` optional).
 */
systemRouter.get('/logs', (req, res) => {
  const afterSeq = Number(req.query.afterSeq) || 0;
  const snapshot = getConsoleLogsSnapshot({ afterSeq });
  res.json({ ok: true, ...snapshot });
});

/**
 * POST /api/system/logs/clear
 * Clears the in-memory console log buffer and notifies open console drawers.
 */
systemRouter.post('/logs/clear', (_req, res) => {
  const result = clearConsoleLogs();
  res.json({ ok: true, ...result });
});

/**
 * POST /api/system/logs/client
 * Records a workspace change or important UI event emitted by the frontend.
 */
systemRouter.post('/logs/client', (req, res) => {
  const {
    category = 'change',
    level = 'info',
    scope = 'Workspace',
    title = 'Workspace event',
    summary = '',
    badges = [],
    details = null,
  } = req.body || {};
  const allowedCategories = ['change', 'system', 'error'];
  const safeCategory = allowedCategories.includes(category) ? category : 'change';
  const entry = recordConsoleLog({
    category: safeCategory,
    level,
    scope,
    title,
    summary,
    badges,
    details,
  });
  res.json({ ok: true, entry });
});

/**
 * POST & GET /api/system/logs/stream
 * Live SSE stream of console events (compatible with `apiFetchSse` + E2EE tunnel).
 */
function handleLogsSseStream(req, res) {
  const useE2EE = req.headers['x-bb-e2ee'] === '1';
  const allowE2eeComp = req.headers['x-bb-e2ee-comp'] === 'gzip';
  const afterSeq = Number(req.body?.afterSeq ?? req.query?.afterSeq ?? 0) || 0;
  const clientBootId = String(req.body?.bootId ?? req.query?.bootId ?? '');

  res.status(200);
  res.setHeader('Content-Type', 'text/event-stream; charset=utf-8');
  res.setHeader('Cache-Control', 'no-cache, no-transform');
  res.setHeader('Connection', 'keep-alive');
  res.setHeader('X-Accel-Buffering', 'no');
  if (typeof res.flushHeaders === 'function') {
    res.flushHeaders();
  }

  const writeSse = (payload) => {
    if (res.writableEnded || res.destroyed) return;
    try {
      const wire = useE2EE
        ? encryptJsonPayload(payload, { allowCompression: allowE2eeComp })
        : payload;
      res.write(`data: ${JSON.stringify(wire)}\n\n`);
    } catch {
      // socket closed mid-write; cleanup runs on close/error
    }
  };

  const initial = getConsoleLogsSnapshot({ afterSeq, bootId: clientBootId });
  writeSse({
    type: 'snapshot',
    bootId: initial.bootId,
    entries: initial.entries,
    latestSeq: initial.latestSeq,
  });

  const unsubscribe = subscribeConsoleLogs((evt) => {
    writeSse(evt);
  });

  const cleanup = () => {
    clearInterval(heartbeat);
    unsubscribe();
    req.off('aborted', cleanup);
    res.off('close', cleanup);
    res.off('error', cleanup);
  };

  const heartbeat = setInterval(() => {
    if (res.writableEnded || res.destroyed) {
      cleanup();
      return;
    }
    try {
      res.write(': ping\n\n');
    } catch {
      cleanup();
    }
  }, 20000);

  req.on('aborted', cleanup);
  res.on('close', cleanup);
  res.on('error', cleanup);
}

systemRouter.post('/logs/stream', handleLogsSseStream);
systemRouter.get('/logs/stream', handleLogsSseStream);


