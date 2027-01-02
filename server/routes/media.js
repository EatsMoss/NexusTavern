import { Router } from 'express';
import { respondHttpError } from '../utils/httpErrorHandler.js';
import { respondStoredDataError } from '../utils/storedJson.js';
import {
  listMediaFolders,
  createMediaFolder,
  listMediaItems,
  uploadMediaItems,
  deleteMediaItems,
  moveMediaItems,
} from '../services/mediaGalleryStore.js';
import { ensureGalleryThumbnailFile } from '../services/thumbnails.js';

export const mediaRouter = Router();

mediaRouter.get('/folders', (req, res) => {
  try {
    const scenarioFolder = typeof req.query.scenarioFolder === 'string' ? req.query.scenarioFolder : '';
    const folders = listMediaFolders({ scenarioFolder });
    res.json({ ok: true, folders });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

mediaRouter.post('/folders', async (req, res) => {
  try {
    const folder = await createMediaFolder(req.body?.name);
    res.json({ ok: true, folder });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

mediaRouter.get('/items', (req, res) => {
  try {
    const folder = typeof req.query.folder === 'string' ? req.query.folder : '';
    const sort = typeof req.query.sort === 'string' ? req.query.sort : 'dateDesc';
    const result = listMediaItems(folder, { sort });
    res.json({ ok: true, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

mediaRouter.get('/thumb', async (req, res) => {
  try {
    const folder = typeof req.query.folder === 'string' ? req.query.folder : '';
    const file = typeof req.query.file === 'string' ? req.query.file : '';
    const thumbPath = await ensureGalleryThumbnailFile(folder, file);
    if (!thumbPath) {
      return res.status(404).json({ ok: false, error: 'Gallery thumbnail not found' });
    }
    res.setHeader('Cache-Control', 'public, max-age=604800');
    return res.sendFile(thumbPath);
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    return respondHttpError(err, res, { fallbackStatus: 500 });
  }
});

mediaRouter.post('/upload', async (req, res) => {
  try {
    const folder = req.body?.folder;
    const items = Array.isArray(req.body?.items) ? req.body.items : [];
    const result = await uploadMediaItems(folder, items);
    res.json({ ok: true, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

mediaRouter.post('/move', async (req, res) => {
  try {
    const { fromFolder, toFolder, files } = req.body || {};
    const result = await moveMediaItems(fromFolder, toFolder, files);
    res.json({ ok: true, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});

mediaRouter.delete('/items', async (req, res) => {
  try {
    const folder = req.body?.folder;
    const files = Array.isArray(req.body?.files)
      ? req.body.files
      : req.body?.file
        ? [req.body.file]
        : [];
    const result = await deleteMediaItems(folder, files);
    res.json({ ok: true, ...result });
  } catch (err) {
    if (respondStoredDataError(err, res)) return;
    respondHttpError(err, res, { fallbackStatus: 400 });
  }
});
