import { respondHttpError } from '../utils/httpErrorHandler.js';
import { respondStoredDataError } from '../utils/storedJson.js';
import { Router } from 'express';
import {
  getRegexWorkspaceState, saveGlobalRegexScripts, setGlobalRegexMasterEnabled,
  saveScopeFoldersMeta, toggleStoredRegexBinding, resolveActiveRegexScriptsServer,
} from '../services/regexStore.js';
import {
  executeRegexBatchOnBackend,
  debugRegexOnBackend,
} from '../services/regexBackendRunner.js';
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
    recordConsoleLog({
      category: 'change',
      level: 'info',
      scope: 'Regex Studio',
      title: `Regex master switch turned ${masterEnabled ? 'ON' : 'OFF'}`,
    });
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
    recordConsoleLog({
      category: 'change',
      level: 'info',
      scope: 'Regex Studio',
      title: `Updated Regex scripts (${saved.length} total)`,
    });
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

regexRouter.post('/execute', async (req, res) => {
  try {
    const body = req.body && typeof req.body === 'object' ? req.body : {};
    const {
      scripts: rawScripts,
      script: rawScript,
      pattern,
      replaceString,
      useStoredScripts = false,
      onlyBackendScripts = false,
      cardAvatar = '',
      presetName = '',
      messages: rawMessages,
      text,
      reasoning,
      depth = null,
      isUser = false,
      placement = null,
      isMarkdown = true,
      isPrompt = false,
      isPermanent = false,
      isStreaming = false,
      isEdit = false,
      charName = 'Character',
      userName = 'User',
      debug = false,
      maxMatches = 200,
      timeoutMs,
    } = body;

    let resolvedScripts = [];
    if (Array.isArray(rawScripts)) {
      resolvedScripts = rawScripts;
    } else if (rawScript && typeof rawScript === 'object') {
      resolvedScripts = [rawScript];
    } else if (typeof pattern === 'string' && pattern.length > 0) {
      resolvedScripts = [{
        findRegex: pattern,
        replaceString: replaceString ?? '',
        minDepth: body.minDepth ?? null,
        maxDepth: body.maxDepth ?? null,
        placement: body.placement,
        trimStrings: body.trimStrings,
        substituteRegex: body.substituteRegex,
        markdownOnly: body.markdownOnly !== undefined ? Boolean(body.markdownOnly) : Boolean(isMarkdown),
        promptOnly: Boolean(body.promptOnly),
        runOnEdit: body.runOnEdit !== undefined ? Boolean(body.runOnEdit) : true,
        disabled: Boolean(body.disabled),
        runOnBackend: true,
      }];
    } else if (useStoredScripts) {
      resolvedScripts = resolveActiveRegexScriptsServer({ cardAvatar, presetName });
      if (onlyBackendScripts) {
        resolvedScripts = resolvedScripts.filter((s) => Boolean(s.runOnBackend));
      }
    }

    if (debug) {
      const targetScript = resolvedScripts[0];
      if (!targetScript) {
        return res.status(400).json({ ok: false, error: '`script` or `pattern` is required for debug mode' });
      }
      const debugResult = await debugRegexOnBackend({
        script: targetScript,
        text: text ?? '',
        charName,
        userName,
        depth,
        placement,
        maxMatches,
        timeoutMs,
      });
      return res.json({ ok: true, ...debugResult });
    }

    const messages = Array.isArray(rawMessages)
      ? rawMessages
      : text !== undefined || reasoning !== undefined
        ? [{
            text: text ?? '',
            ...(reasoning !== undefined ? { reasoning } : {}),
            ...(depth !== null && depth !== undefined ? { depth } : {}),
            isUser: Boolean(isUser),
            ...(placement !== null && placement !== undefined ? { placement } : {}),
          }]
        : null;

    if (!messages) {
      return res.status(400).json({ ok: false, error: '`messages` array or `text` string is required' });
    }

    const batchResult = await executeRegexBatchOnBackend({
      messages,
      scripts: resolvedScripts,
      charName,
      userName,
      isMarkdown,
      isPrompt,
      isPermanent,
      isStreaming,
      isEdit,
      timeoutMs,
    });

    return res.json({
      ok: true,
      ...batchResult,
      ...(Array.isArray(rawMessages)
        ? {}
        : {
            text: batchResult.results[0]?.text ?? String(text ?? ''),
            ...(reasoning !== undefined
              ? { reasoning: batchResult.results[0]?.reasoning ?? String(reasoning ?? '') }
              : {}),
          }),
    });
  } catch (err) {
    if (err?.code === 'REGEX_TIMEOUT') {
      return res.status(408).json({ ok: false, timedOut: true, error: err.message });
    }
    if (respondStoredDataError(err, res)) return;
    return respondHttpError(err, res, { fallbackStatus: err?.status || 400 });
  }
});
