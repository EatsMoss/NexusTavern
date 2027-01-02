import { respondHttpError } from '../utils/httpErrorHandler.js';
import { respondStoredDataError } from '../utils/storedJson.js';
import { Router } from 'express';
import { exportAllWorldBooksZip } from '../services/worldExport.js';
import { readUserSettings } from '../services/cardStore.js';
import {
  listWorldsDetailed,
  getWorldBookByName,
  resolveWorldFilePath,
  createWorldBookFile,
  saveWorldBookFile,
  patchWorldBookOrganizationFile,
} from '../services/worldStore.js';
import {
  renameWorldBookFile,
  duplicateWorldBookFile,
  deleteWorldBookFile,
  importWorldBookPayloads,
  transferEntriesBetweenWorldFiles,
  saveWorldScanSettingsPatch,
  mutateLibraryFolderInWorlds,
  applyWorldLibraryReorderUpdates,
} from '../services/worldMutations.js';
import { recordConsoleLog } from '../services/consoleLogger.js';
import { normalizeWorldScanSettings } from '../../src/core/worlds/worldInfoModel.js';
import { loreEmbeddingRetrieval } from '../services/loreEmbeddingRetrieval.js';
import { loreIndexStore } from '../services/loreIndexStore.js';

export const worldsRouter = Router();

function embeddingBookConfig(name) {
  const { name: resolvedName, filePath } = resolveWorldFilePath(name);
  const retrieval = normalizeWorldScanSettings(readUserSettings()).retrieval;
  const index = loreIndexStore.ensureIndex({
    name: resolvedName,
    filePath,
    chunker: {
      targetTokens: retrieval.chunkTargetTokens,
      maxTokens: retrieval.chunkMaxTokens,
      respectStructuralBreaks: retrieval.facets.respectStructuralBreaks,
    },
  });
  return { name: resolvedName, chunks: index.chunks, settings: retrieval.embeddings };
}

worldsRouter.get('/:name/embedding-status', async (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    res.json({ ok: true, ...await loreEmbeddingRetrieval.inspectBookIndex(embeddingBookConfig(req.params.name)) });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

worldsRouter.post('/:name/embedding-index', (req, res) => {
  try {
    const config = embeddingBookConfig(req.params.name);
    if (!config.settings.enabled) return res.status(400).json({ ok: false,
      error: 'Enable Embeddings in Scan & Budget Rules first.' });
    // No Router/query call, no global activation change, no forced retry through cooldown.
    res.status(202).json({ ok: true, ...loreEmbeddingRetrieval.startBookIndex(config) });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

worldsRouter.get('/retrieval-status', (req, res) => {
  try {
    res.set('Cache-Control', 'no-store');
    const settings = normalizeWorldScanSettings(readUserSettings()).retrieval;
    // Manual indexing is independent of retrieval weight and activation bindings.
    const enabled = settings.embeddings.enabled;
    res.json({ ok: true, ...(enabled ? loreEmbeddingRetrieval.getStatus(typeof req.query.name === 'string' ? req.query.name : '')
      : { state: 'idle', indexedChunks: 0, totalChunks: 0, lastError: '', books: [] }) });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

worldsRouter.post('/export-zip', (_req, res) => {
  try {
    const archive = exportAllWorldBooksZip();
    if (archive.count === 0) {
      return res.status(404).json({ ok: false, error: 'No lorebooks found to export' });
    }
    res.json({
      ok: true,
      fileName: archive.fileName,
      count: archive.count,
      zipBase64: archive.buffer.toString('base64'),
    });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

worldsRouter.get('/', (_req, res) => {
  try {
    const settings = readUserSettings();
    const scanSettings = normalizeWorldScanSettings(settings);
    const worlds = listWorldsDetailed();
    res.json({ ok: true, worlds, scanSettings });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

worldsRouter.post('/', async (req, res) => {
  try {
    const book = await createWorldBookFile(req.body || {});
    const worlds = listWorldsDetailed();
    recordConsoleLog({
      category: 'change',
      level: 'success',
      scope: 'Lorebooks',
      title: `Created lorebook "${book.name}"`,
    });
    res.json({ ok: true, book, worlds });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

worldsRouter.put('/settings', async (req, res) => {
  try {
    const scanSettings = await saveWorldScanSettingsPatch(req.body || {});
    const worlds = listWorldsDetailed();
    res.json({ ok: true, scanSettings, worlds });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

worldsRouter.post('/import', async (req, res) => {
  try {
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const overwrite = Boolean(req.body?.overwrite);
    const imported = await importWorldBookPayloads(items, { overwrite });
    const worlds = listWorldsDetailed();
    recordConsoleLog({
      category: 'change',
      level: 'success',
      scope: 'Lorebooks',
      title: `Imported ${imported.length} lorebook(s)`,
      summary: imported.map((x) => x.name).join(', '),
    });
    res.json({ ok: true, imported, worlds });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

worldsRouter.post('/transfer-entries', async (req, res) => {
  try {
    const result = await transferEntriesBetweenWorldFiles(req.body || {});
    const worlds = listWorldsDetailed();
    res.json({ ok: true, ...result, worlds });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

worldsRouter.post('/library-folders', async (req, res) => {
  try {
    const result = await mutateLibraryFolderInWorlds(req.body || {});
    const worlds = listWorldsDetailed();
    res.json({ ok: true, ...result, worlds });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

worldsRouter.post('/reorder-library', async (req, res) => {
  try {
    const updates = Array.isArray(req.body?.updates) ? req.body.updates : [];
    const result = await applyWorldLibraryReorderUpdates(updates);
    const worlds = listWorldsDetailed();
    res.json({ ok: true, ...result, worlds });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

worldsRouter.get('/:name', (req, res) => {
  try {
    const book = getWorldBookByName(req.params.name);
    res.json({ ok: true, book });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 404 });
  }
});

worldsRouter.put('/:name', async (req, res) => {
  try {
    const book = await saveWorldBookFile(req.params.name, req.body || {});
    const worlds = listWorldsDetailed();
    res.json({ ok: true, book, worlds });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

worldsRouter.patch('/:name/organization', async (req, res) => {
  try {
    const book = await patchWorldBookOrganizationFile(req.params.name, req.body || {});
    const worlds = listWorldsDetailed();
    res.json({ ok: true, book, worlds });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

worldsRouter.post('/:name/rename', async (req, res) => {
  try {
    const book = await renameWorldBookFile(req.params.name, req.body?.newName || '');
    const worlds = listWorldsDetailed();
    res.json({ ok: true, book, worlds });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

worldsRouter.post('/:name/duplicate', async (req, res) => {
  try {
    const book = await duplicateWorldBookFile(req.params.name, req.body?.newName || '');
    const worlds = listWorldsDetailed();
    res.json({ ok: true, book, worlds });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

worldsRouter.delete('/:name', async (req, res) => {
  try {
    const out = await deleteWorldBookFile(req.params.name);
    const worlds = listWorldsDetailed();
    res.json({ ok: true, ...out, worlds });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});
