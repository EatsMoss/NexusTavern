import fs from 'node:fs';
import path from 'node:path';
import { exec } from 'node:child_process';
import express from 'express';
import cors from 'cors';
import { systemRouter } from './routes/system.js';
import { charactersRouter, thumbnailsRouter } from './routes/characters.js';
import { personasRouter } from './routes/personas.js';
import { chatsRouter } from './routes/chats.js';
import { presetsRouter } from './routes/presets.js';
import { apiHubRouter } from './routes/apiHub.js';
import { regexRouter } from './routes/regex.js';
import { refusalRouter } from './routes/refusal.js';
import { recapRouter } from './routes/recap.js';
import { comfyuiRouter } from './routes/comfyui.js';
import { toolsRouter } from './routes/tools.js';
import { stImportRouter } from './routes/stImport.js';
import { customizationRouter } from './routes/customization.js';
import { worldsRouter } from './routes/worlds.js';
import { readCustomizationConfig } from './services/customizationStore.js';
import { getLanAddresses } from './utils/network.js';
import {
  ensurePortAvailableOrRestart,
  findListeningPidsOnPort,
  resolveProcessNameByPid,
  formatPortStartupError,
} from './utils/portGuard.js';
import { securityGuard } from './utils/auth.js';
import { httpCompressionMiddleware } from './utils/httpCompression.js';
import { getTunnelStatus } from './services/tunnel.js';
import { recordConsoleLog } from './services/consoleLogger.js';
import {
  ROOT_DIR,
  DEFAULT_USER_DIR,
  DIST_DIR,
  ensureUserDirectories,
} from './utils/paths.js';
import { ensureCleanLaunchDefaults } from './services/defaultWorkspaceSeeder.js';
import { migrateLegacyRegexRules } from './services/regexMigration.js';
import { recoverComfyJobs } from './services/comfyJobRecovery.js';

function openBrowser(url) {
  const platform = process.platform;
  if (platform === 'win32') {
    exec(`start "" "${url}"`);
  } else if (platform === 'darwin') {
    exec(`open "${url}"`);
  } else {
    exec(`xdg-open "${url}"`);
  }
}

const app = express();
const PORT = Number(process.env.NEXUSTAVERN_SERVER_PORT) || 8088;
const CLIENT_PORT = Number(process.env.NEXUSTAVERN_CLIENT_PORT) || 5173;
const PREVIEW_PORT = 4173;
const HOST = process.env.NEXUSTAVERN_HOST || '0.0.0.0';

const ALLOWED_LOCAL_PORTS = new Set([
  String(PORT),
  String(CLIENT_PORT),
  String(PREVIEW_PORT),
]);

const EXTRA_ALLOWED_ORIGINS = new Set(
  String(process.env.NEXUSTAVERN_ALLOWED_ORIGINS || '')
    .split(',')
    .map((s) => s.trim().replace(/\/+$/, '').toLowerCase())
    .filter(Boolean),
);

function isPrivateLanIpv4(hostname) {
  if (/^10\.\d{1,3}\.\d{1,3}\.\d{1,3}$/.test(hostname)) return true;
  if (/^192\.168\.\d{1,3}\.\d{1,3}$/.test(hostname)) return true;
  const m172 = hostname.match(/^172\.(\d{1,3})\.\d{1,3}\.\d{1,3}$/);
  if (m172) {
    const second = Number(m172[1]);
    return second >= 16 && second <= 31;
  }
  return false;
}

function isAllowedOrigin(rawOrigin, req = null) {
  if (!rawOrigin) return true;
  const normalized = String(rawOrigin).trim().replace(/\/+$/, '').toLowerCase();
  if (!normalized || normalized === 'null') return false;
  if (EXTRA_ALLOWED_ORIGINS.has(normalized)) return true;

  const activeTunnelUrl = getTunnelStatus(false).url;
  if (activeTunnelUrl && normalized === activeTunnelUrl.replace(/\/+$/, '').toLowerCase()) {
    return true;
  }

  let parsed;
  try {
    parsed = new URL(normalized);
  } catch {
    return false;
  }

  if (parsed.protocol !== 'http:' && parsed.protocol !== 'https:') {
    return false;
  }

  // Allow same-origin POST/PUT requests when the browser's Origin host matches the request Host / X-Forwarded-Host
  if (req && req.headers) {
    const reqHost = String(req.headers['x-forwarded-host'] || req.headers.host || '')
      .split(',')[0]
      .trim()
      .toLowerCase();
    if (reqHost && parsed.host.toLowerCase() === reqHost) {
      return true;
    }
  }

  const hostname = parsed.hostname;
  const effectivePort = parsed.port || (parsed.protocol === 'https:' ? '443' : '80');
  if (!ALLOWED_LOCAL_PORTS.has(effectivePort)) {
    return false;
  }

  if (
    hostname === 'localhost' ||
    hostname === '127.0.0.1' ||
    hostname === '[::1]' ||
    hostname === '::1'
  ) {
    return true;
  }

  if (isPrivateLanIpv4(hostname)) {
    return true;
  }

  const hostLanIps = getLanAddresses();
  return hostLanIps.some((item) => item.address === hostname);
}

ensureUserDirectories();
ensureCleanLaunchDefaults();
await migrateLegacyRegexRules();

app.use((req, res, next) => {
  const origin = req.headers.origin;
  if (origin && !isAllowedOrigin(origin, req)) {
    return res.status(403).json({
      ok: false,
      error: 'Cross-origin request blocked by NexusTavern Zero-Trust CORS policy.',
    });
  }
  return next();
});

app.use(
  cors({
    origin(origin, callback) {
      callback(null, isAllowedOrigin(origin));
    },
    methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
    allowedHeaders: ['Content-Type', 'X-BB-Auth', 'X-BB-E2EE', 'X-BB-E2EE-Comp'],
  }),
);
app.use(httpCompressionMiddleware);
app.use(express.json({ limit: '50mb' }));
app.use(securityGuard);

// Zero-Trust Static Asset Guard: block direct HTTP download of secrets.json, settings.json, raw .jsonl chats, and backups
const ALLOWED_STATIC_PREFIXES = [
  '/characters/',
  '/user avatars/',
  '/backgrounds/',
  '/thumbnails/',
  '/assets/',
  '/user/',
  '/themes/',
  '/.nexustavern/portraits/',
  '/.nexustavern/fonts/',
];

app.use('/user-data', (req, res, next) => {
  const decodedPath = decodeURIComponent(req.path || '').replace(/\\/g, '/').toLowerCase();
  const isAllowedMedia = ALLOWED_STATIC_PREFIXES.some((prefix) =>
    decodedPath.startsWith(prefix),
  );
  const isUserUploadedFile = decodedPath.startsWith('/user/files/');
  const isForbiddenFile =
    decodedPath.includes('secrets') ||
    (decodedPath.endsWith('.jsonl') && !isUserUploadedFile) ||
    decodedPath.endsWith('.settings') ||
    (decodedPath.endsWith('.json') &&
      !decodedPath.startsWith('/themes/') &&
      !isUserUploadedFile);

  if (!isAllowedMedia || isForbiddenFile) {
    return res.status(403).json({
      ok: false,
      error: 'Direct static access to configuration, chat, or secret files is forbidden (Zero-Trust Policy).',
    });
  }
  return next();
});

// Static access to user media assets (avatars, characters, backgrounds, thumbnails, .nexustavern/portraits & fonts)
app.use(
  '/user-data',
  express.static(DEFAULT_USER_DIR, {
    dotfiles: 'allow',
    maxAge: '1h',
    fallthrough: true,
  }),
);

// API Routes — disable heuristic HTTP caching on dynamic JSON endpoints (especially in Chromium)
app.use('/api', (req, res, next) => {
  if (!req.path.startsWith('/thumbnails')) {
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    res.setHeader('Pragma', 'no-cache');
  }
  return next();
});

app.use('/api/system', systemRouter);
app.use('/api/characters', charactersRouter);
app.use('/api/personas', personasRouter);
app.use('/api/chats', chatsRouter);
app.use('/api/presets', presetsRouter);
app.use('/api/hub', apiHubRouter);
app.use('/api/regex', regexRouter);
app.use('/api/refusal-catcher', refusalRouter);
app.use('/api/message-recap', recapRouter);
app.use('/api/comfyui', comfyuiRouter);
app.use('/api/tools', toolsRouter);
app.use('/api/st-import', stImportRouter);
app.use('/api/customization', customizationRouter);
app.use('/api/worlds', worldsRouter);
app.use('/api/thumbnails', thumbnailsRouter);

// Serve built frontend in production / standalone & remote tunnel mode
// Mounted unconditionally so on-demand `ensureFreshDistBuild()` works without restarting Express
const distAssetsDir = path.join(DIST_DIR, 'assets');
const staticAssetsMiddleware = express.static(distAssetsDir, {
  immutable: true,
  maxAge: '1y',
  fallthrough: false,
});
const staticRootMiddleware = express.static(DIST_DIR, {
  etag: false,
  lastModified: false,
  setHeaders(res, filePath) {
    if (filePath.endsWith('.html')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    }
  },
});

// Serve favicon explicitly in standalone / start.bat mode so SPA fallback never returns index.html for /favicon.ico
app.get('/favicon.ico', (_req, res, next) => {
  const distFavicon = path.join(DIST_DIR, 'favicon.ico');
  const publicFavicon = path.join(ROOT_DIR, 'public', 'favicon.ico');
  const targetFavicon = fs.existsSync(distFavicon)
    ? distFavicon
    : fs.existsSync(publicFavicon)
      ? publicFavicon
      : null;

  if (!targetFavicon) {
    return res.status(204).end();
  }

  res.setHeader('Cache-Control', 'public, max-age=86400');
  return res.sendFile(targetFavicon, (err) => {
    if (err && !res.headersSent) next(err);
  });
});

app.use('/assets', (req, res, next) => {
  if (!fs.existsSync(distAssetsDir)) return next();
  return staticAssetsMiddleware(req, res, next);
});

app.use((req, res, next) => {
  if (!fs.existsSync(DIST_DIR)) return next();
  return staticRootMiddleware(req, res, next);
});

app.get('/{*splat}', (req, res, next) => {
  const distIndex = path.join(DIST_DIR, 'index.html');
  if (
    !fs.existsSync(distIndex) ||
    req.path.startsWith('/api') ||
    req.path.startsWith('/user-data') ||
    req.path.startsWith('/assets/')
  ) {
    return next();
  }
  res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
  return res.sendFile(distIndex);
});

async function startServer() {
  const autoTerminateExisting = process.env.NEXUSTAVERN_AUTO_RECLAIM_PORT !== '0';
  const portCheck = await ensurePortAvailableOrRestart(PORT, HOST, {
    autoTerminateExisting,
  });
  if (!portCheck.ok) {
    console.error(portCheck.message);
    process.exit(1);
    return;
  }

  const httpServer = app.listen(PORT, HOST, () => {
    void recoverComfyJobs().catch(() => {
      recordConsoleLog({ category: 'system', level: 'warn', scope: 'ComfyUI',
        title: 'Image recovery could not read private checkpoints.', silentTerminal: true });
    });
    const lanList = getLanAddresses();
    console.log(`\n==================================================`);
    console.log(`  NexusTavern Server Core running on port ${PORT}`);
    console.log(`  Local PC:   http://localhost:${PORT}`);
    for (const net of lanList) {
      console.log(`  LAN (${net.interface}): http://${net.address}:${PORT}`);
    }
    console.log(`  User Data:  ${DEFAULT_USER_DIR}`);
    console.log(`==================================================\n`);

    recordConsoleLog({
      category: 'system',
      level: 'success',
      scope: 'Server',
      title: `NexusTavern Server Core ready on port ${PORT}`,
      summary: `User data directory: ${DEFAULT_USER_DIR}`,
      badges: [
        { label: `Port ${PORT}`, tone: 'ok' },
        ...(lanList.length > 0
          ? [{ label: `LAN ${lanList[0].address}`, tone: 'neutral' }]
          : []),
      ],
      silentTerminal: true,
    });

    if (process.argv.includes('--open')) {
      const custCfg = readCustomizationConfig();
      if (custCfg?.system?.autoOpenBrowser !== false) {
        openBrowser(`http://localhost:${PORT}`);
      }
    }
  });

  httpServer.on('error', (err) => {
    const pids = findListeningPidsOnPort(PORT);
    const blockingProcesses = pids.map((pid) => ({
      pid,
      name: resolveProcessNameByPid(pid),
    }));
    console.error(
      formatPortStartupError({
        port: PORT,
        host: HOST,
        code: err?.code || 'SERVER_LISTEN_ERROR',
        blockingProcesses,
        restartAttempted: true,
        detailMessage: err?.message || String(err),
      }),
    );
    process.exit(1);
  });
}

startServer();
