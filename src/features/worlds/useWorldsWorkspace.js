import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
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
} from '@core/worlds/worldsApi.js';
import {
  readCachedWorldDraft,
  readCachedWorldDraftRecord,
  writeCachedWorldDraft,
} from '@core/session/sessionApi.js';
import {
  serializeWorldBookComparable,
  buildCompactWorldDraft,
  applyWorldDraftToDiskBook,
  resolveAuthoritativeWorldDraft,
} from '@core/worlds/worldDraftHelpers.js';
import { DEFAULT_WORLD_SCAN_SETTINGS } from '@core/worlds/worldInfoModel.js';
import { mergeLoreRetrievalSettings } from '@core/lore/retrievalSettings.js';
import {
  createDefaultLoreEntry,
  normalizeLoreEntry,
  serializeWorldBookDocument,
} from '@core/worlds/worldInfoSerializer.js';
import {
  buildLibraryLayoutUpdates,
  extractWorldBookOrganization,
  mergeWorldBookOrganizationIntoExtra,
} from '@core/worlds/worldBookOrganization.js';
import { moveWorldTreeNode } from '@core/worlds/worldEntryTree.js';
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
  ensureSessionPromise,
  queueSessionPatch,
  runWithWorkspaceUnsavedGuard,
  pushToast,
} = {}) {
  const [worlds, setWorlds] = useState([]);
  const [scanSettings, setScanSettings] = useState(DEFAULT_WORLD_SCAN_SETTINGS);
  const [scanSettingsPending, setScanSettingsPending] = useState(0);
  const [scanSettingsSaveError, setScanSettingsSaveError] = useState(false);
  const scanSettingsRevisionRef = useRef(0);
  const scanSettingsSaveQueueRef = useRef(Promise.resolve());
  const [loadingWorlds, setLoadingWorlds] = useState(false);
  const [exportingWorlds, setExportingWorlds] = useState(false);

  const [selectedBookName, setSelectedBookName] = useState('');
  const [activeBookDoc, setActiveBookDoc] = useState(null);
  const [cleanBookSnapshot, setCleanBookSnapshot] = useState('');
  const [loadingBook, setLoadingBook] = useState(false);
  const [savingBook, setSavingBook] = useState(false);

  const [editingLoreTarget, setEditingLoreTarget] = useState(null);
  const loreEditorSheetRef = useRef(null);

  const activeBookDocRef = useRef(null);
  activeBookDocRef.current = activeBookDoc;
  const cleanBookSnapshotRef = useRef('');
  cleanBookSnapshotRef.current = cleanBookSnapshot;
  const lastSavedWorldDraftSigRef = useRef(null);
  const authoritativeDraftRef = useRef(null);
  const worldDraftBootReadyRef = useRef(false);
  const pushToastRef = useRef(pushToast);
  pushToastRef.current = pushToast;
  const onSyncAvailableWorldsRef = useRef(onSyncAvailableWorlds);
  onSyncAvailableWorldsRef.current = onSyncAvailableWorlds;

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

  const syncList = useCallback((nextWorlds) => {
    if (!Array.isArray(nextWorlds)) return;
    setWorlds(nextWorlds);
    onSyncAvailableWorldsRef.current?.(nextWorlds);
  }, []);

  const refreshWorlds = useCallback(async () => {
    const revision = scanSettingsRevisionRef.current;
    setLoadingWorlds(true);
    try {
      const res = await fetchWorldsOverview();
      if (res?.worlds) syncList(res.worlds);
      if (res?.scanSettings && revision === scanSettingsRevisionRef.current) setScanSettings(res.scanSettings);
      return res;
    } catch {
      return null;
    } finally {
      setLoadingWorlds(false);
    }
  }, [syncList]);

  const clearWorldDraftPersistence = useCallback(
    ({ immediate = true } = {}) => {
      const clearTs = Date.now();
      lastSavedWorldDraftSigRef.current = null;
      authoritativeDraftRef.current = null;
      writeCachedWorldDraft(null, { updatedAtMs: clearTs });
      queueSessionPatch?.({ worldDraft: null }, { immediate });
    },
    [queueSessionPatch],
  );

  const syncWorldDraftPersistence = useCallback(
    (doc, cleanSnap, { immediate = false, comparableSig = null } = {}) => {
      if (!doc?.name || !cleanSnap) return;
      const currentSig = comparableSig ?? serializeWorldBookComparable(doc);
      if (currentSig !== cleanSnap) {
        if (!immediate && lastSavedWorldDraftSigRef.current === currentSig) return;
        lastSavedWorldDraftSigRef.current = currentSig;
        const compactDraft = buildCompactWorldDraft(doc, Date.now());
        const storedDraft = writeCachedWorldDraft(compactDraft);
        authoritativeDraftRef.current = storedDraft;
        queueSessionPatch?.({ worldDraft: storedDraft }, { immediate });
      } else if (
        lastSavedWorldDraftSigRef.current !== null ||
        readCachedWorldDraft()?.bookName === doc.name
      ) {
        clearWorldDraftPersistence({ immediate });
      }
    },
    [queueSessionPatch, clearWorldDraftPersistence],
  );

  const activeBookComparable = useMemo(() => {
    if (!activeBookDoc) return '';
    return serializeWorldBookComparable(activeBookDoc);
  }, [activeBookDoc]);

  const isCurrentBookDirty = useMemo(() => {
    if (!activeBookDoc || !cleanBookSnapshot) return false;
    return activeBookComparable !== cleanBookSnapshot;
  }, [activeBookDoc, activeBookComparable, cleanBookSnapshot]);

  const applyDraftBookDoc = useCallback(
    (nextDoc, { immediate = true } = {}) => {
      if (!nextDoc) return null;
      activeBookDocRef.current = nextDoc;
      setActiveBookDoc(nextDoc);
      syncWorldDraftPersistence(nextDoc, cleanBookSnapshotRef.current, { immediate });
      return nextDoc;
    },
    [syncWorldDraftPersistence],
  );

  const openBook = useCallback(
    async (bookName, { discardDraft = false } = {}) => {
      const clean = String(bookName || '').trim();
      if (discardDraft) {
        clearWorldDraftPersistence({ immediate: true });
      }
      if (!clean) {
        setSelectedBookName('');
        activeBookDocRef.current = null;
        setActiveBookDoc(null);
        cleanBookSnapshotRef.current = '';
        setCleanBookSnapshot('');
        return;
      }
      setSelectedBookName(clean);
      setLoadingBook(true);
      try {
        const res = await fetchWorldBook(clean);
        if (res?.book) {
          const diskBook = res.book;
          const diskSnap = serializeWorldBookComparable(diskBook);
          cleanBookSnapshotRef.current = diskSnap;
          setCleanBookSnapshot(diskSnap);

          const pendingDraft = !discardDraft ? authoritativeDraftRef.current : null;
          if (pendingDraft && pendingDraft.bookName === diskBook.name) {
            const restored = applyWorldDraftToDiskBook(diskBook, pendingDraft);
            lastSavedWorldDraftSigRef.current = serializeWorldBookComparable(restored);
            activeBookDocRef.current = restored;
            setActiveBookDoc(restored);
          } else {
            lastSavedWorldDraftSigRef.current = null;
            activeBookDocRef.current = diskBook;
            setActiveBookDoc(diskBook);
          }
        }
      } catch (err) {
        pushToastRef.current?.({ message: err?.message || 'Failed to open lorebook', tone: 'error' });
        setSelectedBookName('');
        activeBookDocRef.current = null;
        setActiveBookDoc(null);
        cleanBookSnapshotRef.current = '';
        setCleanBookSnapshot('');
      } finally {
        setLoadingBook(false);
      }
    },
    [clearWorldDraftPersistence],
  );

  const bootRunRef = useRef(false);
  useEffect(() => {
    if (bootRunRef.current) return undefined;
    bootRunRef.current = true;
    let cancelled = false;
    (async () => {
      const [overviewRes, sessionRes] = await Promise.all([
        refreshWorlds(),
        ensureSessionPromise ? ensureSessionPromise().catch(() => null) : Promise.resolve(null),
      ]);
      if (cancelled) return;

      const resolved = resolveAuthoritativeWorldDraft({
        localRecord: readCachedWorldDraftRecord(),
        serverDraft: sessionRes?.worldDraft || null,
        serverDraftUpdatedAtMs: sessionRes?.worldDraftUpdatedAtMs || 0,
      });
      const savedDraft = resolved.draft;
      authoritativeDraftRef.current = savedDraft;

      if (resolved.needsLocalSync) {
        writeCachedWorldDraft(savedDraft, {
          updatedAtMs:
            savedDraft?.updatedAtMs || sessionRes?.worldDraftUpdatedAtMs || Date.now(),
        });
      }
      if (resolved.needsServerSync) {
        queueSessionPatch?.({ worldDraft: savedDraft || null }, { immediate: true });
      }
      worldDraftBootReadyRef.current = true;

      if (savedDraft?.bookName) {
        const list = Array.isArray(overviewRes?.worlds) ? overviewRes.worlds : [];
        const exists = list.some((w) => w.name === savedDraft.bookName);
        if (exists) {
          await openBook(savedDraft.bookName);
        } else if (list.length > 0) {
          clearWorldDraftPersistence({ immediate: true });
        }
      }
    })();
    return () => {
      cancelled = true;
      bootRunRef.current = false;
    };
  }, [refreshWorlds, ensureSessionPromise, queueSessionPatch, openBook, clearWorldDraftPersistence]);

  useEffect(() => {
    if (!worldDraftBootReadyRef.current) return;
    if (activeBookDoc?.name && cleanBookSnapshot) {
      syncWorldDraftPersistence(activeBookDoc, cleanBookSnapshot, {
        immediate: false,
        comparableSig: activeBookComparable,
      });
    }
  }, [activeBookDoc, activeBookComparable, cleanBookSnapshot, syncWorldDraftPersistence]);

  const handleSaveActiveBook = useCallback(async () => {
    if (savingBook) return null;
    let effectiveDoc = activeBookDocRef.current;
    if (!effectiveDoc?.name) return null;

    if (loreEditorSheetRef.current?.isDirty) {
      const applied = await loreEditorSheetRef.current.save?.();
      if (applied === false) return null;
      effectiveDoc = activeBookDocRef.current || effectiveDoc;
    }

    setSavingBook(true);
    try {
      const validUids = (effectiveDoc.entries || []).map((e) => e.uid);
      const mergedExtra = mergeWorldBookOrganizationIntoExtra(
        effectiveDoc.rawBookExtra || {},
        effectiveDoc.organization || {},
        validUids,
      );
      const res = await saveWorldBook(effectiveDoc.name, {
        entries: effectiveDoc.entries,
        rawBookExtra: mergedExtra,
      });
      if (res?.book) {
        clearWorldDraftPersistence({ immediate: true });
        const nextSnap = serializeWorldBookComparable(res.book);
        cleanBookSnapshotRef.current = nextSnap;
        setCleanBookSnapshot(nextSnap);
        activeBookDocRef.current = res.book;
        setActiveBookDoc(res.book);
      }
      if (res?.worlds) syncList(res.worlds);
      pushToast?.({ message: `Saved lorebook "${effectiveDoc.name}"`, tone: 'success' });
      return res?.book || null;
    } catch (err) {
      pushToast?.({ message: err?.message || 'Failed to save lorebook', tone: 'error' });
      return null;
    } finally {
      setSavingBook(false);
    }
  }, [savingBook, clearWorldDraftPersistence, syncList, pushToast]);

  const handleRevertActiveBook = useCallback(async () => {
    const targetName = activeBookDocRef.current?.name || selectedBookName;
    if (!targetName) return null;
    setLoadingBook(true);
    try {
      const res = await fetchWorldBook(targetName);
      if (!res?.book) return null;
      const diskBook = res.book;
      clearWorldDraftPersistence({ immediate: true });
      const nextSnap = serializeWorldBookComparable(diskBook);
      cleanBookSnapshotRef.current = nextSnap;
      setCleanBookSnapshot(nextSnap);
      activeBookDocRef.current = diskBook;
      setActiveBookDoc(diskBook);

      if (editingLoreTarget && editingLoreTarget.bookName === diskBook.name) {
        const freshEntry = diskBook.entries.find(
          (e) => Number(e.uid) === Number(editingLoreTarget.entry?.uid),
        );
        if (freshEntry) {
          setEditingLoreTarget({
            bookName: diskBook.name,
            entry: normalizeLoreEntry(freshEntry, freshEntry.uid),
            isNew: false,
          });
          loreEditorSheetRef.current?.discard?.();
        } else {
          setEditingLoreTarget(null);
        }
      }

      pushToast?.({ message: `Reverted unsaved edits for "${diskBook.name}"`, tone: 'info' });
      return diskBook;
    } catch (err) {
      pushToast?.({ message: err?.message || 'Failed to revert lorebook', tone: 'error' });
      return null;
    } finally {
      setLoadingBook(false);
    }
  }, [selectedBookName, editingLoreTarget, clearWorldDraftPersistence, pushToast]);

  const persistBookEntries = useCallback(
    async (bookName, nextEntries, rawBookExtra) => {
      const res = await saveWorldBook(bookName, { entries: nextEntries, rawBookExtra });
      if (res?.book && bookName === selectedBookName) {
        const nextSnap = serializeWorldBookComparable(res.book);
        cleanBookSnapshotRef.current = nextSnap;
        setCleanBookSnapshot(nextSnap);
        activeBookDocRef.current = res.book;
        setActiveBookDoc(res.book);
      }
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
      const revision = ++scanSettingsRevisionRef.current;
      setScanSettingsPending((count) => count + 1);
      setScanSettingsSaveError(false);
      setScanSettings((prev) => ({
        ...prev, ...patch,
        ...(patch.retrieval ? { retrieval: mergeLoreRetrievalSettings(prev.retrieval, patch.retrieval) } : {}),
      }));
      // Keep server writes ordered, and never replace newer optimistic edits
      // with a response to an earlier position in an active slider drag.
      const save = scanSettingsSaveQueueRef.current.then(() => updateWorldScanSettings(patch));
      scanSettingsSaveQueueRef.current = save.catch(() => {});
      try {
        const res = await save;
        if (res?.scanSettings && revision === scanSettingsRevisionRef.current) setScanSettings(res.scanSettings);
        if (res?.worlds) syncList(res.worlds);
      } catch (err) {
        setScanSettingsSaveError(true);
        pushToast?.({ message: err?.message || 'Failed to save scan settings', tone: 'error' });
      } finally {
        setScanSettingsPending((count) => Math.max(0, count - 1));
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
        clearWorldDraftPersistence({ immediate: true });
        const nextSnap = serializeWorldBookComparable(res.book);
        cleanBookSnapshotRef.current = nextSnap;
        setCleanBookSnapshot(nextSnap);
        activeBookDocRef.current = res.book;
        setSelectedBookName(res.book.name);
        setActiveBookDoc(res.book);
        pushToast?.({ message: `Created lorebook "${res.book.name}"`, tone: 'success' });
      }
      return res?.book || null;
    },
    [syncList, pushToast],
  );

  const handlePatchBookOrganization = useCallback(
    async (worldName, orgPatch = {}, { toastMessage = '', persistToDisk = false } = {}) => {
      const target = String(worldName || '').trim();
      if (!target) return null;

      const isLibraryLevelPatch =
        persistToDisk || 'coverImage' in orgPatch || 'libraryFolder' in orgPatch;

      if (!isLibraryLevelPatch && target === selectedBookName && activeBookDocRef.current?.name === target) {
        const baseDoc = activeBookDocRef.current;
        const validUids = (baseDoc.entries || []).map((e) => e.uid);
        const nextRawExtra = mergeWorldBookOrganizationIntoExtra(
          baseDoc.rawBookExtra || {},
          orgPatch,
          validUids,
        );
        const nextOrg = extractWorldBookOrganization(nextRawExtra, validUids);
        const nextDoc = {
          ...baseDoc,
          rawBookExtra: nextRawExtra,
          organization: nextOrg,
        };
        applyDraftBookDoc(nextDoc, { immediate: true });
        return nextDoc;
      }

      try {
        const res = await patchWorldBookOrganization(target, orgPatch);
        if (res?.worlds) syncList(res.worlds);
        if (res?.book && target === selectedBookName) {
          const curDoc = activeBookDocRef.current;
          if (curDoc && curDoc.name === target && serializeWorldBookComparable(curDoc) !== cleanBookSnapshotRef.current) {
            const validUids = (curDoc.entries || []).map((e) => e.uid);
            const mergedExtra = mergeWorldBookOrganizationIntoExtra(
              res.book.rawBookExtra || {},
              {
                sections: curDoc.organization?.sections,
                folders: curDoc.organization?.folders,
                entryPlacement: curDoc.organization?.entryPlacement,
                treeOrder: curDoc.organization?.treeOrder,
              },
              validUids,
            );
            const nextDoc = {
              ...res.book,
              entries: curDoc.entries,
              rawBookExtra: mergedExtra,
              organization: extractWorldBookOrganization(mergedExtra, validUids),
            };
            activeBookDocRef.current = nextDoc;
            setActiveBookDoc(nextDoc);
          } else {
            const nextSnap = serializeWorldBookComparable(res.book);
            cleanBookSnapshotRef.current = nextSnap;
            setCleanBookSnapshot(nextSnap);
            activeBookDocRef.current = res.book;
            setActiveBookDoc(res.book);
          }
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
    [selectedBookName, syncList, pushToast, applyDraftBookDoc],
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
          const curDoc = activeBookDocRef.current;
          const diskSnap = serializeWorldBookComparable(res.book);
          cleanBookSnapshotRef.current = diskSnap;
          setCleanBookSnapshot(diskSnap);
          setSelectedBookName(res.book.name);
          if (curDoc && curDoc.name === oldName && serializeWorldBookComparable(curDoc) !== diskSnap) {
            const renamedDraft = { ...curDoc, name: res.book.name, fileName: res.book.fileName };
            applyDraftBookDoc(renamedDraft, { immediate: true });
          } else {
            activeBookDocRef.current = res.book;
            setActiveBookDoc(res.book);
          }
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
        clearWorldDraftPersistence({ immediate: true });
        setSelectedBookName('');
        activeBookDocRef.current = null;
        setActiveBookDoc(null);
        cleanBookSnapshotRef.current = '';
        setCleanBookSnapshot('');
      } else if (authoritativeDraftRef.current?.bookName === name) {
        clearWorldDraftPersistence({ immediate: true });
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
      const isEditingActiveBook =
        activeBookDocRef.current && activeBookDocRef.current.name === targetBookName;
      const doc = isEditingActiveBook
        ? activeBookDocRef.current
        : (await fetchWorldBook(targetBookName))?.book;
      if (!doc) return null;

      const norm = normalizeLoreEntry(savedEntry, savedEntry?.uid ?? 0);
      const existsIdx = doc.entries.findIndex((e) => Number(e.uid) === Number(norm.uid));
      const nextEntries =
        existsIdx >= 0
          ? doc.entries.map((e, i) => (i === existsIdx ? norm : e))
          : [norm, ...doc.entries];

      if (isEditingActiveBook) {
        const nextDoc = { ...doc, entries: nextEntries };
        applyDraftBookDoc(nextDoc, { immediate: true });
        setEditingLoreTarget({
          bookName: targetBookName,
          entry: norm,
          isNew: false,
        });
        return norm;
      }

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
    [editingLoreTarget, applyDraftBookDoc, persistBookEntries],
  );

  const handleToggleEntryEnabled = useCallback(
    async (uid, enabled) => {
      const baseDoc = activeBookDocRef.current;
      if (!baseDoc) return;
      const nextEntries = baseDoc.entries.map((e) =>
        Number(e.uid) === Number(uid) ? { ...e, disable: !enabled } : e,
      );
      applyDraftBookDoc({ ...baseDoc, entries: nextEntries }, { immediate: true });
      setEditingLoreTarget((prev) =>
        prev && prev.bookName === baseDoc.name && Number(prev.entry?.uid) === Number(uid)
          ? { ...prev, entry: { ...prev.entry, disable: !enabled } }
          : prev,
      );
    },
    [applyDraftBookDoc],
  );

  const handleUpdateEntryOrder = useCallback(
    async (uid, nextOrder) => {
      const baseDoc = activeBookDocRef.current;
      if (!baseDoc) return;
      const parsed = Math.trunc(Number(nextOrder));
      if (!Number.isFinite(parsed)) return;
      const targetEntry = baseDoc.entries.find((e) => Number(e.uid) === Number(uid));
      if (!targetEntry || Number(targetEntry.order) === parsed) return;
      const nextEntries = baseDoc.entries.map((e) =>
        Number(e.uid) === Number(uid) ? { ...e, order: parsed } : e,
      );
      applyDraftBookDoc({ ...baseDoc, entries: nextEntries }, { immediate: true });
      setEditingLoreTarget((prev) =>
        prev && prev.bookName === baseDoc.name && Number(prev.entry?.uid) === Number(uid)
          ? { ...prev, entry: { ...prev.entry, order: parsed } }
          : prev,
      );
    },
    [applyDraftBookDoc],
  );

  const handleMoveTreeNode = useCallback(
    async (sourceScopeId, sourceIndex, targetScopeId, targetIndex) => {
      const baseDoc = activeBookDocRef.current;
      if (!baseDoc || loadingBook) return;
      const organization = moveWorldTreeNode(baseDoc.entries, baseDoc.organization,
        sourceScopeId, sourceIndex, targetScopeId, targetIndex);
      if (!organization) return;
      await handlePatchBookOrganization(baseDoc.name, organization);
    },
    [loadingBook, handlePatchBookOrganization],
  );

  const handleDuplicateEntry = useCallback(
    async (uid, bookName = activeBookDocRef.current?.name) => {
      if (!bookName) return;
      const isEditingActiveBook =
        activeBookDocRef.current && activeBookDocRef.current.name === bookName;
      const doc = isEditingActiveBook
        ? activeBookDocRef.current
        : (await fetchWorldBook(bookName))?.book;
      if (!doc) return;
      const idx = doc.entries.findIndex((e) => Number(e.uid) === Number(uid));
      if (idx < 0) return;
      const src = doc.entries[idx];
      const nextUid =
        doc.entries.reduce((max, e) => Math.max(max, Number(e.uid) || 0), -1) + 1;
      const clone = normalizeLoreEntry(
        {
          ...src,
          uid: nextUid,
          comment: src.comment ? `${src.comment} (Copy)` : '',
        },
        nextUid,
      );
      const nextEntries = [
        ...doc.entries.slice(0, idx + 1),
        clone,
        ...doc.entries.slice(idx + 1),
      ];
      if (isEditingActiveBook) {
        applyDraftBookDoc({ ...doc, entries: nextEntries }, { immediate: true });
        return clone;
      }
      const updated = await persistBookEntries(doc.name, nextEntries, doc.rawBookExtra);
      return updated?.entries?.find((entry) => Number(entry.uid) === nextUid) || clone;
    },
    [applyDraftBookDoc, persistBookEntries],
  );

  const handleDeleteEntries = useCallback(
    async (uids = [], bookName = activeBookDocRef.current?.name) => {
      if (!bookName || uids.length === 0) return;
      const isEditingActiveBook =
        activeBookDocRef.current && activeBookDocRef.current.name === bookName;
      const doc = isEditingActiveBook
        ? activeBookDocRef.current
        : (await fetchWorldBook(bookName))?.book;
      if (!doc) return;
      const removeSet = new Set(uids.map(Number));
      const nextEntries = doc.entries.filter((e) => !removeSet.has(Number(e.uid)));
      if (isEditingActiveBook) {
        applyDraftBookDoc({ ...doc, entries: nextEntries }, { immediate: true });
      } else {
        await persistBookEntries(doc.name, nextEntries, doc.rawBookExtra);
      }
      if (
        editingLoreTarget &&
        editingLoreTarget.bookName === doc.name &&
        removeSet.has(Number(editingLoreTarget.entry?.uid))
      ) {
        setEditingLoreTarget(null);
      }
    },
    [editingLoreTarget, applyDraftBookDoc, persistBookEntries],
  );

  const handleBulkSetEntriesEnabled = useCallback(
    async (uids = [], enabled = true) => {
      const baseDoc = activeBookDocRef.current;
      if (!baseDoc || uids.length === 0) return;
      const idSet = new Set(uids.map(Number));
      const nextEntries = baseDoc.entries.map((e) =>
        idSet.has(Number(e.uid)) ? { ...e, disable: !enabled } : e,
      );
      applyDraftBookDoc({ ...baseDoc, entries: nextEntries }, { immediate: true });
    },
    [applyDraftBookDoc],
  );

  const handleBulkSetEntriesStrategy = useCallback(async (uids = [], strategy) => {
    const baseDoc = activeBookDocRef.current;
    if (!baseDoc || !uids.length || !['auto', 'keywords_only', 'constant'].includes(strategy)) return;
    const ids = new Set(uids.map(Number));
    const entries = baseDoc.entries.map((entry) => ids.has(Number(entry.uid))
      ? { ...entry, constant: strategy === 'constant', retrievalMode: strategy === 'constant' ? entry.retrievalMode : strategy }
      : entry);
    applyDraftBookDoc({ ...baseDoc, entries }, { immediate: true });
  }, [applyDraftBookDoc]);

  const handleEditorEntryAction = useCallback((action, target) => {
    if (!target || target.isNew) return;
    const proceed = async () => {
      try {
        if (action === 'duplicate') {
          const entry = await handleDuplicateEntry(target.entry.uid, target.bookName);
          if (entry) setEditingLoreTarget({ bookName: target.bookName, entry, isNew: false });
        } else if (action === 'delete') {
          await handleDeleteEntries([target.entry.uid], target.bookName);
        }
      } catch (err) {
        pushToast?.({ message: err?.message || 'Failed to update lore entry', tone: 'error' });
      }
    };
    if (runWithWorkspaceUnsavedGuard) runWithWorkspaceUnsavedGuard(proceed, { targetKind: 'loreEntry' });
    else proceed();
  }, [handleDuplicateEntry, handleDeleteEntries, runWithWorkspaceUnsavedGuard, pushToast]);

  const handleOpenInspectorEntry = useCallback((item, onOpenEditorBefore) => {
    if (!item?.book || item.uid == null) return;
    const proceed = async () => {
      try {
        const doc = (await fetchWorldBook(item.book))?.book;
        const entry = doc?.entries?.find((candidate) => Number(candidate.uid) === Number(item.uid));
        if (!entry) throw new Error('Lore entry no longer exists');
        onOpenEditorBefore?.();
        const diskSnap = serializeWorldBookComparable(doc);
        cleanBookSnapshotRef.current = diskSnap;
        setCleanBookSnapshot(diskSnap);
        setSelectedBookName(doc.name);
        const pendingDraft = authoritativeDraftRef.current;
        const effectiveDoc =
          pendingDraft && pendingDraft.bookName === doc.name
            ? applyWorldDraftToDiskBook(doc, pendingDraft)
            : doc;
        activeBookDocRef.current = effectiveDoc;
        setActiveBookDoc(effectiveDoc);
        const effectiveEntry =
          effectiveDoc.entries.find((candidate) => Number(candidate.uid) === Number(item.uid)) || entry;
        setEditingLoreTarget({ bookName: doc.name, entry: normalizeLoreEntry(effectiveEntry, effectiveEntry.uid), isNew: false });
      } catch (err) {
        pushToast?.({ message: err?.message || 'Failed to open lore entry', tone: 'error' });
      }
    };
    if (runWithWorkspaceUnsavedGuard) runWithWorkspaceUnsavedGuard(proceed);
    else proceed();
  }, [runWithWorkspaceUnsavedGuard, pushToast]);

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
        clearWorldDraftPersistence({ immediate: true });
        const nextSnap = serializeWorldBookComparable(res.sourceBook);
        cleanBookSnapshotRef.current = nextSnap;
        setCleanBookSnapshot(nextSnap);
        activeBookDocRef.current = res.sourceBook;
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

  return {
    scanSettingsPending,
    scanSettingsSaveError,
    worlds,
    scanSettings,
    loadingWorlds,
    selectedBookName,
    activeBookDoc,
    loadingBook,
    savingBook,
    isCurrentBookDirty,
    handleSaveActiveBook,
    handleRevertActiveBook,
    editingLoreTarget,
    setEditingLoreTarget,
    loreEditorSheetRef,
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
    handleUpdateEntryOrder,
    handleMoveTreeNode,
    handleDuplicateEntry,
    handleDeleteEntries,
    handleBulkSetEntriesEnabled,
    handleBulkSetEntriesStrategy,
    handleEditorEntryAction,
    handleOpenInspectorEntry,
    handleTransferEntries,
  };
}

