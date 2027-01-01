import { respondHttpError } from '../utils/httpErrorHandler.js';
import { invalidRequest } from '../utils/httpErrors.js';
import { respondStoredDataError } from '../utils/storedJson.js';
import { Router } from 'express';
import { createComfyStore } from '../services/comfyStore.js';
import { importComfyPng } from '../services/comfyPngImport.js';
import { parseComfyApiJson } from '../../src/core/comfyui/jsonImport.js';
import { connectComfy } from '../services/comfyClient.js';
import { COMFY_PNG_LIMIT, normalizeComfyAddress } from '../../src/core/comfyui/workflow.js';
import { resolveComfySettings, validateComfySettings } from '../../src/core/comfyui/fields.js';
import { normalizeComfyPrefixes } from '../../src/core/comfyui/presentation.js';
import { normalizeImagePromptInstruction } from '../../src/core/tools/imageTool.js';
import { selectComfyImageVariant } from '../services/comfyImageSwipes.js';
import { saveComfyImagePrompt } from '../services/comfyImagePrompts.js';
import { describeComfyAspectRatio, normalizeComfyAspectRatio } from '../../src/core/comfyui/aspectRatio.js';

export function createComfyRouter({ store = createComfyStore(), connect = connectComfy, saveImagePrompt = saveComfyImagePrompt } = {}) {
  const router = Router();
  router.put('/image-prompt', async (req, res) => {
    try {
      const { characterAvatar, chatFileName, messageId, variantId, positivePrompt } = req.body || {};
      res.json({ ok: true, ...await saveImagePrompt({ characterAvatar, chatFileName, messageId, variantId, positivePrompt }) });
    } catch (error) {
    if (respondStoredDataError(error, res)) return; respondHttpError(error, res, { fallbackStatus: 400 }); }
  });
  router.post('/image-variant', async (req, res) => {
    try {
      const { characterAvatar, chatFileName, messageId, variantIndex } = req.body || {};
      res.json({ ok: true, ...await selectComfyImageVariant(characterAvatar, chatFileName, messageId, variantIndex) });
    } catch (error) {
    if (respondStoredDataError(error, res)) return; respondHttpError(error, res, { fallbackStatus: 400 }); }
  });
  router.get('/', async (_req, res) => {
    try { res.json({ ok: true, config: await store.read() }); }
    catch (error) {
    if (respondStoredDataError(error, res)) return; respondHttpError(error, res, { fallbackStatus: 500 }); }
  });
  router.put('/', async (req, res) => {
    try {
      const patch = {};
      if (req.body?.generationAspectRatio !== undefined) {
        const ratio = normalizeComfyAspectRatio(req.body.generationAspectRatio);
        const current = await store.read();
        if (ratio !== 'auto' && !current.aspectRatioControl?.options.some((option) => option.value === ratio)) {
          throw new Error('This aspect ratio is unavailable. Connect to ComfyUI to refresh the workflow options.');
        }
        patch.generationAspectRatio = ratio;
      }
      if (req.body?.regeneratePromptOnSwipe !== undefined) throw new Error('Prompt regeneration on image swipes is no longer supported.');
      for (const key of ['randomSeedOnSwipe', 'limitGeneratedImageHeight']) {
        if (req.body?.[key] !== undefined) {
          if (typeof req.body[key] !== 'boolean') throw new Error('Image swipe options must be boolean.');
          patch[key] = req.body[key];
        }
      }
      if (typeof req.body?.enabled === 'boolean') patch.enabled = req.body.enabled;
      if (req.body?.useFunctionTool !== undefined) {
        if (typeof req.body.useFunctionTool !== 'boolean') throw new Error('Use Function Tool must be a boolean.');
        patch.useFunctionTool = req.body.useFunctionTool;
      }
      if (req.body?.address !== undefined) patch.address = normalizeComfyAddress(req.body.address);
      if (req.body?.prefixes !== undefined) patch.prefixes = normalizeComfyPrefixes(req.body.prefixes);
      if (req.body?.promptInstruction !== undefined) patch.promptInstruction = normalizeImagePromptInstruction(req.body.promptInstruction);
      if (req.body?.reviewPromptBeforeGeneration !== undefined) {
        if (typeof req.body.reviewPromptBeforeGeneration !== 'boolean') throw new Error('Review Prompt Before Generation must be a boolean.');
        patch.reviewPromptBeforeGeneration = req.body.reviewPromptBeforeGeneration;
      }
      res.json({ ok: true, config: await store.update(patch) });
    } catch (error) {
    if (respondStoredDataError(error, res)) return; respondHttpError(error, res, { fallbackStatus: 400 }); }
  });
  router.post('/connect', async (req, res) => {
    try {
      const current = await store.read();
      const connection = await connect(req.body?.address || current.address, current.imported);
      const config = await store.update({ address: connection.address,
        aspectRatioControl: describeComfyAspectRatio(current.imported, connection.definitions || {}) });
      res.json({ ok: true, config, connection });
    } catch (error) {
    if (respondStoredDataError(error, res)) return; respondHttpError(error, res, { fallbackStatus: 400 }); }
  });
  router.post('/import', async (req, res) => {
    try {
      if (req.body?.jsonText !== undefined && req.body?.pngBase64 !== undefined) throw new Error('Upload exactly one PNG or JSON file.');
      let imported;
      if (req.body?.jsonText !== undefined) {
        let parsed;
        try { parsed = parseComfyApiJson(req.body.jsonText); }
        catch (error) { throw invalidRequest(error.message); }
        imported = { ...parsed,
          filename: String(req.body.filename || 'workflow.json').split(/[\\/]/).pop().slice(0, 200),
          importedAt: new Date().toISOString() };
      } else {
        const encoded = req.body?.pngBase64;
        if (typeof encoded !== 'string' || encoded.length > Math.ceil(COMFY_PNG_LIMIT / 3) * 4 || !encoded.length || encoded.length % 4 !== 0 || !/^[A-Za-z0-9+/]*={0,2}$/.test(encoded)) throw new Error('Invalid or oversized PNG upload.');
        const buffer = Buffer.from(encoded, 'base64');
        if (buffer.toString('base64') !== encoded) throw new Error('Invalid PNG base64 encoding.');
        imported = importComfyPng(buffer, req.body?.filename);
      }
      const current = await store.read();
      const connection = await connect(current.address, imported);
      const config = await store.update({ imported, workflowSettings: resolveComfySettings(imported, null),
        generationAspectRatio: 'auto', aspectRatioControl: describeComfyAspectRatio(imported, connection.definitions || {}) });
      res.json({ ok: true, config, connection });
    } catch (error) {
    if (respondStoredDataError(error, res)) return; respondHttpError(error, res, { fallbackStatus: 400 }); }
  });
  router.put('/workflow', async (req, res) => {
    try {
      const current = await store.read();
      if (!current.imported || req.body?.importedAt !== current.imported.importedAt) throw new Error('The workflow changed. Reconnect before editing.');
      const connection = await connect(current.address, current.imported);
      const workflowSettings = validateComfySettings(current.imported, connection.definitions || {}, req.body?.settings);
      const config = await store.updateWorkflow(current.imported.importedAt, workflowSettings,
        describeComfyAspectRatio(current.imported, connection.definitions || {}));
      res.json({ ok: true, config });
    } catch (error) {
    if (respondStoredDataError(error, res)) return; respondHttpError(error, res, { fallbackStatus: 400 }); }
  });
  return router;
}

export const comfyuiRouter = createComfyRouter();