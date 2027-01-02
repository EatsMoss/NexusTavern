import { Router } from 'express';
import { respondHttpError } from '../utils/httpErrorHandler.js';
import { respondStoredDataError } from '../utils/storedJson.js';
import { saveWorldBookFile } from '../services/worldStore.js';
import { deleteWorldBookFile, saveWorldScanSettingsPatch } from '../services/worldMutations.js';
import { readCustomizationConfig, writeCustomizationConfig } from '../services/customizationStore.js';

export const assistantRouter = Router();

/**
 * POST /api/assistant/undo-action
 * Reverts a lorebook or app-settings action previously applied by the Assistant agent.
 */
assistantRouter.post('/undo-action', async (req, res) => {
  try {
    const undo = req.body?.undo;
    if (!undo || typeof undo !== 'object') {
      return res.status(400).json({ ok: false, error: 'Missing undo payload' });
    }

    if (undo.kind === 'delete_lorebook' && typeof undo.worldName === 'string' && undo.worldName.trim()) {
      await deleteWorldBookFile(undo.worldName.trim());
      return res.json({ ok: true, refreshed: 'worlds', message: `Deleted lorebook "${undo.worldName.trim()}"` });
    }

    if (undo.kind === 'restore_lorebook' && typeof undo.worldName === 'string' && undo.worldName.trim()) {
      const entries = Array.isArray(undo.previousEntries) ? undo.previousEntries : [];
      const rawBookExtra =
        undo.previousRawBookExtra && typeof undo.previousRawBookExtra === 'object'
          ? undo.previousRawBookExtra
          : {};
      await saveWorldBookFile(undo.worldName.trim(), { entries, rawBookExtra });
      return res.json({ ok: true, refreshed: 'worlds', message: `Restored lorebook "${undo.worldName.trim()}"` });
    }

    if (undo.kind === 'restore_world_settings' && undo.previousScanSettings && typeof undo.previousScanSettings === 'object') {
      await saveWorldScanSettingsPatch(undo.previousScanSettings);
      return res.json({ ok: true, refreshed: 'worlds', message: 'Restored World Info settings' });
    }

    if (undo.kind === 'restore_settings' && undo.previousConfig && typeof undo.previousConfig === 'object') {
      const current = readCustomizationConfig();
      const next = {
        ...current,
        ...undo.previousConfig,
        chatAndAi: {
          ...(current.chatAndAi || {}),
          ...(undo.previousConfig.chatAndAi || {}),
        },
      };
      const config = await writeCustomizationConfig(next);
      return res.json({ ok: true, refreshed: 'settings', config, message: 'Restored previous app settings' });
    }

    return res.status(400).json({ ok: false, error: 'Unsupported undo action kind' });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});
