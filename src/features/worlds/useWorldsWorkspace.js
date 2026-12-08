import { useState, useEffect, useCallback, useRef } from 'react';
import {
  fetchWorldsOverview,
  downloadAllWorldBooksZip,
  fetchWorldBook,
  createWorldBook,
  saveWorldBook,
  patchWorldBookOrganization,
  mutateWorldLibraryFolder,
  reorderWorldLibrary,
  renameWorldBook,
  duplicateWorldBook,
  deleteWorldBook,
  importWorldBooks,
  updateWorldScanSettings,
  transferEntriesBetweenWorlds,
  testWorldScanOnServer,
} from '@core/worlds/worldsApi.js';
import { DEFAULT_WORLD_SCAN_SETTINGS } from '@core/worlds/worldInfoModel.js';
import {
  createDefaultLoreEntry,
  normalizeLoreEntry,
  serializeWorldBookDocument,
} from '@core/worlds/worldInfoSerializer.js';
import { buildLibraryLayoutUpdates } from '@core/worlds/worldBookOrganization.js';
import { reorderWorldEntries } from '@core/worlds/worldEntryOrder.js';
import { downloadJsonFile, sanitizeDownloadFilename } from '@core/utils/downloadJson.js';

const DRAFT_LIB_FOLDERS_STORAGE_KEY = 'nexustavern_world_draft_folders_v1';
const LIB_FOLDER_ORDERS_STORAGE_KEY = 'nexustavern_world_folder_orders_v1';

function readStoredFolderOrders() {
  if (typeof window === 'undefined') return {};
  try {
    const raw = JSON.parse(localStorage.getItem(LIB_FOLDER_ORDERS_STORAGE_KEY) || '{}');
    if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return {};
    const out = {};
    for (const [k, v] of Object.entries(raw)) {
      if (typeof v === 'number' && Number.isFinite(v)) {
        out[String(k).trim().toLowerCase()] = Math.max(0, Math.trunc(v));
      }
    }
    return out;
  } catch {
    return {};
  }
}

function writeStoredFolderOrders(mapObj) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(LIB_FOLDER_ORDERS_STORAGE_KEY, JSON.stringify(mapObj || {}));
  } catch {
    // ignore storage quota errors
  }
}

function readStoredDraftFolders() {
  if (typeof window === 'undefined') return [];
  try {
    const raw = JSON.parse(localStorage.getItem(DRAFT_LIB_FOLDERS_STORAGE_KEY) || '[]');
    return Array.isArray(raw)
      ? raw.map((x) => String(x || '').trim()).filter(Boolean)
      : [];
  } catch {
    return [];
  }
}

function writeStoredDraftFolders(list) {
  if (typeof window === 'undefined') return;
  try {
    localStorage.setItem(DRAFT_LIB_FOLDERS_STORAGE_KEY, JSON.stringify(list));
  } catch {
    // ignore storage quota errors
  }
}

export function useWorldsWorkspace({
  onSyncAvailableWorlds,
  runWithWorkspaceUnsavedGuard,
  pushToast,
} = {}) {
  const [worlds, setWorlds] = useState([]);
  const [scanSettings, setScanSettings] = useState(DEFAULT_WORLD_SCAN_SETTINGS);
  const [loadingWorlds, setLoadingWorlds] = useState(false);
  const [exportingWorlds, setExportingWorlds] = useState(false);

  const [selectedBookName, setSelectedBookName] = useState('');
  const [activeBookDoc, setActiveBookDoc] = useState(null);
  const [loadingBook, setLoadingBook] = useState(false);

  const [editingLoreTarget, setEditingLoreTarget] = useState(null);
  const loreEditorSheetRef = useRef(null);

  const [liveScanResult, setLiveScanResult] = useState(null);
  const [scanningPreview, setScanningPreview] = useState(false);
  const [draftLibraryFolders, setDraftLibraryFolders] = useState(readStoredDraftFolders);
  const [libraryFolderOrders, setLibraryFolderOrders] = useState(readStoredFolderOrders);

  const updateLibraryFolderOrders = useCallback((updater) => {
    setLibraryFolderOrders((prev) => {
      const nextRaw = typeof updater === 'function' ? updater(prev) : updater;
      const cleaned = {};
      if (nextRaw && typeof nextRaw === 'object') {
        for (const [k, v] of Object.entries(nextRaw)) {
          const key = String(k || '').trim().toLowerCase();
          if (key && typeof v === 'number' && Number.isFinite(v)) {
            cleaned[key] = Math.max(0, Math.trunc(v));
          }
        }
      }
      writeStoredFolderOrders(cleaned);
      return cleaned;
    });
  }, []);

  const updateDraftLibraryFolders = useCallback((updater) => {
    setDraftLibraryFolders((prev) => {
      const nextRaw = typeof updater === 'function' ? updater(prev) : updater;
      const seen = new Set();
      const cleaned = [];
      for (const item of Array.isArray(nextRaw) ? nextRaw : []) {
        const str = String(item || '').trim();
        if (!str) continue;
        const lower = str.toLowerCase();
        if (seen.has(lower)) continue;
        seen.add(lower);
        cleaned.push(str);
      }
      writeStoredDraftFolders(cleaned);
      return cleaned;
    });
  }, []);

  const syncList = useCallback(
    (nextWorlds) => {
      if (!Array.isArray(nextWorlds)) return;
      setWorlds(nextWorlds);
      onSyncAvailableWorlds?.(nextWorlds);
    },
    [onSyncAvailableWorlds],
  );

  const refreshWorlds = useCallback(async () => {
    setLoadingWorlds(true);
    try {
      const res = await fetchWorldsOverview();
      if (res?.worlds) syncList(res.worlds);
      if (res?.scanSettings) setScanSettings(res.scanSettings);
      return res;
    } catch {
      return null;
    } finally {
      setLoadingWorlds(false);
    }
  }, [syncList]);

  useEffect(() => {
    refreshWorlds();
  }, [refreshWorlds]);

  const openBook = useCallback(
    async (bookName) => {
      const clean = String(bookName || '').trim();
      if (!clean) {
        setSelectedBookName('');
        setActiveBookDoc(null);
        setLiveScanResult(null);
        return;
      }
      setSelectedBookName(clean);
      setLoadingBook(true);
      setLiveScanResult(null);
      try {
        const res = await fetchWorldBook(clean);
        if (res?.book) setActiveBookDoc(res.book);
      } catch (err) {
        pushToast?.({ message: err?.message || 'Failed to open lorebook', tone: 'error' });
        setSelectedBookName('');
        setActiveBookDoc(null);
      } finally {
        setLoadingBook(false);
      }
    },
    [pushToast],
  );

  const persistBookEntries = useCallback(
    async (bookName, nextEntries, rawBookExtra) => {
      const res = await saveWorldBook(bookName, { entries: nextEntries, rawBookExtra });
      if (res?.book && bookName === selectedBookName) setActiveBookDoc(res.book);
      if (res?.worlds) syncList(res.worlds);
      return res?.book || null;
    },
    [selectedBookName, syncList],
  );


  const handleToggleGlobalWorld = useCallback(
    async (worldName, nextEnabled) => {
      const curList = Array.isArray(scanSettings.globalSelect) ? scanSettings.globalSelect : [];
      const nextList = nextEnabled
        ? Array.from(new Set([...curList, worldName]))
        : curList.filter((w) => w !== worldName);

      setScanSettings((prev) => ({ ...prev, globalSelect: nextList }));
      try {
        const res = await updateWorldScanSettings({ globalSelect: nextList });
        if (res?.scanSettings) setScanSettings(res.scanSettings);
        if (res?.worlds) syncList(res.worlds);
      } catch (err) {
        pushToast?.({ message: err?.message || 'Failed to update global lorebooks', tone: 'error' });
      }
    },
    [scanSettings.globalSelect, syncList, pushToast],
  );

  const handlePatchScanSettings = useCallback(
    async (patch) => {
      setScanSettings((prev) => ({ ...prev, ...patch }));
      try {
        const res = await updateWorldScanSettings(patch);
        if (res?.scanSettings) setScanSettings(res.scanSettings);
        if (res?.worlds) syncList(res.worlds);
      } catch (err) {
        pushToast?.({ message: err?.message || 'Failed to save scan settings', tone: 'error' });
      }
    },
    [syncList, pushToast],
  );

  const handleCreateBook = useCallback(
    async (name, { libraryFolder = '', coverImage = '' } = {}) => {
      const cleanFolder = String(libraryFolder || '').trim();
      const res = await createWorldBook({
        name,
        libraryFolder: cleanFolder,
        coverImage,
      });
      if (res?.worlds) syncList(res.worlds);
      if (res?.book) {
        setSelectedBookName(res.book.name);
        setActiveBookDoc(res.book);
        pushToast?.({ message: `Created lorebook "${res.book.name}"`, tone: 'success' });
      }
      return res?.book || null;
    },
    [syncList, pushToast],
  );

  const handlePatchBookOrganization = useCallback(
    async (worldName, orgPatch = {}, { toastMessage = '' } = {}) => {
      const target = String(worldName || '').trim();
      if (!target) return null;
      try {
        const res = await patchWorldBookOrganization(target, orgPatch);
        if (res?.worlds) syncList(res.worlds);
        if (res?.book && target === selectedBookName) {
          setActiveBookDoc(res.book);
        }
        if (toastMessage) {
          pushToast?.({ message: toastMessage, tone: 'success' });
        }
        return res?.book || null;
      } catch (err) {
        pushToast?.({
          message: err?.message || 'Failed to update lorebook metadata',
          tone: 'error',
        });
        return null;
      }
    },
    [selectedBookName, syncList, pushToast],
  );

  const handleSetBookCoverImage = useCallback(
    async (worldName, coverDataUrl = '') => {
      const hasCover = Boolean(String(coverDataUrl || '').trim());
      return handlePatchBookOrganization(
        worldName,
        { coverImage: coverDataUrl || '' },
        {
          toastMessage: hasCover
            ? `Updated cover for "${worldName}"`
            : `Removed cover from "${worldName}"`,
        },
      );
    },
    [handlePatchBookOrganization],
  );

  const handleMoveBookToLibraryFolder = useCallback(
    async (worldName, folderName = '') => {
      const cleanFolder = String(folderName || '').trim();
      if (cleanFolder) {
        updateDraftLibraryFolders((prev) => [...prev, cleanFolder]);
      }
      return handlePatchBookOrganization(
        worldName,
        { libraryFolder: cleanFolder },
        {
          toastMessage: cleanFolder
            ? `Moved "${worldName}" to "${cleanFolder}"`
            : `Moved "${worldName}" out of folder`,
        },
      );
    },
    [handlePatchBookOrganization, updateDraftLibraryFolders],
  );

  const handleCreateLibraryFolder = useCallback(
    (folderName) => {
      const clean = String(folderName || '').trim();
      if (!clean) return false;
      updateDraftLibraryFolders((prev) => [...prev, clean]);
      updateLibraryFolderOrders((prev) => {
        const key = clean.toLowerCase();
        if (Object.prototype.hasOwnProperty.call(prev, key)) return prev;
        const maxOrd = Object.values(prev).reduce((m, n) => Math.max(m, n), -1);
        return { ...prev, [key]: maxOrd + 1 };
      });
      pushToast?.({ message: `Created folder "${clean}"`, tone: 'success' });
      return true;
    },
    [updateDraftLibraryFolders, updateLibraryFolderOrders, pushToast],
  );

  const handleRenameLibraryFolder = useCallback(
    async (oldFolderName, newFolderName) => {
      const src = String(oldFolderName || '').trim();
      const dst = String(newFolderName || '').trim();
      if (!src || !dst) return false;
      try {
        const res = await mutateWorldLibraryFolder({
          action: 'rename',
          folderName: src,
          newFolderName: dst,
        });
        if (res?.worlds) syncList(res.worlds);
        updateDraftLibraryFolders((prev) => {
          const filtered = prev.filter((f) => f.toLowerCase() !== src.toLowerCase());
          return [...filtered, dst];
        });
        updateLibraryFolderOrders((prev) => {
          const srcKey = src.toLowerCase();
          const dstKey = dst.toLowerCase();
          if (!Object.prototype.hasOwnProperty.call(prev, srcKey)) return prev;
          const next = { ...prev };
          const preserved = next[srcKey];
          delete next[srcKey];
          next[dstKey] = preserved;
          return next;
        });
        if (
          selectedBookName &&
          String(activeBookDoc?.organization?.libraryFolder || '').toLowerCase() ===
            src.toLowerCase()
        ) {
          const refreshed = await fetchWorldBook(selectedBookName);
          if (refreshed?.book) setActiveBookDoc(refreshed.book);
        }
        pushToast?.({ message: `Renamed folder to "${dst}"`, tone: 'success' });
        return true;
      } catch (err) {
        pushToast?.({ message: err?.message || 'Failed to rename folder', tone: 'error' });
        return false;
      }
    },
    [
      selectedBookName,
      activeBookDoc,
      syncList,
      updateDraftLibraryFolders,
      updateLibraryFolderOrders,
      pushToast,
    ],
  );

  const handleDissolveLibraryFolder = useCallback(
    async (folderName) => {
      const src = String(folderName || '').trim();
      if (!src) return false;
      try {
        const res = await mutateWorldLibraryFolder({
          action: 'dissolve',
          folderName: src,
        });
        if (res?.worlds) syncList(res.worlds);
        updateDraftLibraryFolders((prev) =>
          prev.filter((f) => f.toLowerCase() !== src.toLowerCase()),
        );
        updateLibraryFolderOrders((prev) => {
          const next = { ...prev };
          delete next[src.toLowerCase()];
          return next;
        });
        if (
          selectedBookName &&
          String(activeBookDoc?.organization?.libraryFolder || '').toLowerCase() ===
            src.toLowerCase()
        ) {
          const refreshed = await fetchWorldBook(selectedBookName);
          if (refreshed?.book) setActiveBookDoc(refreshed.book);
        }
        pushToast?.({
          message: `Ungrouped folder "${src}" (books kept in library)`,
          tone: 'info',
        });
        return true;
      } catch (err) {
        pushToast?.({ message: err?.message || 'Failed to remove folder', tone: 'error' });
        return false;
      }
    },
    [
      selectedBookName,
      activeBookDoc,
      syncList,
      updateDraftLibraryFolders,
      updateLibraryFolderOrders,
      pushToast,
    ],
  );

  const handleCommitLibraryLayout = useCallback(
    async ({ folders = [], rootWorlds = [] } = {}) => {
      const { folderOrderMap, updates, desiredByName } = buildLibraryLayoutUpdates({
        folders,
        rootWorlds,
        prevWorlds: worlds,
      });

      updateLibraryFolderOrders((prev) => ({ ...prev, ...folderOrderMap }));

      if (desiredByName.size > 0) {
        const optimisticWorlds = worlds.map((w) => {
          const meta = desiredByName.get(w.name);
          if (!meta) return w;
          return {
            ...w,
            libraryFolder: meta.libraryFolder,
            libraryOrder: meta.libraryOrder,
            libraryFolderOrder: meta.libraryFolderOrder,
          };
        });
        syncList(optimisticWorlds);
      }

      if (updates.length === 0) return true;

      try {
        const res = await reorderWorldLibrary(updates);
        if (res?.worlds) syncList(res.worlds);
        if (selectedBookName && updates.some((u) => u.name === selectedBookName)) {
          const refreshed = await fetchWorldBook(selectedBookName);
          if (refreshed?.book) setActiveBookDoc(refreshed.book);
        }
        return true;
      } catch (err) {
        pushToast?.({
          message: err?.message || 'Failed to save lorebook order',
          tone: 'error',
        });
        await refreshWorlds();
        return false;
      }
    },
    [worlds, selectedBookName, syncList, updateLibraryFolderOrders, refreshWorlds, pushToast],
  );

  const handleRenameBook = useCallback(
    async (oldName, newName) => {
      const res = await renameWorldBook(oldName, newName);
      if (res?.worlds) syncList(res.worlds);
      if (res?.book) {
        if (selectedBookName === oldName) {
          setSelectedBookName(res.book.name);
          setActiveBookDoc(res.book);
        }
        setEditingLoreTarget((prev) =>
          prev && prev.bookName === oldName ? { ...prev, bookName: res.book.name } : prev,
        );
        pushToast?.({ message: `Renamed to "${res.book.name}"`, tone: 'success' });
      }
      return res?.book || null;
    },
    [selectedBookName, syncList, pushToast],
  );

  const handleDuplicateBook = useCallback(
    async (name) => {
      const res = await duplicateWorldBook(name);
      if (res?.worlds) syncList(res.worlds);
      if (res?.book) pushToast?.({ message: `Duplicated as "${res.book.name}"`, tone: 'success' });
      return res?.book || null;
    },
    [syncList, pushToast],
  );

  const handleDeleteBook = useCallback(
    async (name) => {
      const res = await deleteWorldBook(name);
      if (res?.worlds) syncList(res.worlds);
      if (selectedBookName === name) {
        setSelectedBookName('');
        setActiveBookDoc(null);
      }
      setEditingLoreTarget((prev) => (prev?.bookName === name ? null : prev));
      pushToast?.({ message: `Deleted lorebook "${name}"`, tone: 'info' });
    },
    [selectedBookName, syncList, pushToast],
  );

  const handleExportAllBooks = useCallback(async () => {
    if (exportingWorlds || worlds.length === 0) return;
    setExportingWorlds(true);
    try {
      const result = await downloadAllWorldBooksZip();
      pushToast?.({ message: `Exported ${result.count} lorebook(s)`, tone: 'success' });
    } catch (err) {
      pushToast?.({ message: err?.message || 'Failed to export lorebooks', tone: 'error' });
    } finally {
      setExportingWorlds(false);
    }
  }, [exportingWorlds, worlds.length, pushToast]);

  const handleExportBook = useCallback(
    async (name) => {
      try {
        const doc =
          activeBookDoc && activeBookDoc.name === name
            ? activeBookDoc
            : (await fetchWorldBook(name))?.book;
        if (!doc) return;
        const payload = serializeWorldBookDocument(doc.entries, doc.rawBookExtra);
        downloadJsonFile(payload, `${sanitizeDownloadFilename(doc.name || name)}.json`);
      } catch (err) {
        pushToast?.({ message: err?.message || 'Failed to export lorebook', tone: 'error' });
      }
    },
    [activeBookDoc, pushToast],
  );

  const handleImportBookFiles = useCallback(
    async (fileList) => {
      const files = Array.from(fileList || []);
      if (files.length === 0) return [];
      const items = [];
      for (const file of files) {
        const rawText = await file.text();
        items.push({
          name: file.name.replace(/\.json$/i, ''),
          fileName: file.name,
          data: JSON.parse(rawText),
        });
      }
      const res = await importWorldBooks(items, { overwrite: false });
      if (res?.worlds) syncList(res.worlds);
      const imported = res?.imported || [];
      if (imported.length === 1) await openBook(imported[0].name);
      if (imported.length > 0) {
        pushToast?.({
          message: `Imported ${imported.length} lorebook${imported.length === 1 ? '' : 's'}`,
          tone: 'success',
        });
      }
      return imported;
    },
    [syncList, openBook, pushToast],
  );

  const openEntryEditor = useCallback(
    (bookName, entry, isNew = false, onOpenEditorBefore) => {
      const proceed = () => {
        onOpenEditorBefore?.();
        setEditingLoreTarget({
          bookName,
          entry: normalizeLoreEntry(entry, entry?.uid ?? 0),
          isNew: Boolean(isNew),
        });
      };
      if (runWithWorkspaceUnsavedGuard) {
        runWithWorkspaceUnsavedGuard(proceed, { targetKind: 'loreEntry' });
      } else {
        proceed();
      }
    },
    [runWithWorkspaceUnsavedGuard],
  );

  const handleStartNewEntry = useCallback(
    (onOpenEditorBefore) => {
      if (!activeBookDoc) return;
      const nextUid =
        activeBookDoc.entries.reduce((max, e) => Math.max(max, Number(e.uid) || 0), -1) + 1;
      const draftEntry = createDefaultLoreEntry({}, nextUid);
      openEntryEditor(activeBookDoc.name, draftEntry, true, onOpenEditorBefore);
    },
    [activeBookDoc, openEntryEditor],
  );

  const handleSaveEditedLoreEntry = useCallback(
    async (savedEntry) => {
      if (!editingLoreTarget) return null;
      const targetBookName = editingLoreTarget.bookName;
      const doc =
        activeBookDoc && activeBookDoc.name === targetBookName
          ? activeBookDoc
          : (await fetchWorldBook(targetBookName))?.book;
      if (!doc) return null;

      const norm = normalizeLoreEntry(savedEntry, savedEntry?.uid ?? 0);
      const existsIdx = doc.entries.findIndex((e) => Number(e.uid) === Number(norm.uid));
      const nextEntries =
        existsIdx >= 0
          ? doc.entries.map((e, i) => (i === existsIdx ? norm : e))
          : [norm, ...doc.entries];

      const updatedBook = await persistBookEntries(targetBookName, nextEntries, doc.rawBookExtra);
      const committed =
        updatedBook?.entries?.find((e) => Number(e.uid) === Number(norm.uid)) || norm;
      setEditingLoreTarget({
        bookName: targetBookName,
        entry: committed,
        isNew: false,
      });
      return committed;
    },
    [editingLoreTarget, activeBookDoc, persistBookEntries],
  );

  const handleToggleEntryEnabled = useCallback(
    async (uid, enabled) => {
      if (!activeBookDoc) return;
      const nextEntries = activeBookDoc.entries.map((e) =>
        Number(e.uid) === Number(uid) ? { ...e, disable: !enabled } : e,
      );
      setActiveBookDoc((prev) => (prev ? { ...prev, entries: nextEntries } : prev));
      setEditingLoreTarget((prev) =>
        prev && prev.bookName === activeBookDoc.name && Number(prev.entry?.uid) === Number(uid)
          ? { ...prev, entry: { ...prev.entry, disable: !enabled } }
          : prev,
      );
      await persistBookEntries(activeBookDoc.name, nextEntries, activeBookDoc.rawBookExtra);
    },
    [activeBookDoc, persistBookEntries],
  );

  const handleReorderEntries = useCallback(
    async (fromIdx, toIdx, visibleList) => {
      if (!activeBookDoc || fromIdx === toIdx) return;
      const updated = reorderWorldEntries(
        activeBookDoc.entries, fromIdx, toIdx,
        Array.isArray(visibleList) ? visibleList : activeBookDoc.entries,
      );
      if (updated === activeBookDoc.entries) return;
      setActiveBookDoc((prev) => (prev ? { ...prev, entries: updated } : prev));
      await persistBookEntries(activeBookDoc.name, updated, activeBookDoc.rawBookExtra);
    },
    [activeBookDoc, persistBookEntries],
  );

  const handleDuplicateEntry = useCallback(
    async (uid) => {
      if (!activeBookDoc) return;
      const idx = activeBookDoc.entries.findIndex((e) => Number(e.uid) === Number(uid));
      if (idx < 0) return;
      const src = activeBookDoc.entries[idx];
      const nextUid =
        activeBookDoc.entries.reduce((max, e) => Math.max(max, Number(e.uid) || 0), -1) + 1;
      const clone = normalizeLoreEntry(
        {
          ...src,
          uid: nextUid,
          comment: src.comment ? `${src.comment} (Copy)` : '',
        },
        nextUid,
      );
      const nextEntries = [
        ...activeBookDoc.entries.slice(0, idx + 1),
        clone,
        ...activeBookDoc.entries.slice(idx + 1),
      ];
      await persistBookEntries(activeBookDoc.name, nextEntries, activeBookDoc.rawBookExtra);
    },
    [activeBookDoc, persistBookEntries],
  );

  const handleDeleteEntries = useCallback(
    async (uids = []) => {
      if (!activeBookDoc || uids.length === 0) return;
      const removeSet = new Set(uids.map(Number));
      const nextEntries = activeBookDoc.entries.filter((e) => !removeSet.has(Number(e.uid)));
      if (
        editingLoreTarget &&
        editingLoreTarget.bookName === activeBookDoc.name &&
        removeSet.has(Number(editingLoreTarget.entry?.uid))
      ) {
        setEditingLoreTarget(null);
      }
      await persistBookEntries(activeBookDoc.name, nextEntries, activeBookDoc.rawBookExtra);
    },
    [activeBookDoc, editingLoreTarget, persistBookEntries],
  );

  const handleBulkSetEntriesEnabled = useCallback(
    async (uids = [], enabled = true) => {
      if (!activeBookDoc || uids.length === 0) return;
      const idSet = new Set(uids.map(Number));
      const nextEntries = activeBookDoc.entries.map((e) =>
        idSet.has(Number(e.uid)) ? { ...e, disable: !enabled } : e,
      );
      await persistBookEntries(activeBookDoc.name, nextEntries, activeBookDoc.rawBookExtra);
    },
    [activeBookDoc, persistBookEntries],
  );

  const handleTransferEntries = useCallback(
    async ({ targetWorld, entryUids, mode = 'copy' }) => {
      if (!activeBookDoc || !targetWorld) return;
      const res = await transferEntriesBetweenWorlds({
        sourceWorld: activeBookDoc.name,
        targetWorld,
        entryUids,
        mode,
      });
      if (res?.sourceBook && res.sourceBook.name === activeBookDoc.name) {
        setActiveBookDoc(res.sourceBook);
      }
      if (res?.worlds) syncList(res.worlds);
      pushToast?.({
        message: `${mode === 'move' ? 'Moved' : 'Copied'} ${
          res?.transferredCount || entryUids.length
        } entr${(res?.transferredCount || entryUids.length) === 1 ? 'y' : 'ies'} to "${targetWorld}"`,
        tone: 'success',
      });
    },
    [activeBookDoc, syncList, pushToast],
  );

  const handleRunLiveScan = useCallback(
    async ({
      customText = '',
      characterAvatar = '',
      chatFileName = '',
      personaLorebook = '',
      useActiveContext = true,
    } = {}) => {
      setScanningPreview(true);
      try {
        const res = await testWorldScanOnServer({
          worldName: selectedBookName || '',
          customText,
          characterAvatar,
          chatFileName,
          personaLorebook,
          useActiveContext,
        });
        setLiveScanResult(res);
        return res;
      } catch (err) {
        pushToast?.({ message: err?.message || 'Scan test failed', tone: 'error' });
        return null;
      } finally {
        setScanningPreview(false);
      }
    },
    [selectedBookName, pushToast],
  );

  return {
    worlds,
    scanSettings,
    loadingWorlds,
    selectedBookName,
    activeBookDoc,
    loadingBook,
    editingLoreTarget,
    setEditingLoreTarget,
    loreEditorSheetRef,
    liveScanResult,
    setLiveScanResult,
    scanningPreview,
    draftLibraryFolders,
    libraryFolderOrders,
    refreshWorlds,
    openBook,
    handleToggleGlobalWorld,
    handlePatchScanSettings,
    handleCreateBook,
    handlePatchBookOrganization,
    handleSetBookCoverImage,
    handleMoveBookToLibraryFolder,
    handleCreateLibraryFolder,
    handleRenameLibraryFolder,
    handleDissolveLibraryFolder,
    handleCommitLibraryLayout,
    handleRenameBook,
    handleDuplicateBook,
    handleDeleteBook,
    handleExportBook,
    handleExportAllBooks,
    exportingWorlds,
    handleImportBookFiles,
    openEntryEditor,
    handleStartNewEntry,
    handleSaveEditedLoreEntry,
    handleToggleEntryEnabled,
    handleReorderEntries,
    handleDuplicateEntry,
    handleDeleteEntries,
    handleBulkSetEntriesEnabled,
    handleTransferEntries,
    handleRunLiveScan,
  };
}

