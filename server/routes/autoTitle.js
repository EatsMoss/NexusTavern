import { Router } from 'express';
import { respondHttpError } from '../utils/httpErrorHandler.js';
import { respondStoredDataError } from '../utils/storedJson.js';
import {
  readAutoTitleConfig,
  saveAutoTitleConfig,
  resetAutoTitleConfig,
} from '../services/autoTitleStore.js';
import { recordConsoleLog } from '../services/consoleLogger.js';

export const autoTitleRouter = Router();

/**
 * GET /api/auto-title
 * Returns current Chat Auto-Title built-in plugin configuration.
 */
autoTitleRouter.get('/', (_req, res) => {
  try {
    const config = readAutoTitleConfig();
    res.json({ ok: true, config });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

/**
 * PUT /api/auto-title
 * Atomically updates Chat Auto-Title settings and prompt configuration.
 */
autoTitleRouter.put('/', async (req, res) => {
  try {
    const config = await saveAutoTitleConfig(req.body || {});
    recordConsoleLog({
      category: 'change',
      level: 'info',
      scope: 'Chat Auto-Title',
      title: 'Updated Chat Auto-Title configuration',
      summary: `Enabled: ${config.enabled ? 'ON' : 'OFF'} • Initial: #${config.initialAiMessageNumber} • Periodic: ${config.periodicUpdateEnabled ? `every ${config.periodicUpdateInterval} AI msgs` : 'OFF'}`,
    });
    res.json({ ok: true, config });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

/**
 * POST /api/auto-title/reset
 * Restores factory default Chat Auto-Title prompts and thresholds.
 */
autoTitleRouter.post('/reset', async (req, res) => {
  try {
    const config = await resetAutoTitleConfig(req.body || {});
    recordConsoleLog({
      category: 'change',
      level: 'info',
      scope: 'Chat Auto-Title',
      title: 'Restored Chat Auto-Title defaults',
      summary: `Enabled: ${config.enabled ? 'ON' : 'OFF'} • Initial: #${config.initialAiMessageNumber}`,
    });
    res.json({ ok: true, config });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});
