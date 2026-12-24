import { Router } from 'express';
import {
  APIConnectionError, APIError, APITimeoutError, TypeSafeError,
} from '@typesafe-ai/sdk';
import { readTypeSafeTarget, saveTypeSafeTarget } from '../services/apiHubStore.js';
import {
  InputError, decide, listModels, resolveTarget,
} from '../services/typeSafe.js';

function status(target) {
  return {
    baseURL: target?.baseURL ?? '',
    defaultModel: target?.defaultModel ?? '',
    hasKey: Boolean(target?.apiKey),
  };
}

function cancellation(res) {
  const controller = new AbortController();
  res.once('close', () => controller.abort());
  return controller.signal;
}

export function createTypeSafeRouter(
  read = readTypeSafeTarget, save = saveTypeSafeTarget,
) {
  const router = Router();


  router.get('/status', (_req, res) => res.json(status(read())));
  router.put('/config', async (req, res) => {
    const target = resolveTarget(req.body, read());
    await save(target);
    res.json(status(target));
  });
  router.delete('/config', async (_req, res) => {
    await save(null);
    res.json(status(null));
  });
  router.post('/models', async (req, res) => {
    const models = await listModels(req.body, read(), cancellation(res));
    res.json({ models });
  });
  router.post('/decide', async (req, res) => {
    const { state, questions } = req.body;
    res.json(await decide({ state, questions }, cancellation(res), read()));
  });

  router.use((err, _req, res, _next) => {
    if (err instanceof InputError) {
      res.status(400).json({ error: err.message });
    } else if (err instanceof APITimeoutError) {
      res.status(504).json({ error: 'The decision server timed out.' });
    } else if (err instanceof APIError) {
      res.status(err.status === 429 ? 429 : 502).json({
        error: `The decision server returned HTTP ${err.status}.`,
      });
    } else if (err instanceof TypeSafeError && !(err instanceof APIConnectionError)) {
      res.status(400).json({ error: 'Invalid TypeSafe request.' });
    } else {
      res.status(502).json({ error: 'Check the connection and SDK response.' });
    }
  });
  return router;
}

export const typeSafeRouter = createTypeSafeRouter();
