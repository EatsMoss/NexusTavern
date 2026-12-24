import { Router } from 'express';
import { readDecisionTarget, saveDecisionTarget } from '../services/apiHubStore.js';
import {
  decide, DecisionError, listModels, resolveTarget,
} from '../services/decisions.js';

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

function handleError(err, _req, res, _next) {
  if (res.destroyed) return;
  if (err instanceof DecisionError) {
    return res.status(err.status).json({ error: err.message });
  }
  res.status(500).json({ error: 'Decision settings unavailable.' });
}

export function decisionSettings(
  provider, read = readDecisionTarget, save = saveDecisionTarget,
) {
  const router = Router();
  router.get('/status', (_req, res) => res.json(status(read(provider))));
  router.put('/config', async (req, res) => {
    const target = resolveTarget(req.body, read(provider));
    await save(provider, target);
    res.json(status(target));
  });
  router.delete('/config', async (_req, res) => {
    await save(provider, null);
    res.json(status(null));
  });
  router.post('/models', async (req, res) => {
    const target = resolveTarget(req.body, read(provider), true);
    const models = await listModels(provider, target, cancellation(res));
    res.json({ models });
  });
  router.use(handleError);
  return router;
}

export function decisionRouter(read = readDecisionTarget, save = saveDecisionTarget) {
  const router = Router();
  for (const provider of ['gemini', 'openai']) {
    router.use(`/decisions/${provider}`, decisionSettings(provider, read, save));
  }
  router.post('/decide', async (req, res) => {
    res.json(await decide(req.body, cancellation(res), read));
  });
  router.use(handleError);
  return router;
}
