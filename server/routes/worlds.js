import { Router } from 'express';
import { exportAllWorldBooksZip } from '../services/worldExport.js';
import { getFullCharacterCard, readUserSettings } from '../services/cardStore.js';
import { resolveChatFilePath, readParsedJsonlChat } from '../services/chatStore.js';
import {
  listWorldsDetailed,
  getWorldBookByName,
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
import { collectActiveWorldBooksForContext } from '../services/worldInfoScanner.js';
import { recordConsoleLog } from '../services/consoleLogger.js';
import { normalizeWorldScanSettings } from '../../src/core/worlds/worldInfoModel.js';
import { runWorldInfoEngine } from '../../src/core/worlds/worldInfoEngine.js';

export const worldsRouter = Router();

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
    res.status(500).json({ ok: false, error: err.message });
  }
});

worldsRouter.get('/', (_req, res) => {
  try {
    const settings = readUserSettings();
    const scanSettings = normalizeWorldScanSettings(settings);
    const worlds = listWorldsDetailed();
    res.json({ ok: true, worlds, scanSettings });
  } catch (err) {
    res.status(500).json({ ok: false, error: err.message });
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
    res.status(400).json({ ok: false, error: err.message });
  }
});

worldsRouter.put('/settings', async (req, res) => {
  try {
    const scanSettings = await saveWorldScanSettingsPatch(req.body || {});
    const worlds = listWorldsDetailed();
    res.json({ ok: true, scanSettings, worlds });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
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
    res.status(400).json({ ok: false, error: err.message });
  }
});

worldsRouter.post('/transfer-entries', async (req, res) => {
  try {
    const result = await transferEntriesBetweenWorldFiles(req.body || {});
    const worlds = listWorldsDetailed();
    res.json({ ok: true, ...result, worlds });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

worldsRouter.post('/library-folders', async (req, res) => {
  try {
    const result = await mutateLibraryFolderInWorlds(req.body || {});
    const worlds = listWorldsDetailed();
    res.json({ ok: true, ...result, worlds });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

worldsRouter.post('/reorder-library', async (req, res) => {
  try {
    const updates = Array.isArray(req.body?.updates) ? req.body.updates : [];
    const result = await applyWorldLibraryReorderUpdates(updates);
    const worlds = listWorldsDetailed();
    res.json({ ok: true, ...result, worlds });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

worldsRouter.post('/scan-preview', (req, res) => {
  try {
    const {
      worldName = '',
      customText = '',
      characterAvatar = '',
      chatFileName = '',
      personaLorebook = '',
      useActiveContext = true,
    } = req.body || {};

    const settings = readUserSettings();
    const card = characterAvatar ? getFullCharacterCard(characterAvatar) : null;
    let chatMetadata = {};
    let chatMessages = [];

    if (characterAvatar && chatFileName) {
      try {
        const { filePath } = resolveChatFilePath(characterAvatar, chatFileName, false);
        const parsed = readParsedJsonlChat(filePath);
        if (parsed) {
          chatMetadata = parsed.header?.chat_metadata || {};
          chatMessages = (parsed.messages || [])
            .filter((m) => m && !m.is_system)
            .map((m) => ({
              speakerName: m.name || '',
              text: String(m.mes || ''),
            }));
        }
      } catch {
        // ignore missing chat during preview
      }
    }

    let books = [];
    const scanSettings = normalizeWorldScanSettings(settings);
    if (worldName && !useActiveContext) {
      const single = getWorldBookByName(worldName);
      books = [{ name: single.name, source: 'selected', entries: single.entries }];
    } else {
      const active = collectActiveWorldBooksForContext({
        card,
        settings,
        chatMetadata,
        personaLorebook,
      });
      books = active.books;
      if (
        worldName &&
        !books.some((b) => b.name.toLowerCase() === String(worldName).trim().toLowerCase())
      ) {
        const single = getWorldBookByName(worldName);
        books.unshift({ name: single.name, source: 'selected', entries: single.entries });
      }
    }

    const messagesToScan = String(customText || '').trim()
      ? [...chatMessages, { speakerName: '', text: String(customText) }]
      : chatMessages;

    const result = runWorldInfoEngine({
      books,
      scanSettings,
      messages: messagesToScan,
      extraContext: {
        charName: card?.name || '',
        cardAvatar: card?.avatar || '',
        cardTags: Array.isArray(card?.tags) ? card.tags : [],
        charDescription: card?.description || '',
        scenario: card?.scenario || '',
        creatorNotes: card?.creator_notes || '',
      },
      ignoreProbability: true,
    });

    res.json({ ok: true, ...result });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

worldsRouter.get('/:name', (req, res) => {
  try {
    const book = getWorldBookByName(req.params.name);
    res.json({ ok: true, book });
  } catch (err) {
    res.status(404).json({ ok: false, error: err.message });
  }
});

worldsRouter.put('/:name', async (req, res) => {
  try {
    const book = await saveWorldBookFile(req.params.name, req.body || {});
    const worlds = listWorldsDetailed();
    res.json({ ok: true, book, worlds });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

worldsRouter.patch('/:name/organization', async (req, res) => {
  try {
    const book = await patchWorldBookOrganizationFile(req.params.name, req.body || {});
    const worlds = listWorldsDetailed();
    res.json({ ok: true, book, worlds });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

worldsRouter.post('/:name/rename', async (req, res) => {
  try {
    const book = await renameWorldBookFile(req.params.name, req.body?.newName || '');
    const worlds = listWorldsDetailed();
    res.json({ ok: true, book, worlds });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

worldsRouter.post('/:name/duplicate', async (req, res) => {
  try {
    const book = await duplicateWorldBookFile(req.params.name, req.body?.newName || '');
    const worlds = listWorldsDetailed();
    res.json({ ok: true, book, worlds });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});

worldsRouter.delete('/:name', async (req, res) => {
  try {
    const out = await deleteWorldBookFile(req.params.name);
    const worlds = listWorldsDetailed();
    res.json({ ok: true, ...out, worlds });
  } catch (err) {
    res.status(400).json({ ok: false, error: err.message });
  }
});
