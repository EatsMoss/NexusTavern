import { Router } from 'express';
import {
  saveDecisionTarget, selectDecisionConnection,
} from '../services/apiHubStore.js';
import {
  byId, byProvider, checkProvider, decide, DecisionError, listModels,
  resolveTarget,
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

function settings(body, saved, provider = saved?.provider ?? body?.provider) {
  checkProvider(provider);
  if (body?.provider !== undefined && body.provider !== provider) {
    throw new DecisionError('The connection uses a different provider.');
  }
  return {
    provider, name: body?.name ?? saved?.name,
    ...resolveTarget(body, saved),
  };
}

async function discover(body, saved, provider, res) {
  checkProvider(provider);
  if (body?.provider !== undefined && body.provider !== provider) {
    throw new DecisionError('The connection uses a different provider.');
  }
  const target = resolveTarget(body, saved, true);
  const models = await listModels(provider, target, cancellation(res));
  res.json({ models });
}

export function decisionSettings(provider) {
  const router = Router();
  router.get('/status', (_req, res) => res.json(status(byProvider(provider))));
  router.put('/config', async (req, res) => {
    const saved = byProvider(provider);
    const target = settings(req.body, saved, provider);
    await saveDecisionTarget(saved?.id ?? null, target);
    res.json(status(target));
  });
  router.delete('/config', async (_req, res) => {
    const saved = byProvider(provider);
    if (saved) await saveDecisionTarget(saved.id, null);
    res.json(status(null));
  });
  router.post('/models', (req, res) =>
    discover(req.body, byProvider(provider), provider, res));
  router.use(handleError);
  return router;
}

export function decisionRouter() {
  const router = Router();
  for (const provider of ['gemini', 'openai']) {
    router.use(`/decisions/${provider}`, decisionSettings(provider));
  }
  const connections = '/decisions/connections';
  router.post(connections, async (req, res) => {
    res.json(await saveDecisionTarget(null, settings(req.body)));
  });
  router.route(`${connections}/:id`)
    .get((req, res) => {
      const saved = byId(req.params.id);
      const { id, provider, name } = saved;
      res.json({ id, provider, name, ...status(saved) });
    })
    .put(async (req, res) => {
      const saved = byId(req.params.id);
      res.json(await saveDecisionTarget(saved.id, settings(req.body, saved)));
    })
    .delete(async (req, res) => {
      res.json(await saveDecisionTarget(byId(req.params.id).id, null));
    });
  router.post('/decisions/models', (req, res) => {
    const id = req.body?.connectionId;
    const saved = id === undefined ? null : byId(id);
    return discover(req.body, saved, saved?.provider ?? req.body?.provider, res);
  });
  router.post('/decisions/select', async (req, res) => {
    const { connectionId, provider } = req.body || {};
    const saved = connectionId === undefined
      ? byProvider(provider) : byId(connectionId, provider);
    if (!saved) throw new DecisionError('Decision connection not found.', 404);
    res.json(await selectDecisionConnection(saved.id));
  });
  router.post('/decide', async (req, res) => {
    res.json(await decide(req.body, cancellation(res)));
  });
  router.use(handleError);
  return router;
}
