import React, {
  useState,
  useEffect,
  useLayoutEffect,
  useCallback,
  useMemo,
  useRef,
} from 'react';
import {
  Button,
  Icon,
  Input,
  Modal,
  OverlayScrollArea,
  ProgressIndicator,
} from '@ui/index.js';
import {
  fetchMediaFolders,
  createMediaFolder,
  fetchMediaItems,
  uploadMediaItems,
  deleteMediaItems,
  moveMediaItems,
  readFileAsDataUrl,
} from '@core/media/mediaApi.js';
import {
  enrichMediaItem,
  filterMediaItems,
  formatMediaBytes,
  isImageFile,
  isVideoFile,
} from '@core/media/mediaModel.js';
import {
  DEFAULT_GRID_GAP,
  computeGridGeometry,
  buildVirtualizedMasonryLayout,
  computeVisibleMasonryNodes,
} from '@core/media/mediaVirtualMath.js';
import { MediaCinemaOverlay } from './MediaCinemaOverlay.jsx';
import './MediaGalleryStudio.css';

const STORAGE_KEYS = {
  sort: 'bb_mgallery_sort',
  tileSize: 'bb_mgallery_tilesize',
  previewOpen: 'bb_mgallery_preview_open',
  sidebarWidth: 'bb_mgallery_sidebar_w',
  previewWidth: 'bb_mgallery_preview_w',
};

const DEFAULT_SIDEBAR_WIDTH = 232;
const MIN_SIDEBAR_WIDTH = 170;
const MAX_SIDEBAR_WIDTH = 380;

const DEFAULT_PREVIEW_WIDTH = 340;
const MIN_PREVIEW_WIDTH = 240;
const MAX_PREVIEW_WIDTH = 560;

const MIN_BROWSER_WIDTH = 280;

function readClampedWidth(key, fallback, min, max) {
  const num = Number(readStorage(key, String(fallback)));
  if (!Number.isFinite(num)) return fallback;
  return Math.max(min, Math.min(max, Math.round(num)));
}

function readStorage(key, fallback) {
  try {
    const val = window.localStorage.getItem(key);
    return val !== null && val !== '' ? val : fallback;
  } catch {
    return fallback;
  }
}

function writeStorage(key, val) {
  try {
    window.localStorage.setItem(key, String(val));
  } catch {
    // ignore storage errors
  }
}

export function MediaGalleryStudio({
  active = true,
  scenarioFolder = '',
  onAttachFiles,
  onNotifyToast,
  onClose,
}) {
  const [folders, setFolders] = useState([]);
  const [currentFolder, setCurrentFolder] = useState(() => scenarioFolder || '');
  const [followScenario, setFollowScenario] = useState(true);
  const [folderQuery, setFolderQuery] = useState('');
  const [sidebarOpen, setSidebarOpen] = useState(true);
  const [previewOpen, setPreviewOpen] = useState(
    () => readStorage(STORAGE_KEYS.previewOpen, '1') !== '0',
  );
  const [sidebarWidth, setSidebarWidth] = useState(() =>
    readClampedWidth(
      STORAGE_KEYS.sidebarWidth,
      DEFAULT_SIDEBAR_WIDTH,
      MIN_SIDEBAR_WIDTH,
      MAX_SIDEBAR_WIDTH,
    ),
  );
  const [previewWidth, setPreviewWidth] = useState(() =>
    readClampedWidth(
      STORAGE_KEYS.previewWidth,
      DEFAULT_PREVIEW_WIDTH,
      MIN_PREVIEW_WIDTH,
      MAX_PREVIEW_WIDTH,
    ),
  );
  const [resizingPane, setResizingPane] = useState(null); // 'sidebar' | 'preview' | null
  const explorerRef = useRef(null);

  const [items, setItems] = useState([]);
  const [loadingFolders, setLoadingFolders] = useState(false);
  const [loadingItems, setLoadingItems] = useState(false);
  const [uploading, setUploading] = useState(false);

  const [searchQuery, setSearchQuery] = useState('');
  const [mediaFilter, setMediaFilter] = useState('all'); // 'all' | 'image' | 'video'
  const [sortMode, setSortMode] = useState(() => readStorage(STORAGE_KEYS.sort, 'dateDesc'));
  const [tileSize, setTileSize] = useState(
    () => Number(readStorage(STORAGE_KEYS.tileSize, '116')) || 116,
  );
  const [filtersDrawerOpen, setFiltersDrawerOpen] = useState(false);

  const [multiSelectActive, setMultiSelectActive] = useState(false);
  const [selectedUrls, setSelectedUrls] = useState(() => new Set());
  const lastClickedIndexRef = useRef(-1);

  const [activeIndex, setActiveIndex] = useState(0);
  const [stageZoom, setStageZoom] = useState(1);
  const [stagePan, setStagePan] = useState({ x: 0, y: 0 });
  const stagePanningRef = useRef(false);
  const stagePanStartRef = useRef({ x: 0, y: 0 });
  const stagePanRef = useRef(stagePan);
  stagePanRef.current = stagePan;

  const [cinemaOpen, setCinemaOpen] = useState(false);
  const [dragOver, setDragOver] = useState(false);

  // Virtualized grid viewport metrics
  const matrixViewportRef = useRef(null);
  const scrollRafRef = useRef(0);
  const [viewportMetrics, setViewportMetrics] = useState({
    width: 540,
    height: 560,
    scrollTop: 0,
  });
  const [ratioOverrides, setRatioOverrides] = useState(() => new Map());

  const recordMeasuredRatio = useCallback((url, w, h) => {
    if (!url || !w || !h) return;
    const ratio = w / h;
    if (!Number.isFinite(ratio) || ratio <= 0) return;
    setRatioOverrides((prev) => {
      const existing = prev.get(url);
      if (existing && Math.abs(existing - ratio) < 0.01) return prev;
      const next = new Map(prev);
      next.set(url, ratio);
      return next;
    });
  }, []);

  // Sub-modals
  const [newFolderModalOpen, setNewFolderModalOpen] = useState(false);
  const [newFolderName, setNewFolderName] = useState('');
  const [deleteConfirmItems, setDeleteConfirmItems] = useState(null);
  const [moveModalItems, setMoveModalItems] = useState(null);
  const [moveTargetFolder, setMoveTargetFolder] = useState('');
  const [busyMutation, setBusyMutation] = useState(false);

  const fileInputRef = useRef(null);

  const notify = useCallback(
    (message, tone = 'info') => {
      onNotifyToast?.(message, tone);
    },
    [onNotifyToast],
  );

  // Sync active scenario folder
  useEffect(() => {
    if (!active) return;
    if (followScenario && scenarioFolder) {
      setCurrentFolder((prev) => {
        if (prev !== scenarioFolder) {
          setSelectedUrls(new Set());
          setActiveIndex(0);
          if (matrixViewportRef.current) matrixViewportRef.current.scrollTop = 0;
        }
        return scenarioFolder;
      });
    }
  }, [active, followScenario, scenarioFolder]);

  const loadFolders = useCallback(
    async (signal) => {
      setLoadingFolders(true);
      try {
        const list = await fetchMediaFolders({ scenarioFolder, signal });
        setFolders(list);
        setCurrentFolder((prev) => {
          if (prev) return prev;
          if (scenarioFolder) return scenarioFolder;
          return list[0]?.name || '';
        });
      } catch (err) {
        if (err?.name !== 'AbortError') {
          notify(err?.message || 'Failed to load media folders.', 'error');
        }
      } finally {
        setLoadingFolders(false);
      }
    },
    [scenarioFolder, notify],
  );

  const loadItems = useCallback(
    async (folder, sort, signal) => {
      if (!folder) {
        setItems([]);
        return;
      }
      setLoadingItems(true);
      try {
        const res = await fetchMediaItems(folder, { sort, signal });
        const enriched = (res.items || []).map((raw) => enrichMediaItem(raw));
        setItems(enriched);
      } catch (err) {
        if (err?.name !== 'AbortError') {
          notify(err?.message || 'Failed to load media items.', 'error');
          setItems([]);
        }
      } finally {
        setLoadingItems(false);
      }
    },
    [notify],
  );

  const refreshAll = useCallback(async () => {
    await loadFolders();
    if (currentFolder) {
      await loadItems(currentFolder, sortMode);
    }
  }, [loadFolders, loadItems, currentFolder, sortMode]);

  useEffect(() => {
    if (!active) return undefined;
    const ctrl = new AbortController();
    loadFolders(ctrl.signal);
    return () => ctrl.abort();
  }, [active, loadFolders]);

  useEffect(() => {
    if (!active) return undefined;
    if (!currentFolder) {
      setItems([]);
      return undefined;
    }
    const ctrl = new AbortController();
    loadItems(currentFolder, sortMode, ctrl.signal);
    return () => ctrl.abort();
  }, [active, currentFolder, sortMode, loadItems]);

  // Observe matrix viewport width/height and scrollTop for virtualization
  useLayoutEffect(() => {
    if (!active) return undefined;
    const el = matrixViewportRef.current;
    if (!el) return undefined;

    const measure = () => {
      const style = getComputedStyle(el);
      const padX = (parseFloat(style.paddingLeft) || 0) + (parseFloat(style.paddingRight) || 0);
      const nextW = Math.max(120, Math.floor(el.clientWidth - padX));
      const nextH = Math.max(160, Math.floor(el.clientHeight));
      const nextScroll = el.scrollTop || 0;
      setViewportMetrics((prev) =>
        prev.width === nextW && prev.height === nextH && prev.scrollTop === nextScroll
          ? prev
          : { width: nextW, height: nextH, scrollTop: nextScroll },
      );
    };

    const onScroll = () => {
      if (scrollRafRef.current) return;
      scrollRafRef.current = requestAnimationFrame(() => {
        scrollRafRef.current = 0;
        const nextScroll = el.scrollTop || 0;
        setViewportMetrics((prev) =>
          prev.scrollTop === nextScroll ? prev : { ...prev, scrollTop: nextScroll },
        );
      });
    };

    measure();
    const ro = new ResizeObserver(measure);
    ro.observe(el);
    el.addEventListener('scroll', onScroll, { passive: true });
    return () => {
      ro.disconnect();
      el.removeEventListener('scroll', onScroll);
      if (scrollRafRef.current) {
        cancelAnimationFrame(scrollRafRef.current);
        scrollRafRef.current = 0;
      }
    };
  }, [active, sidebarOpen, previewOpen, sidebarWidth, previewWidth]);

  const handleMatrixScroll = useCallback((e) => {
    const nextScroll = e.currentTarget.scrollTop || 0;
    if (scrollRafRef.current) return;
    scrollRafRef.current = requestAnimationFrame(() => {
      scrollRafRef.current = 0;
      const el = matrixViewportRef.current;
      const latestScroll = el ? el.scrollTop || 0 : nextScroll;
      setViewportMetrics((prev) =>
        prev.scrollTop === latestScroll ? prev : { ...prev, scrollTop: latestScroll },
      );
    });
  }, []);

  const filteredItems = useMemo(
    () => filterMediaItems(items, { searchQuery, mediaFilter }),
    [items, searchQuery, mediaFilter],
  );

  const visibleFolders = useMemo(() => {
    const q = folderQuery.trim().toLowerCase();
    if (!q) return folders;
    return folders.filter((f) => String(f.name || '').toLowerCase().includes(q));
  }, [folders, folderQuery]);

  const gridGeom = useMemo(
    () =>
      computeGridGeometry({
        containerWidth: viewportMetrics.width,
        tileSize,
        gap: DEFAULT_GRID_GAP,
      }),
    [viewportMetrics.width, tileSize],
  );

  const virtualLayout = useMemo(
    () =>
      buildVirtualizedMasonryLayout(filteredItems, {
        cols: gridGeom.cols,
        colWidth: gridGeom.colWidth,
        gap: DEFAULT_GRID_GAP,
        ratioOverrides,
      }),
    [filteredItems, gridGeom.cols, gridGeom.colWidth, ratioOverrides],
  );

  const visibleNodes = useMemo(
    () =>
      computeVisibleMasonryNodes(virtualLayout.nodes, {
        scrollTop: viewportMetrics.scrollTop,
        viewportHeight: viewportMetrics.height,
        overscanPx: Math.max(420, gridGeom.colWidth * 3),
      }),
    [virtualLayout.nodes, viewportMetrics.scrollTop, viewportMetrics.height, gridGeom.colWidth],
  );

  const safeActiveIndex =
    filteredItems.length > 0 ? Math.min(activeIndex, filteredItems.length - 1) : 0;
  const activeItem = filteredItems[safeActiveIndex] || null;

  const scrollIndexIntoView = useCallback(
    (index) => {
      const el = matrixViewportRef.current;
      const node = virtualLayout.indexToNode.get(index);
      if (!el || !node) return;
      const viewTop = el.scrollTop;
      const viewBottom = viewTop + el.clientHeight;
      if (node.top < viewTop + 12) {
        el.scrollTo({ top: Math.max(0, node.top - 40), behavior: 'smooth' });
      } else if (node.bottom > viewBottom - 12) {
        el.scrollTo({
          top: Math.max(0, node.bottom - el.clientHeight + 16),
          behavior: 'smooth',
        });
      }
    },
    [virtualLayout.indexToNode],
  );

  const selectItem = useCallback(
    (index, { scroll = true } = {}) => {
      const count = filteredItems.length;
      if (!count) {
        setActiveIndex(0);
        return;
      }
      const next = ((index % count) + count) % count;
      setActiveIndex(next);
      setStageZoom(1);
      setStagePan({ x: 0, y: 0 });
      if (scroll) {
        scrollIndexIntoView(next);
      }
    },
    [filteredItems.length, scrollIndexIntoView],
  );

  // Stage pan mouse listeners
  useEffect(() => {
    if (!active) return undefined;
    const onMove = (e) => {
      if (!stagePanningRef.current) return;
      setStagePan({
        x: e.clientX - stagePanStartRef.current.x,
        y: e.clientY - stagePanStartRef.current.y,
      });
    };
    const onUp = () => {
      stagePanningRef.current = false;
    };
    window.addEventListener('mousemove', onMove);
    window.addEventListener('mouseup', onUp);
    return () => {
      window.removeEventListener('mousemove', onMove);
      window.removeEventListener('mouseup', onUp);
    };
  }, [active]);

  // Keyboard navigation
  useEffect(() => {
    if (!active || cinemaOpen || newFolderModalOpen || deleteConfirmItems || moveModalItems) {
      return undefined;
    }
    const onKeyDown = (e) => {
      const tag = document.activeElement?.tagName;
      if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return;
      if (e.key === 'ArrowLeft') {
        e.preventDefault();
        selectItem(safeActiveIndex - 1);
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        selectItem(safeActiveIndex + 1);
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    active,
    cinemaOpen,
    newFolderModalOpen,
    deleteConfirmItems,
    moveModalItems,
    safeActiveIndex,
    selectItem,
  ]);

  const handleAttachItems = useCallback(
    async (targetItems) => {
      if (!onAttachFiles) return;
      const list = (Array.isArray(targetItems) ? targetItems : [targetItems]).filter(Boolean);
      if (!list.length) {
        notify('No media selected.', 'info');
        return;
      }
      try {
        const files = [];
        for (const item of list) {
          const res = await fetch(item.url, { referrerPolicy: 'no-referrer' });
          if (!res.ok) continue;
          const blob = await res.blob();
          files.push(new File([blob], item.name, { type: blob.type || 'image/png' }));
        }
        if (!files.length) {
          notify('Could not read selected media for attachment.', 'error');
          return;
        }
        await onAttachFiles(files);
        notify(
          files.length === 1
            ? `Attached "${files[0].name}" to chat.`
            : `Attached ${files.length} media files to chat.`,
          'success',
        );
      } catch (err) {
        notify(err?.message || 'Failed to attach media to chat.', 'error');
      }
    },
    [onAttachFiles, notify],
  );

  const handleUploadRawFiles = useCallback(
    async (rawFiles) => {
      const targetFolder = currentFolder || scenarioFolder || 'General';
      const files = Array.from(rawFiles || []).filter(
        (f) =>
          f &&
          (isImageFile(f.name) ||
            isVideoFile(f.name) ||
            f.type?.startsWith('image/') ||
            f.type?.startsWith('video/')),
      );
      if (!files.length) {
        notify('No supported image or video files selected.', 'warning');
        return;
      }
      setUploading(true);
      try {
        const payload = await Promise.all(
          files.map(async (f) => ({
            name: f.name,
            mimeType: f.type,
            dataUrl: await readFileAsDataUrl(f),
          })),
        );
        const res = await uploadMediaItems(targetFolder, payload);
        const count = res?.uploaded?.length || 0;
        const skippedCount = res?.skipped?.length || 0;
        if (!currentFolder) {
          setCurrentFolder(targetFolder);
        }
        await loadFolders();
        await loadItems(targetFolder, sortMode);
        if (count > 0) {
          notify(
            skippedCount > 0
              ? `Uploaded ${count} file(s) (${skippedCount} skipped).`
              : `Uploaded ${count} media file${count === 1 ? '' : 's'} to "${targetFolder}".`,
            'success',
          );
        } else {
          notify('No files were uploaded.', 'warning');
        }
      } catch (err) {
        notify(err?.message || 'Failed to upload media.', 'error');
      } finally {
        setUploading(false);
      }
    },
    [currentFolder, scenarioFolder, loadFolders, loadItems, sortMode, notify],
  );

  const handleConfirmDelete = async () => {
    if (!deleteConfirmItems?.length || !currentFolder) return;
    setBusyMutation(true);
    try {
      const fileNames = deleteConfirmItems.map((it) => it.name);
      const res = await deleteMediaItems(currentFolder, fileNames);
      setSelectedUrls((prev) => {
        const next = new Set(prev);
        for (const it of deleteConfirmItems) next.delete(it.url);
        return next;
      });
      setDeleteConfirmItems(null);
      await loadFolders();
      await loadItems(currentFolder, sortMode);
      notify(
        res.count === 1 ? `Deleted "${fileNames[0]}".` : `Deleted ${res.count} media files.`,
        'success',
      );
      if (cinemaOpen && filteredItems.length <= fileNames.length) {
        setCinemaOpen(false);
      }
    } catch (err) {
      notify(err?.message || 'Failed to delete media.', 'error');
    } finally {
      setBusyMutation(false);
    }
  };

  const handleConfirmCreateFolder = async () => {
    const trimmed = newFolderName.trim();
    if (!trimmed) return;
    setBusyMutation(true);
    try {
      const created = await createMediaFolder(trimmed);
      setNewFolderModalOpen(false);
      setNewFolderName('');
      setFollowScenario(false);
      setCurrentFolder(created?.name || trimmed);
      setSelectedUrls(new Set());
      setActiveIndex(0);
      if (matrixViewportRef.current) matrixViewportRef.current.scrollTop = 0;
      await loadFolders();
      notify(`Folder "${created?.name || trimmed}" ready.`, 'success');
    } catch (err) {
      notify(err?.message || 'Failed to create folder.', 'error');
    } finally {
      setBusyMutation(false);
    }
  };

  const handleConfirmMove = async () => {
    if (!moveModalItems?.length || !currentFolder || !moveTargetFolder) return;
    setBusyMutation(true);
    try {
      const fileNames = moveModalItems.map((it) => it.name);
      const res = await moveMediaItems(currentFolder, moveTargetFolder, fileNames);
      setSelectedUrls((prev) => {
        const next = new Set(prev);
        for (const it of moveModalItems) next.delete(it.url);
        return next;
      });
      setMoveModalItems(null);
      await loadFolders();
      await loadItems(currentFolder, sortMode);
      notify(
        `Moved ${res.count} file${res.count === 1 ? '' : 's'} to "${moveTargetFolder}".`,
        'success',
      );
    } catch (err) {
      notify(err?.message || 'Failed to move media.', 'error');
    } finally {
      setBusyMutation(false);
    }
  };

  const handleSelectFolder = (folderName) => {
    setFollowScenario(false);
    setCurrentFolder(folderName);
    setActiveIndex(0);
    setSelectedUrls(new Set());
    lastClickedIndexRef.current = -1;
    if (matrixViewportRef.current) matrixViewportRef.current.scrollTop = 0;
  };

  const handleJumpToScenario = () => {
    if (!scenarioFolder) {
      notify('No active character scenario folder.', 'info');
      return;
    }
    setFollowScenario(true);
    setCurrentFolder(scenarioFolder);
    setActiveIndex(0);
    setSelectedUrls(new Set());
    if (matrixViewportRef.current) matrixViewportRef.current.scrollTop = 0;
  };

  const handleTogglePreview = () => {
    setPreviewOpen((prev) => {
      const next = !prev;
      writeStorage(STORAGE_KEYS.previewOpen, next ? '1' : '0');
      return next;
    });
  };

  const handleChangeSort = (nextSort) => {
    setSortMode(nextSort);
    writeStorage(STORAGE_KEYS.sort, nextSort);
    if (matrixViewportRef.current) matrixViewportRef.current.scrollTop = 0;
  };

  const handleChangeTileSize = (e) => {
    const next = Number(e.target.value) || 116;
    setTileSize(next);
    writeStorage(STORAGE_KEYS.tileSize, next);
  };

  const handleTileClick = (e, idx, item) => {
    if (multiSelectActive || e.ctrlKey || e.metaKey) {
      if (!multiSelectActive) setMultiSelectActive(true);
      setSelectedUrls((prev) => {
        const next = new Set(prev);
        if (e.shiftKey && lastClickedIndexRef.current >= 0) {
          const start = Math.min(lastClickedIndexRef.current, idx);
          const end = Math.max(lastClickedIndexRef.current, idx);
          const targetState = !next.has(item.url);
          for (let i = start; i <= end; i += 1) {
            const it = filteredItems[i];
            if (!it) continue;
            if (targetState) next.add(it.url);
            else next.delete(it.url);
          }
        } else if (next.has(item.url)) {
          next.delete(item.url);
        } else {
          next.add(item.url);
        }
        return next;
      });
      lastClickedIndexRef.current = idx;
      return;
    }

    if (!previewOpen) {
      setActiveIndex(idx);
      setCinemaOpen(true);
    } else {
      selectItem(idx, { scroll: false });
    }
  };

  const handleToggleDateGroupSelect = (dateKey) => {
    const groupItems = filteredItems.filter((it) => (it.dateKey || 'unknown') === dateKey);
    if (!groupItems.length) return;
    setMultiSelectActive(true);
    setSelectedUrls((prev) => {
      const next = new Set(prev);
      const allChecked = groupItems.every((it) => next.has(it.url));
      for (const it of groupItems) {
        if (allChecked) next.delete(it.url);
        else next.add(it.url);
      }
      return next;
    });
  };

  const selectedItems = useMemo(
    () => filteredItems.filter((it) => selectedUrls.has(it.url)),
    [filteredItems, selectedUrls],
  );

  const handleStageWheel = (e) => {
    e.preventDefault();
    if (e.ctrlKey || e.metaKey || stageZoom > 1) {
      const delta = e.deltaY < 0 ? 0.18 : -0.18;
      setStageZoom((prev) => {
        const next = Math.min(4, Math.max(1, Number((prev + delta).toFixed(2))));
        if (next <= 1) setStagePan({ x: 0, y: 0 });
        return next;
      });
    } else {
      selectItem(safeActiveIndex + (e.deltaY > 0 ? 1 : -1));
    }
  };

  const handleStageMouseDown = (e) => {
    if (e.button !== 0 || stageZoom <= 1) return;
    e.preventDefault();
    stagePanningRef.current = true;
    stagePanStartRef.current = {
      x: e.clientX - stagePanRef.current.x,
      y: e.clientY - stagePanRef.current.y,
    };
  };

  const handleDownloadActive = () => {
    if (!activeItem) return;
    const a = document.createElement('a');
    a.href = activeItem.url;
    a.download = activeItem.name;
    a.rel = 'noopener noreferrer';
    a.referrerPolicy = 'no-referrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const startPaneResize = useCallback(
    (which, e) => {
      if (e.pointerType === 'mouse' && e.button !== 0) return;
      e.preventDefault();
      e.stopPropagation();

      const handleEl = e.currentTarget;
      const pointerId = e.pointerId;
      const startX = e.clientX;
      const totalWidth = explorerRef.current?.clientWidth || 1100;
      const startSidebar = sidebarWidth;
      const startPreview = previewWidth;
      let latestWidth = which === 'sidebar' ? startSidebar : startPreview;

      try {
        handleEl.setPointerCapture(pointerId);
      } catch {
        // ignore synthetic pointer events
      }

      setResizingPane(which);
      document.body.style.userSelect = 'none';
      document.body.style.cursor = 'col-resize';

      const onMove = (moveEvt) => {
        if (moveEvt.pointerId !== pointerId) return;
        moveEvt.preventDefault();
        const dx = moveEvt.clientX - startX;
        if (which === 'sidebar') {
          const otherWidth = previewOpen ? startPreview : 0;
          const maxAllowed = Math.min(
            MAX_SIDEBAR_WIDTH,
            Math.max(MIN_SIDEBAR_WIDTH, totalWidth - otherWidth - MIN_BROWSER_WIDTH),
          );
          latestWidth = Math.round(
            Math.max(MIN_SIDEBAR_WIDTH, Math.min(maxAllowed, startSidebar + dx)),
          );
          setSidebarWidth(latestWidth);
        } else {
          const otherWidth = sidebarOpen ? startSidebar : 0;
          const maxAllowed = Math.min(
            MAX_PREVIEW_WIDTH,
            Math.max(MIN_PREVIEW_WIDTH, totalWidth - otherWidth - MIN_BROWSER_WIDTH),
          );
          latestWidth = Math.round(
            Math.max(MIN_PREVIEW_WIDTH, Math.min(maxAllowed, startPreview - dx)),
          );
          setPreviewWidth(latestWidth);
        }
      };

      const onEnd = (endEvt) => {
        if (endEvt.pointerId !== pointerId) return;
        handleEl.removeEventListener('pointermove', onMove);
        handleEl.removeEventListener('pointerup', onEnd);
        handleEl.removeEventListener('pointercancel', onEnd);
        try {
          if (handleEl.hasPointerCapture?.(pointerId)) {
            handleEl.releasePointerCapture(pointerId);
          }
        } catch {
          // ignore
        }
        setResizingPane(null);
        document.body.style.userSelect = '';
        document.body.style.cursor = '';
        writeStorage(
          which === 'sidebar' ? STORAGE_KEYS.sidebarWidth : STORAGE_KEYS.previewWidth,
          latestWidth,
        );
      };

      handleEl.addEventListener('pointermove', onMove);
      handleEl.addEventListener('pointerup', onEnd);
      handleEl.addEventListener('pointercancel', onEnd);
    },
    [sidebarWidth, previewWidth, sidebarOpen, previewOpen],
  );

  const resetPaneWidth = useCallback((which) => {
    if (which === 'sidebar') {
      setSidebarWidth(DEFAULT_SIDEBAR_WIDTH);
      writeStorage(STORAGE_KEYS.sidebarWidth, DEFAULT_SIDEBAR_WIDTH);
    } else {
      setPreviewWidth(DEFAULT_PREVIEW_WIDTH);
      writeStorage(STORAGE_KEYS.previewWidth, DEFAULT_PREVIEW_WIDTH);
    }
  }, []);

  const isLoading = loadingFolders || loadingItems || uploading;
  const toolbarCollapseThreshold = onClose && !previewOpen ? 792 : 752;
  const isToolbarCompact = viewportMetrics.width < toolbarCollapseThreshold;
  const hasActiveFilters = Boolean(searchQuery.trim() || mediaFilter !== 'all');

  const filterControlsNode = (
    <>
      <div className="bb-mstudio-inline-search">
        <Icon name="search" size={14} />
        <input
          type="text"
          value={searchQuery}
          onChange={(e) => setSearchQuery(e.target.value)}
          placeholder="Search..."
          autoComplete="off"
        />
        {searchQuery && (
          <button
            type="button"
            className="bb-mstudio-clear-btn"
            aria-label="Clear search"
            onClick={() => setSearchQuery('')}
          >
            <Icon name="close" size={12} />
          </button>
        )}
      </div>

      <div className="bb-mstudio-pill-group" role="group" aria-label="Filter media type">
        {[
          { id: 'all', label: 'All' },
          { id: 'image', label: 'Img' },
          { id: 'video', label: 'Vid' },
        ].map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={`bb-mstudio-pill${mediaFilter === opt.id ? ' is-active' : ''}`}
            onClick={() => {
              setMediaFilter(opt.id);
              setActiveIndex(0);
              if (matrixViewportRef.current) matrixViewportRef.current.scrollTop = 0;
            }}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <div className="bb-mstudio-pill-group" role="group" aria-label="Sort media">
        {[
          { id: 'dateDesc', label: 'New' },
          { id: 'dateAsc', label: 'Old' },
          { id: 'nameAsc', label: 'A–Z' },
        ].map((opt) => (
          <button
            key={opt.id}
            type="button"
            className={`bb-mstudio-pill${sortMode === opt.id ? ' is-active' : ''}`}
            onClick={() => handleChangeSort(opt.id)}
          >
            {opt.label}
          </button>
        ))}
      </div>

      <label className="bb-mstudio-size-slider" title={`Thumbnail size (${tileSize}px)`}>
        <Icon name="grid" size={13} />
        <input
          type="range"
          min={76}
          max={200}
          step={8}
          value={tileSize}
          onChange={handleChangeTileSize}
        />
      </label>
    </>
  );

  return (
    <div
      ref={explorerRef}
      className={`bb-mstudio-explorer${multiSelectActive ? ' is-multiselect' : ''}${
        !sidebarOpen ? ' is-sidebar-collapsed' : ''
      }${!previewOpen ? ' is-preview-collapsed' : ''}${
        resizingPane ? ' is-pane-resizing' : ''
      }${onClose ? ' has-close-btn' : ''}`}
      onDragOver={(e) => {
        if (Array.from(e.dataTransfer?.types || []).includes('Files')) {
          e.preventDefault();
          setDragOver(true);
        }
      }}
      onDragLeave={(e) => {
        if (e.currentTarget.contains(e.relatedTarget)) return;
        setDragOver(false);
      }}
      onDrop={(e) => {
        e.preventDefault();
        setDragOver(false);
        if (e.dataTransfer?.files?.length) {
          handleUploadRawFiles(e.dataTransfer.files);
        }
      }}
    >
      {isLoading && (
        <ProgressIndicator variant="linear" size="sm" overlay="top" ariaLabel="Loading media" />
      )}

      {onClose && (
        <button
          type="button"
          className="bb-mstudio-close-btn"
          title="Close (Esc)"
          aria-label="Close Media Gallery"
          onClick={onClose}
        >
          <Icon name="close" size={16} />
        </button>
      )}

      <input
        ref={fileInputRef}
        type="file"
        multiple
        accept="image/*,video/*"
        style={{ display: 'none' }}
        onChange={(e) => {
          if (e.target.files?.length) {
            handleUploadRawFiles(e.target.files);
          }
          e.target.value = '';
        }}
      />

      {/* ================================================================
          COLUMN 1 (LEFT): FOLDERS SIDEBAR (Windows Explorer style)
          ================================================================ */}
      {sidebarOpen && (
        <>
          <aside
            className="bb-mstudio-sidebar"
            aria-label="Media folders"
            style={{ flexBasis: `${sidebarWidth}px` }}
          >
          <div className="bb-mstudio-sidebar__head">
            <div className="bb-mstudio-sidebar__title-row">
              <Icon name="images" size={16} className="bb-mstudio-sidebar__title-icon" />
              <h2>Media</h2>
            </div>
            <div className="bb-mstudio-sidebar__head-actions">
              {scenarioFolder && (
                <Button
                  variant="b2"
                  size="sm"
                  icon="crosshairs"
                  active={currentFolder === scenarioFolder}
                  title={`Jump to Scenario Folder (${scenarioFolder})`}
                  onClick={handleJumpToScenario}
                />
              )}
              <Button
                variant="b2"
                size="sm"
                icon="folderPlus"
                title="New Folder"
                onClick={() => {
                  setNewFolderName('');
                  setNewFolderModalOpen(true);
                }}
              />
            </div>
          </div>

          <div className="bb-mstudio-sidebar__search">
            <Icon name="search" size={14} />
            <input
              type="text"
              value={folderQuery}
              onChange={(e) => setFolderQuery(e.target.value)}
              placeholder="Filter folders..."
              autoComplete="off"
            />
            {folderQuery && (
              <button
                type="button"
                className="bb-mstudio-clear-btn"
                aria-label="Clear folder filter"
                onClick={() => setFolderQuery('')}
              >
                <Icon name="close" size={12} />
              </button>
            )}
          </div>

          <OverlayScrollArea
            className="bb-mstudio-sidebar__scroll-wrap"
            viewportClassName="bb-mstudio-sidebar__list"
            watchValue={visibleFolders.length}
          >
            {visibleFolders.map((folder) => {
              const isCurrent = folder.name === currentFolder;
              const isScen = Boolean(scenarioFolder && folder.name === scenarioFolder);
              return (
                <button
                  key={folder.name}
                  type="button"
                  className={`bb-mstudio-folder-row${isCurrent ? ' is-active' : ''}`}
                  title={folder.name}
                  onClick={() => handleSelectFolder(folder.name)}
                >
                  <span className="bb-mstudio-folder-row__thumb">
                    {folder.cover ? (
                      folder.cover.isVideo ? (
                        <video
                          src={`${folder.cover.url}#t=0.1`}
                          preload="metadata"
                          muted
                          playsInline
                        />
                      ) : (
                        <img
                          src={folder.cover.thumbUrl || folder.cover.url}
                          alt=""
                          loading="lazy"
                          decoding="async"
                          referrerPolicy="no-referrer"
                          draggable={false}
                        />
                      )
                    ) : (
                      <Icon name="folder" size={15} />
                    )}
                  </span>
                  <span className="bb-mstudio-folder-row__copy">
                    <span className="bb-mstudio-folder-row__name">{folder.name}</span>
                    {isScen && <span className="bb-mstudio-folder-row__tag">Active</span>}
                  </span>
                  <span className="bb-mstudio-folder-row__count">{folder.count}</span>
                </button>
              );
            })}

            {visibleFolders.length === 0 && (
              <div className="bb-mstudio-sidebar__empty">No matching folders</div>
            )}
          </OverlayScrollArea>
          </aside>
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize folders sidebar"
            title="Drag to resize folders • Double-click to reset"
            className={`bb-mstudio-splitter bb-mstudio-splitter--sidebar${
              resizingPane === 'sidebar' ? ' is-active' : ''
            }`}
            onPointerDown={(e) => startPaneResize('sidebar', e)}
            onDoubleClick={() => resetPaneWidth('sidebar')}
          />
        </>
      )}

      {/* ================================================================
          COLUMN 2 (CENTER): VIRTUALIZED DATE-GROUPED THUMBNAIL BROWSER
          ================================================================ */}
      <section className="bb-mstudio-browser" aria-label="Media thumbnails">
        <header className="bb-mstudio-toolbar">
          <div className="bb-mstudio-toolbar__left">
            <Button
              variant="b2"
              size="sm"
              icon="bars"
              active={sidebarOpen}
              title={sidebarOpen ? 'Hide Folders Sidebar' : 'Show Folders Sidebar'}
              onClick={() => setSidebarOpen((v) => !v)}
            />
            <div className="bb-mstudio-toolbar__crumb">
              <span className="bb-mstudio-toolbar__folder" title={currentFolder || 'Media'}>
                {currentFolder || 'Select Folder'}
              </span>
              <span className="bb-mstudio-toolbar__count">{filteredItems.length}</span>
            </div>
          </div>

          <div className="bb-mstudio-toolbar__controls">
            {!isToolbarCompact && filterControlsNode}

            <div className="bb-mstudio-toolbar__actions">
              {isToolbarCompact && (
                <span className="bb-mstudio-filter-toggle-wrap">
                  <Button
                    variant="b2"
                    size="sm"
                    icon="filter"
                    active={filtersDrawerOpen}
                    title={filtersDrawerOpen ? 'Hide Search & Filters' : 'Search, Filter & Sort'}
                    aria-label={
                      filtersDrawerOpen ? 'Hide Search & Filters' : 'Show Search, Filter & Sort'
                    }
                    aria-expanded={filtersDrawerOpen}
                    onClick={() => setFiltersDrawerOpen((v) => !v)}
                  />
                  {hasActiveFilters && !filtersDrawerOpen && (
                    <span className="bb-mstudio-filter-dot" aria-hidden="true" />
                  )}
                </span>
              )}
              <Button
                variant="b2"
                size="sm"
                icon="upload"
                disabled={uploading}
                title="Upload Media"
                onClick={() => fileInputRef.current?.click()}
              />
              <Button
                variant="b2"
                size="sm"
                icon="selectAll"
                active={multiSelectActive}
                title="Multi-Select"
                onClick={() => {
                  setMultiSelectActive((prev) => {
                    if (prev) {
                      setSelectedUrls(new Set());
                      lastClickedIndexRef.current = -1;
                    }
                    return !prev;
                  });
                }}
              />
              <Button
                variant="b2"
                size="sm"
                icon="refresh"
                title="Refresh"
                onClick={refreshAll}
              />
              <Button
                variant="b2"
                size="sm"
                icon="eye"
                active={previewOpen}
                title={previewOpen ? 'Hide Preview Pane' : 'Show Preview Pane'}
                onClick={handleTogglePreview}
              />
            </div>
          </div>
        </header>

        {/* Collapsible Search / Filter / Sort / Size drawer for compact widths */}
        {isToolbarCompact && filtersDrawerOpen && (
          <div className="bb-mstudio-filter-drawer" role="region" aria-label="Search and filters">
            {filterControlsNode}
          </div>
        )}

        {/* Multi-select action bar */}
        {multiSelectActive && (
          <div className="bb-mstudio-multi-bar">
            <span className="bb-mstudio-multi-count">{selectedUrls.size} selected</span>
            <div className="bb-mstudio-multi-actions">
              <button
                type="button"
                className="bb-mstudio-mini-btn"
                onClick={() => setSelectedUrls(new Set(filteredItems.map((it) => it.url)))}
              >
                All
              </button>
              <button
                type="button"
                className="bb-mstudio-mini-btn"
                onClick={() => setSelectedUrls(new Set())}
              >
                None
              </button>
              {folders.length > 1 && (
                <button
                  type="button"
                  className="bb-mstudio-mini-btn"
                  disabled={selectedItems.length === 0}
                  onClick={() => {
                    const firstOther = folders.find((f) => f.name !== currentFolder)?.name || '';
                    setMoveTargetFolder(firstOther);
                    setMoveModalItems(selectedItems);
                  }}
                >
                  <Icon name="folder" size={13} />
                  <span>Move</span>
                </button>
              )}
              {onAttachFiles && (
                <button
                  type="button"
                  className="bb-mstudio-mini-btn"
                  disabled={selectedItems.length === 0}
                  onClick={() => handleAttachItems(selectedItems)}
                >
                  <Icon name="paperclip" size={13} />
                  <span>Attach</span>
                </button>
              )}
              <button
                type="button"
                className="bb-mstudio-mini-btn is-danger"
                disabled={selectedItems.length === 0}
                onClick={() => setDeleteConfirmItems(selectedItems)}
              >
                <Icon name="trash" size={13} />
              </button>
              <button
                type="button"
                className="bb-mstudio-mini-btn"
                title="Exit Multi-Select"
                onClick={() => {
                  setMultiSelectActive(false);
                  setSelectedUrls(new Set());
                  lastClickedIndexRef.current = -1;
                }}
              >
                <Icon name="close" size={13} />
              </button>
            </div>
          </div>
        )}

        {/* Virtualized Date-Grouped Pinterest Masonry Grid */}
        <div className="bb-mstudio-dropzone">
          <OverlayScrollArea
            ref={matrixViewportRef}
            className="bb-mstudio-matrix-wrap"
            viewportClassName="bb-mstudio-matrix-viewport"
            watchValue={`${currentFolder}:${filteredItems.length}:${virtualLayout.totalHeight}`}
            onScroll={handleMatrixScroll}
          >
            {!currentFolder ? (
              <div className="bb-mstudio-empty">
                <Icon name="folder" size={26} />
                <span>Choose a folder on the left to browse media</span>
              </div>
            ) : filteredItems.length === 0 ? (
              <div className="bb-mstudio-empty">
                <Icon name={items.length === 0 ? 'images' : 'filter'} size={26} />
                <span>
                  {items.length === 0
                    ? 'No media in this folder yet — drop images or videos here to upload'
                    : 'No media matches the current filter'}
                </span>
              </div>
            ) : (
              <div
                className="bb-mstudio-vcanvas"
                style={{ height: `${virtualLayout.totalHeight}px` }}
              >
                {visibleNodes.map((node) => {
                  if (node.type === 'date') {
                    return (
                      <div
                        key={node.key}
                        className="bb-mstudio-vdate"
                        style={{
                          transform: `translate3d(0, ${node.top}px, 0)`,
                          height: `${node.height}px`,
                        }}
                      >
                        <button
                          type="button"
                          className="bb-mstudio-date-check"
                          title="Select / deselect date group"
                          onClick={() => handleToggleDateGroupSelect(node.dateKey)}
                        >
                          <Icon name="selectAll" size={12} />
                        </button>
                        <span className="bb-mstudio-date-label">{node.dateLabel}</span>
                        <span className="bb-mstudio-date-line" />
                        <span className="bb-mstudio-date-count">{node.count}</span>
                      </div>
                    );
                  }

                  const { item, index } = node;
                  const isSelected = index === safeActiveIndex;
                  const isMultiChecked = selectedUrls.has(item.url);
                  return (
                    <div
                      key={node.key}
                      role="button"
                      tabIndex={0}
                      className={`bb-mstudio-vtile bb-mstudio-thumb-tile${
                        isSelected ? ' is-selected' : ''
                      }${isMultiChecked ? ' is-multi-checked' : ''}`}
                      style={{
                        transform: `translate3d(${node.left}px, ${node.top}px, 0)`,
                        width: `${node.width}px`,
                        height: `${node.height}px`,
                      }}
                      title={item.name}
                      onClick={(e) => handleTileClick(e, index, item)}
                      onDoubleClick={() => {
                        if (multiSelectActive) return;
                        setActiveIndex(index);
                        setCinemaOpen(true);
                      }}
                      onKeyDown={(e) => {
                        if (e.key === 'Enter' || e.key === ' ') {
                          e.preventDefault();
                          handleTileClick(e, index, item);
                        }
                      }}
                    >
                      {item.isVideo ? (
                        <>
                          <video
                            src={`${item.url}#t=0.1`}
                            preload="metadata"
                            muted
                            playsInline
                            draggable={false}
                            onLoadedMetadata={(e) => {
                              if (!item.width || !item.height) {
                                recordMeasuredRatio(
                                  item.url,
                                  e.currentTarget.videoWidth,
                                  e.currentTarget.videoHeight,
                                );
                              }
                            }}
                          />
                          <span className="bb-mstudio-tile-tag">
                            <Icon name="play" size={10} />
                          </span>
                        </>
                      ) : (
                        <>
                          <img
                            src={item.thumbUrl || item.url}
                            alt=""
                            loading="lazy"
                            decoding="async"
                            referrerPolicy="no-referrer"
                            draggable={false}
                            onLoad={(e) => {
                              if (!item.width || !item.height) {
                                recordMeasuredRatio(
                                  item.url,
                                  e.currentTarget.naturalWidth,
                                  e.currentTarget.naturalHeight,
                                );
                              }
                            }}
                          />
                          {item.isGif && <span className="bb-mstudio-tile-tag">GIF</span>}
                        </>
                      )}
                      <span className="bb-mstudio-check-badge">
                        <Icon name="check" size={12} />
                      </span>
                    </div>
                  );
                })}
              </div>
            )}
          </OverlayScrollArea>

          {dragOver && (
            <div className="bb-mstudio-drop-overlay" aria-hidden="true">
              <Icon name="upload" size={26} />
              <span>
                Drop files to upload into &ldquo;{currentFolder || scenarioFolder || 'General'}
                &rdquo;
              </span>
            </div>
          )}
        </div>
      </section>

      {/* ================================================================
          COLUMN 3 (RIGHT): LIVE PREVIEW PANE (ComfyUI-inspired light frame)
          ================================================================ */}
      {previewOpen && (
        <>
          <div
            role="separator"
            aria-orientation="vertical"
            aria-label="Resize preview pane"
            title="Drag to resize preview • Double-click to reset"
            className={`bb-mstudio-splitter bb-mstudio-splitter--preview${
              resizingPane === 'preview' ? ' is-active' : ''
            }`}
            onPointerDown={(e) => startPaneResize('preview', e)}
            onDoubleClick={() => resetPaneWidth('preview')}
          />
          <aside
            className="bb-mstudio-preview"
            aria-label="Media preview"
            style={{ flexBasis: `${previewWidth}px` }}
          >
          {activeItem ? (
            <>
              <div
                className={`bb-mstudio-preview__frame${stageZoom > 1 ? ' is-pannable' : ''}`}
                onDoubleClick={() => setCinemaOpen(true)}
                onWheel={handleStageWheel}
                onMouseDown={handleStageMouseDown}
              >
                {activeItem.isVideo ? (
                  <video
                    key={activeItem.url}
                    src={activeItem.url}
                    controls
                    autoPlay
                    loop
                    muted
                    playsInline
                    className="bb-mstudio-preview__media"
                    style={{
                      transform: `translate3d(${stagePan.x}px, ${stagePan.y}px, 0) scale(${stageZoom})`,
                    }}
                  />
                ) : (
                  <img
                    key={activeItem.url}
                    src={activeItem.url}
                    alt={activeItem.name}
                    referrerPolicy="no-referrer"
                    draggable={false}
                    className="bb-mstudio-preview__media"
                    style={{
                      transform: `translate3d(${stagePan.x}px, ${stagePan.y}px, 0) scale(${stageZoom})`,
                    }}
                  />
                )}

                {/* ComfyUI-inspired subtle hover gradient scrim */}
                <div className="bb-mstudio-preview__scrim">
                  <div className="bb-mstudio-preview__nav-group">
                    <Button
                      variant="b2"
                      size="sm"
                      icon="chevronLeft"
                      disabled={filteredItems.length <= 1}
                      aria-label="Previous media"
                      onClick={(e) => {
                        e.stopPropagation();
                        selectItem(safeActiveIndex - 1);
                      }}
                    />
                    <span className="bb-mstudio-preview__counter">
                      {safeActiveIndex + 1} / {filteredItems.length}
                    </span>
                    <Button
                      variant="b2"
                      size="sm"
                      icon="chevronRight"
                      disabled={filteredItems.length <= 1}
                      aria-label="Next media"
                      onClick={(e) => {
                        e.stopPropagation();
                        selectItem(safeActiveIndex + 1);
                      }}
                    />
                  </div>

                  <div className="bb-mstudio-preview__scrim-right">
                    {stageZoom > 1 && (
                      <button
                        type="button"
                        className="bb-mstudio-zoom-chip"
                        title="Reset zoom"
                        onClick={(e) => {
                          e.stopPropagation();
                          setStageZoom(1);
                          setStagePan({ x: 0, y: 0 });
                        }}
                      >
                        {Math.round(stageZoom * 100)}%
                      </button>
                    )}
                    <Button
                      variant="b2"
                      size="sm"
                      icon="expand"
                      title="Fullscreen Cinema (Double-click)"
                      aria-label="Fullscreen Cinema"
                      onClick={(e) => {
                        e.stopPropagation();
                        setCinemaOpen(true);
                      }}
                    />
                  </div>
                </div>
              </div>

              <div className="bb-mstudio-preview__meta">
                <div className="bb-mstudio-preview__name" title={activeItem.name}>
                  {activeItem.name}
                </div>
                <div className="bb-mstudio-preview__facts">
                  {activeItem.ext && (
                    <span className="bb-mstudio-fact-chip">{activeItem.ext.toUpperCase()}</span>
                  )}
                  {activeItem.width > 0 && activeItem.height > 0 && (
                    <span>
                      {activeItem.width} × {activeItem.height}
                    </span>
                  )}
                  {activeItem.size > 0 && <span>{formatMediaBytes(activeItem.size)}</span>}
                  <span>{activeItem.dateLabel}</span>
                </div>

                <div className="bb-mstudio-preview__actions">
                  {onAttachFiles && (
                    <Button
                      variant="b1"
                      emphasis="tonal"
                      size="sm"
                      icon="paperclip"
                      fullWidth
                      onClick={() => handleAttachItems([activeItem])}
                    >
                      Attach to Chat
                    </Button>
                  )}
                  <div className="bb-mstudio-preview__action-row">
                    <Button
                      variant="b1"
                      emphasis="outlined"
                      size="sm"
                      icon="download"
                      title="Download"
                      onClick={handleDownloadActive}
                    >
                      Save
                    </Button>
                    <Button
                      variant="b1"
                      emphasis="outlined"
                      size="sm"
                      icon="expand"
                      title="Fullscreen Cinema"
                      onClick={() => setCinemaOpen(true)}
                    >
                      Cinema
                    </Button>
                    <Button
                      variant="b4"
                      size="sm"
                      icon="trash"
                      title="Delete"
                      aria-label="Delete"
                      onClick={() => setDeleteConfirmItems([activeItem])}
                    />
                  </div>
                </div>
              </div>
            </>
          ) : (
            <div className="bb-mstudio-preview__empty">
              <Icon name="image" size={30} />
              <span>Select an item to preview</span>
            </div>
          )}
          </aside>
        </>
      )}

      {/* Fullscreen Cinema Lightbox */}
      <MediaCinemaOverlay
        open={cinemaOpen}
        items={filteredItems}
        activeIndex={safeActiveIndex}
        onClose={() => setCinemaOpen(false)}
        onChangeIndex={(idx) => selectItem(idx)}
        onAttach={handleAttachItems}
        onDelete={(list) => setDeleteConfirmItems(list)}
        canAttach={Boolean(onAttachFiles)}
      />

      {/* New Folder Modal */}
      <Modal
        open={newFolderModalOpen}
        onClose={() => setNewFolderModalOpen(false)}
        title="New Media Folder"
        icon="folderPlus"
        width={400}
        footer={
          <>
            <Button variant="b1" emphasis="outlined" onClick={() => setNewFolderModalOpen(false)}>
              Cancel
            </Button>
            <Button
              variant="b1"
              emphasis="filled"
              icon="check"
              disabled={!newFolderName.trim() || busyMutation}
              onClick={handleConfirmCreateFolder}
            >
              Create
            </Button>
          </>
        }
      >
        <div
          onKeyDown={(e) => {
            if (e.key === 'Enter' && newFolderName.trim() && !busyMutation) {
              e.preventDefault();
              handleConfirmCreateFolder();
            }
          }}
        >
          <Input
            label="Folder Name"
            value={newFolderName}
            onChange={(e) => setNewFolderName(e.target.value)}
            placeholder="e.g. Character Art, Landscapes..."
            autoFocus
          />
        </div>
      </Modal>

      {/* Delete Confirmation Modal */}
      <Modal
        open={Boolean(deleteConfirmItems?.length)}
        onClose={() => setDeleteConfirmItems(null)}
        title="Delete Media"
        subtitle="This action cannot be undone"
        icon="trash"
        width={420}
        footer={
          <>
            <Button variant="b1" emphasis="outlined" onClick={() => setDeleteConfirmItems(null)}>
              Cancel
            </Button>
            <Button
              variant="b4"
              icon="trash"
              disabled={busyMutation}
              onClick={handleConfirmDelete}
            >
              Delete
            </Button>
          </>
        }
      >
        <div className="bb-modal-message">
          {deleteConfirmItems?.length === 1 ? (
            <>
              Permanently delete <strong>&ldquo;{deleteConfirmItems[0].name}&rdquo;</strong> from{' '}
              <strong>{currentFolder}</strong>?
            </>
          ) : (
            <>
              Permanently delete <strong>{deleteConfirmItems?.length || 0}</strong> selected media
              files from <strong>{currentFolder}</strong>?
            </>
          )}
        </div>
      </Modal>

      {/* Move Media Modal */}
      <Modal
        open={Boolean(moveModalItems?.length)}
        onClose={() => setMoveModalItems(null)}
        title="Move Media"
        subtitle={`Move ${moveModalItems?.length || 0} item(s) to another folder`}
        icon="folder"
        width={420}
        footer={
          <>
            <Button variant="b1" emphasis="outlined" onClick={() => setMoveModalItems(null)}>
              Cancel
            </Button>
            <Button
              variant="b1"
              emphasis="filled"
              icon="check"
              disabled={!moveTargetFolder || moveTargetFolder === currentFolder || busyMutation}
              onClick={handleConfirmMove}
            >
              Move
            </Button>
          </>
        }
      >
        <div className="bb-mstudio-move-list">
          {folders
            .filter((f) => f.name !== currentFolder)
            .map((f) => (
              <button
                key={f.name}
                type="button"
                className={`bb-mstudio-move-option${moveTargetFolder === f.name ? ' is-active' : ''}`}
                onClick={() => setMoveTargetFolder(f.name)}
              >
                <Icon name="folder" size={16} />
                <span className="bb-mstudio-move-option__name">{f.name}</span>
                <span className="bb-mstudio-move-option__count">{f.count}</span>
              </button>
            ))}
        </div>
      </Modal>
    </div>
  );
}
