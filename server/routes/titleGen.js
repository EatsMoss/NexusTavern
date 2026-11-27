import { Router } from 'express';
import {
  readTitleGenConfig,
  saveTitleGenConfig,
  resetTitleGenConfig,
  generateChatOrTimelineTitle,
} from '../services/titleGenStore.js';
import { recordConsoleLog } from '../services/consoleLogger.js';

export const titleGenRouter = Router();

titleGenRouter.get('/', (_req, res) => {
  try {
    const config = readTitleGenConfig();
    res.json({ ok: true, config });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
  }
});

titleGenRouter.put('/', async (req, res) => {
  try {
    const config = await saveTitleGenConfig(req.body || {});
    recordConsoleLog({
      category: 'change',
      level: 'info',
      scope: 'Title Generator',
      title: 'Updated Title Generator configuration',
      summary: `Enabled: ${config.enabled ? 'ON' : 'OFF'} • Model: ${
        config.useCustomModel ? config.customModelId || 'Custom' : 'Primary Active Model'
      }`,
    });
    res.json({ ok: true, config });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

titleGenRouter.post('/reset', async (req, res) => {
  try {
    const config = await resetTitleGenConfig(req.body || {});
    recordConsoleLog({
      category: 'change',
      level: 'info',
      scope: 'Title Generator',
      title: 'Restored Title Generator default prompt',
      summary: `Context: last ${config.contextMessages} messages`,
    });
    res.json({ ok: true, config });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

titleGenRouter.post('/generate', async (req, res) => {
  try {
    const startMs = performance.now();
    const {
      avatar,
      file,
      kind = 'branch',
      previousTitle = '',
      isGroup = false,
    } = req.body || {};
    const generated = await generateChatOrTimelineTitle({
      avatarOrFolder: avatar,
      fileName: file,
      kind,
      previousTitle,
      isGroup: Boolean(isGroup),
    });
    const elapsedMs = Number((performance.now() - startMs).toFixed(2));
    recordConsoleLog({
      category: 'prompt',
      level: 'info',
      scope: 'Title Generator',
      title: `Generated ${kind === 'timeline' ? 'timeline' : 'branch'} title: "${generated.title}"`,
      summary: `Via ${generated.connectionName} → ${generated.modelName} (${Math.round(elapsedMs)}ms)`,
    });
    res.json({ ok: true, elapsedMs, ...generated });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});
