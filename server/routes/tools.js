import { respondHttpError } from '../utils/httpErrorHandler.js';
import { respondStoredDataError } from '../utils/storedJson.js';
import { Router } from 'express';
import { toolsStore } from '../services/toolsStore.js';
import { createComfyStore } from '../services/comfyStore.js';
import { describeComfyToolAvailability } from '../../src/core/comfyui/toolAvailability.js';

export function createToolsRouter({ store = toolsStore, comfyStore = createComfyStore() } = {}) {
  const router = Router();
  const availableTools = async () => describeComfyToolAvailability(await comfyStore.read());
  router.get('/', async (_req, res) => {
    try { res.json({ ok: true, config: await store.read(), availableTools: await availableTools() }); }
    catch (error) {
    if (respondStoredDataError(error, res)) return; respondHttpError(error, res, { fallbackStatus: 500 }); }
  });
  router.put('/', async (req, res) => {
    if (typeof req.body?.enabled !== 'boolean' || Object.keys(req.body).some((key) => key !== 'enabled')) {
      return res.status(400).json({ ok: false, error: 'Expected only a boolean enabled setting' });
    }
    try {
      const configured = await availableTools();
      res.json({ ok: true, config: await store.update(req.body.enabled), availableTools: configured });
    }
    catch (error) {
    if (respondStoredDataError(error, res)) return; respondHttpError(error, res, { fallbackStatus: 500 }); }
  });
  return router;
}

export const toolsRouter = createToolsRouter();