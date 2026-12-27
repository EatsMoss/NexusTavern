import { respondHttpError } from '../utils/httpErrorHandler.js';
import { respondStoredDataError } from '../utils/storedJson.js';
import { Router } from 'express';
import {
  getRegexWorkspaceState, saveGlobalRegexScripts, setGlobalRegexMasterEnabled,
  saveScopeFoldersMeta, toggleStoredRegexBinding,
} from '../services/regexStore.js';
import { recordConsoleLog } from '../services/consoleLogger.js';

export const regexRouter = Router();

regexRouter.get('/', (req, res) => {
  try {
    res.json({ ok: true, ...getRegexWorkspaceState() });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

regexRouter.patch('/master', async (req, res) => {
  try {
    if (typeof req.body?.masterEnabled !== 'boolean') {
      return res.status(400).json({ ok: false, error: '`masterEnabled` boolean is required' });
    }
    const masterEnabled = await setGlobalRegexMasterEnabled(req.body.masterEnabled);
    recordConsoleLog({ category: 'change', level: 'info', scope: 'Regex Studio',
      title: `Regex master switch turned ${masterEnabled ? 'ON' : 'OFF'}` });
    return res.json({ ok: true, masterEnabled });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    return respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

regexRouter.put('/scripts', async (req, res) => {
  try {
    const { scripts, masterEnabled, scope = 'global' } = req.body || {};
    if (scope !== 'global') throw new Error('Regex rules use a shared list with bindings');
    if (!Array.isArray(scripts)) throw new Error('`scripts` must be an array');
    const saved = await saveGlobalRegexScripts(scripts, { masterEnabled });
    recordConsoleLog({ category: 'change', level: 'info', scope: 'Regex Studio',
      title: `Updated Regex scripts (${saved.length} total)` });
    return res.json({ ok: true, scripts: saved });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    return respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

regexRouter.put('/folders', async (req, res) => {
  try {
    const { folders, assignments = {}, scopeKey = 'global' } = req.body || {};
    if (scopeKey !== 'global') throw new Error('Regex folders use the shared rule list');
    if (!Array.isArray(folders)) throw new Error('`folders` must be an array');
    const foldersMeta = await saveScopeFoldersMeta('global', { folders, assignments });
    return res.json({ ok: true, foldersMeta: { global: foldersMeta.global } });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    return respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

regexRouter.patch('/bindings', async (req, res) => {
  try {
    const { scriptId, type, target } = req.body || {};
    if (typeof target !== 'string' || !target.trim()) throw new Error('Binding target is required');
    const bindings = await toggleStoredRegexBinding(scriptId, type, target);
    return res.json({ ok: true, bindings });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    return respondHttpError(err, res, { fallbackStatus: 400 });
  }
});