import { Router } from 'express';
import {
  decide, decisionFailure, listModels, resolveTarget,
} from '../services/decisions.js';
import {
  readDecisionTarget, saveDecisionTarget, selectDecisionConnection,
} from '../services/decisionsStore.js';

export const decisionsRouter = Router();
// Stop provider work if the client disconnects before the response ends.
function cancellation(res) {
  const controller = new AbortController();
  res.once('close', () => controller.abort());
  return controller.signal;
}

async function save(req, res) {
  const id = req.params.id ?? null;
  const saved = id && readDecisionTarget(id, req.body?.provider);
  res.json(await saveDecisionTarget(id, resolveTarget(req.body, saved)));
}

decisionsRouter.post('/connections', save);
decisionsRouter.route('/connections/:id')
  .get((req, res) => {
    const { apiKey, ...status } = readDecisionTarget(req.params.id);
    if (status.provider !== 'chat') status.hasKey = Boolean(apiKey);
    res.json(status);
  })
  .put(save)
  .delete(async (req, res) => {
    res.json(await saveDecisionTarget(req.params.id, null));
  });

decisionsRouter.post('/models', async (req, res) => {
  const id = req.body?.connectionId;
  const saved = id === undefined ? null : readDecisionTarget(id, req.body.provider);
  const target = resolveTarget(req.body, saved, true);
  res.json({ models: await listModels(target, cancellation(res)) });
});

decisionsRouter.post('/select', async (req, res) => {
  const { connectionId, provider } = req.body ?? {};
  res.json(await selectDecisionConnection(connectionId, provider));
});

decisionsRouter.post('/decide', async (req, res) => {
  res.json(await decide(req.body, cancellation(res)));
});
// Express 5 routes rejected promises to handlers with four parameters.
decisionsRouter.use((error, _req, res, _next) => {
  if (res.destroyed) return;
  const { status, message } = decisionFailure(error);
  res.status(status).json({ error: message });
});
