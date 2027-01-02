import fs from 'node:fs';
import path from 'node:path';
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
import { autoTitleRouter } from './routes/autoTitle.js';
import { comfyuiRouter } from './routes/comfyui.js';
import { toolsRouter } from './routes/tools.js';
import { stImportRouter } from './routes/stImport.js';
import { customizationRouter } from './routes/customization.js';
import { worldsRouter } from './routes/worlds.js';
import { mediaRouter } from './routes/media.js';
import { assistantRouter } from './routes/assistant.js';
import { createPluginsRouter } from './routes/plugins.js';
import { PLUGIN_HTTP_BODY_MAX_BYTES } from '../src/core/plugins/resourceLimits.js';
import { createPluginPolicyStore } from './services/pluginPolicyStore.js';
import { createPluginIntegrationRuntime } from './services/pluginIntegrationRuntime.js';
import { authorizeRequest, decryptRequestBody, isProtectedRequestPath } from './utils/auth.js';
import { createOriginPolicy, createOriginGuard } from './utils/requestOrigin.js';
import { noReferrerPolicy } from './utils/referrerPolicy.js';
import { httpErrorHandler, errorResponseContract, notFoundHandler } from './utils/httpErrorHandler.js';
import { validateApiRequest, requestDeadline } from './utils/requestValidation.js';
import { httpCompressionMiddleware } from './utils/httpCompression.js';
import { getTunnelStatus } from './services/tunnel.js';
import {
  ROOT_DIR,
  DEFAULT_USER_DIR,
  DIST_DIR,
} from './utils/paths.js';

/** Configure HTTP without listeners, seeding, migrations, browser or tunnel startup. */
export function createApp({ serverPort = 8088, clientPort = 5173, jsonLimit = '50mb',
  requestTimeoutMs = 120_000, lifecycle, configureRoutes, pluginPolicyStore = createPluginPolicyStore(),
  pluginIntegrations } = {}) {
  const app = express();
  // Inert composition: no discovery, external code, background timers, connections or storage writes.
  const integrations = pluginIntegrations ?? createPluginIntegrationRuntime({ lifecycle,
    getSafeMode: () => pluginPolicyStore.read().safeMode });
  app.locals.pluginIntegrations = integrations;
  app.disable('x-powered-by');
  // Ignore a late JSON continuation after a deadline has already sent the response.
  app.use((_req, res, next) => {
    const json = res.json.bind(res);
    res.json = (body) => res.writableEnded || res.destroyed ? res : json(body);
    next();
  });

  const isAllowedOrigin = createOriginPolicy({
    serverPort,
    clientPort,
    getTunnelUrl: () => getTunnelStatus(false).url,
  });

  app.use(noReferrerPolicy);
  app.use(errorResponseContract);
  app.use(createOriginGuard(isAllowedOrigin));

  app.use(
    cors((req, callback) => callback(null, {
      origin: isAllowedOrigin(req.headers.origin, req),
      methods: ['GET', 'POST', 'PUT', 'PATCH', 'DELETE', 'OPTIONS'],
      allowedHeaders: ['Content-Type', 'X-BB-Auth', 'X-BB-E2EE', 'X-BB-E2EE-Comp'],
    })),
  );
  app.use(httpCompressionMiddleware);
  app.use(authorizeRequest);
  if (lifecycle) app.use(lifecycle.middleware);
  app.use(requestDeadline(requestTimeoutMs));
  // Local ZIP review carries base64; do not raise unrelated API body limits.
  app.use('/api/plugins', express.json({ limit: PLUGIN_HTTP_BODY_MAX_BYTES }));
  app.use(express.json({ limit: jsonLimit }));
  app.use(decryptRequestBody);
  app.use('/api', validateApiRequest);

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
    if (!req.path.startsWith('/thumbnails') && !req.path.startsWith('/media/thumb')) {
      res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
      res.setHeader('Pragma', 'no-cache');
    }
    return next();
  });

  configureRoutes?.(app);
  app.use('/api/system', systemRouter);
  app.use('/api/characters', charactersRouter);
  app.use('/api/personas', personasRouter);
  app.use('/api/chats', chatsRouter);
  app.use('/api/presets', presetsRouter);
  app.use('/api/hub', apiHubRouter);
  app.use('/api/regex', regexRouter);
  app.use('/api/refusal-catcher', refusalRouter);
  app.use('/api/message-recap', recapRouter);
  app.use('/api/auto-title', autoTitleRouter);
  app.use('/api/comfyui', comfyuiRouter);
  app.use('/api/tools', toolsRouter);
  app.use('/api/st-import', stImportRouter);
  app.use('/api/customization', customizationRouter);
  app.use('/api/worlds', worldsRouter);
  app.use('/api/media', mediaRouter);
  app.use('/api/assistant', assistantRouter);
  app.use('/api/plugins', createPluginsRouter({ store: pluginPolicyStore, integrations, lifecycle }));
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
      isProtectedRequestPath(req.path) ||
      /^\/assets(?:\/|$)/i.test(req.path)
    ) {
      return next();
    }
    res.setHeader('Cache-Control', 'no-store, no-cache, must-revalidate');
    return res.sendFile(distIndex);
  });

  app.use(notFoundHandler);
  app.use(httpErrorHandler);
  return app;
}
