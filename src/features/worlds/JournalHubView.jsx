import React, { useState, useMemo, useCallback, useRef, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import {
  Button,
  CollapsibleTreeGroup,
  CollapsibleTreeEmptySlot,
  EmptyState,
  LorebookRow,
  ModuleNavCard,
  SearchInput,
  SectionHeading,
  PanelScreenHeader,
  KebabMenu,
} from '@ui/index.js';
import { useViewport } from '@core/hooks/useViewport.js';
import { groupWorldsByLibraryFolder } from '@core/worlds/worldBookOrganization.js';
import {
  TOUCH_LONG_PRESS_MS,
  TOUCH_HANDLE_THRESHOLD_PX,
  resolvePointerDragMode,
  shouldCancelLongPressOnMove,
  triggerDragHaptic,
  installTouchDragGuard,
  swallowNextSyntheticClick,
} from '@core/hooks/touchGestureMath.js';
import {
  findLibraryScrollParent,
  measureDirectSlots,
  hitTestSameStack,
  computeSlotDisplacement,
  computeDropSlotIndicator,
  resolveBookHoverTarget,
  applyLibraryDragDrop,
} from './journalLibraryDndMath.js';

const EMPTY_ARRAY = Object.freeze([]);
const LIB_DRAG_THRESHOLD_PX = 5;
const LIB_AUTO_SCROLL_EDGE_PX = 52;
const LIB_AUTO_SCROLL_MAX_STEP_PX = 12;
const BOOK_DRAG_HEIGHT_PX = 58;

export function JournalHubView({
  worlds = [],
  revealLibraryFolder = null,
  filteredWorlds = [],
  draftLibraryFolders = [],
  libraryFolderOrders = null,
  linkedCharactersByWorld = null,
  activeCharacter = null,
  bookQuery = '',
  onChangeBookQuery,
  scanSettings = {},
  activeContextItems = [],
  busyCharacterAction = false,
  onToggleBindActiveCharacter,
  onOpenBook,
  onOpenScanSettings,
  onOpenCreateBookModal,
  onOpenCreateFolderModal,
  onOpenRenameFolderModal,
  onDissolveFolder,
  onTriggerImportFiles,
  onToggleGlobalWorld,
  onTriggerSetBookCover,
  onRemoveBookCover,
  onOpenMoveBookFolderModal,
  onOpenRenameBookModal,
  onDuplicateBook,
  onExportBook,
  onExportAllBooks,
  exportingWorlds = false,
  onOpenDeleteBookModal,
  onCommitLibraryLayout,
}) {
  const [collapsedListFolders, setCollapsedListFolders] = useState(() => new Set());
  const [dragState, setDragState] = useState(null);
  const isSearching = Boolean(bookQuery.trim());

  const folderStackRef = useRef(null);
  const rootBooksRef = useRef(null);
  const rootDropzoneRef = useRef(null);
  const folderHeaderRefs = useRef(new Map());
  const folderBodyRefs = useRef(new Map());
  const suppressToggleRef = useRef(false);
  const groupedRef = useRef(null);

  const grouped = useMemo(
    () =>
      groupWorldsByLibraryFolder(
        filteredWorlds,
        isSearching ? [] : draftLibraryFolders,
        isSearching ? null : libraryFolderOrders,
      ),
    [filteredWorlds, draftLibraryFolders, libraryFolderOrders, isSearching],
  );
  groupedRef.current = grouped;
  const revealedFolderRef = useRef(null);
  useLayoutEffect(() => {
    if (!revealLibraryFolder || revealedFolderRef.current === revealLibraryFolder || isSearching) return;
    const header = folderHeaderRefs.current.get(revealLibraryFolder.id);
    if (!header) return;
    revealedFolderRef.current = revealLibraryFolder;
    setCollapsedListFolders((prev) => {
      if (!prev.has(revealLibraryFolder.id)) return prev;
      const next = new Set(prev);
      next.delete(revealLibraryFolder.id);
      return next;
    });
    header.scrollIntoView({ block: 'nearest', behavior: 'auto' });
  }, [revealLibraryFolder, grouped, isSearching]);

  const buildBookKebabItems = useCallback(
    (w) => [
      {
        id: 'open',
        label: 'Open Entries',
        icon: 'bookOpen',
        onSelect: () => onOpenBook?.(w.name),
      },
      {
        id: 'cover',
        label: w.coverImage ? 'Change Cover Image...' : 'Set Cover Image...',
        icon: 'image',
        onSelect: () => onTriggerSetBookCover?.(w.name),
      },
      ...(w.coverImage
        ? [
            {
              id: 'remove-cover',
              label: 'Remove Cover Image',
              icon: 'close',
              onSelect: () => onRemoveBookCover?.(w.name),
            },
          ]
        : []),
      {
        id: 'move-folder',
        label: w.libraryFolder ? `Folder (${w.libraryFolder})...` : 'Move to Folder...',
        icon: 'folder',
        onSelect: () => onOpenMoveBookFolderModal?.(w),
      },
      { type: 'divider', id: 'd0' },
      {
        id: 'rename',
        label: 'Rename',
        icon: 'edit',
        onSelect: () => onOpenRenameBookModal?.(w.name),
      },
      {
        id: 'dup',
        label: 'Duplicate',
        icon: 'copy',
        onSelect: () => onDuplicateBook?.(w.name),
      },
      {
        id: 'export',
        label: 'Export .json',
        icon: 'download',
        onSelect: () => onExportBook?.(w.name),
      },
      { type: 'divider', id: 'd1' },
      {
        id: 'delete',
        label: 'Delete',
        icon: 'trash',
        danger: true,
        onSelect: () => onOpenDeleteBookModal?.(w.name),
      },
    ],
    [
      onOpenBook,
      onTriggerSetBookCover,
      onRemoveBookCover,
      onOpenMoveBookFolderModal,
      onOpenRenameBookModal,
      onDuplicateBook,
      onExportBook,
      onOpenDeleteBookModal,
    ],
  );

  const buildFolderKebabItems = useCallback(
    (folder) => [
      {
        id: 'new-in-folder',
        label: 'New Book in Folder',
        icon: 'plus',
        onSelect: () => onOpenCreateBookModal?.(folder.name),
      },
      {
        id: 'rename-folder',
        label: 'Rename Folder',
        icon: 'edit',
        onSelect: () => onOpenRenameFolderModal?.(folder.name),
      },
      { type: 'divider', id: 'df1' },
      {
        id: 'dissolve-folder',
        label: 'Ungroup Folder (Keep Books)',
        icon: 'trash',
        danger: true,
        onSelect: () => onDissolveFolder?.(folder.name),
      },
    ],
    [onOpenCreateBookModal, onOpenRenameFolderModal, onDissolveFolder],
  );

  const toggleListFolder = (folderId) => {
    setCollapsedListFolders((prev) => {
      const next = new Set(prev);
      if (next.has(folderId)) next.delete(folderId);
      else next.add(folderId);
      return next;
    });
  };

  const activeWorldMap = useMemo(() => {
    const map = new Map();
    for (const item of activeContextItems) {
      if (!item.name) continue;
      const key = item.name.toLowerCase();
      if (!map.has(key)) map.set(key, []);
      map.get(key).push(item.roleLabel);
    }
    return map;
  }, [activeContextItems]);

  const attachMapRef = (mapRef, key, el) => {
    if (el) mapRef.current.set(key, el);
    else mapRef.current.delete(key);
  };

const startLibraryDrag = useCallback(
    (e, { kind, source, slotEl, ghostNode }) => {
      if (isSearching) return;
      if (typeof e.button === 'number' && e.button !== 0) return;

      const slotRect = slotEl.getBoundingClientRect();
      const startX = e.clientX;
      const startY = e.clientY;
      const offsetY = startY - slotRect.top;
      const onHandle = Boolean(e.target.closest?.('[data-bb-drag-handle]'));
      const dragMode = resolvePointerDragMode({ pointerType: e.pointerType, onHandle });

      let started = false;
      let latestHover = null;
      let latestClientX = startX;
      let latestClientY = startY;
      let metrics = null;
      let scrollParent = null;
      let rafId = null;
      let longPressTimer = null;

      const disposeTouchGuard =
        dragMode !== 'threshold' ? installTouchDragGuard(() => started) : () => {};

      const captureMetrics = () => {
        const folderBodies = new Map();
        for (const [fId, bodyEl] of folderBodyRefs.current.entries()) {
          if (bodyEl && bodyEl.isConnected) {
            folderBodies.set(
              fId,
              measureDirectSlots(bodyEl, 'data-lib-book-slot', `folder:${fId}`),
            );
          }
        }
        const headers = new Map();
        for (const [fId, headerEl] of folderHeaderRefs.current.entries()) {
          if (headerEl && headerEl.isConnected) {
            headers.set(fId, headerEl.getBoundingClientRect());
          }
        }
        return {
          folderStack: measureDirectSlots(
            folderStackRef.current,
            'data-lib-folder-slot',
            'folders',
          ),
          folderBodies,
          headers,
          root: measureDirectSlots(rootBooksRef.current, 'data-lib-book-slot', 'root'),
          folderStackRect: folderStackRef.current?.getBoundingClientRect() || null,
        };
      };

      const resolveHover = () => {
        if (kind === 'folder') {
          const m = metrics?.folderStack;
          if (!m) return null;
          return {
            scopeId: 'folders',
            folderId: null,
            mode: 'slot',
            sourceScopeId: 'folders',
            sourceIndex: source.index,
            targetIndex: hitTestSameStack(latestClientY, m, source.index),
          };
        }
        return resolveBookHoverTarget({
          clientX: latestClientX,
          clientY: latestClientY,
          sourceScopeId: source.scopeId,
          sourceIndex: source.index,
          folders: groupedRef.current?.folders || EMPTY_ARRAY,
          folderHeaderRects: metrics?.headers,
          folderBodyMetricsMap: metrics?.folderBodies,
          rootBooksMetrics: metrics?.root,
          folderStackRect: metrics?.folderStackRect,
          emptyRootDropzoneRect: rootDropzoneRef.current?.getBoundingClientRect() || null,
        });
      };

      const pushState = () => {
        if (!started) return;
        latestHover = resolveHover();
        setDragState({
          kind,
          source,
          hover: latestHover,
          metrics,
          ghostNode,
          ghost: {
            x: slotRect.left,
            y: latestClientY - offsetY,
            width: slotRect.width,
            height: slotRect.height,
          },
        });
      };

      const runAutoScrollLoop = () => {
        if (!started || !scrollParent) {
          rafId = null;
          return;
        }
        const spRect = scrollParent.getBoundingClientRect();
        let delta = 0;
        if (latestClientY < spRect.top + LIB_AUTO_SCROLL_EDGE_PX) {
          const ratio =
            (spRect.top + LIB_AUTO_SCROLL_EDGE_PX - latestClientY) / LIB_AUTO_SCROLL_EDGE_PX;
          delta = -Math.ceil(Math.min(1, ratio) * LIB_AUTO_SCROLL_MAX_STEP_PX);
        } else if (latestClientY > spRect.bottom - LIB_AUTO_SCROLL_EDGE_PX) {
          const ratio =
            (latestClientY - (spRect.bottom - LIB_AUTO_SCROLL_EDGE_PX)) / LIB_AUTO_SCROLL_EDGE_PX;
          delta = Math.ceil(Math.min(1, ratio) * LIB_AUTO_SCROLL_MAX_STEP_PX);
        }
        if (delta !== 0) {
          const prevScroll = scrollParent.scrollTop;
          scrollParent.scrollTop += delta;
          if (scrollParent.scrollTop !== prevScroll) {
            metrics = captureMetrics();
            pushState();
          }
        }
        rafId = requestAnimationFrame(runAutoScrollLoop);
      };

      const activateDrag = () => {
        if (started) return;
        started = true;
        if (dragMode !== 'threshold') triggerDragHaptic(10);
        document.body.classList.add('bb-char-dragging');
        metrics = captureMetrics();
        scrollParent = findLibraryScrollParent(folderStackRef.current);
        if (scrollParent && !rafId) rafId = requestAnimationFrame(runAutoScrollLoop);
        pushState();
      };

      const cleanup = () => {
        if (longPressTimer !== null) {
          clearTimeout(longPressTimer);
          longPressTimer = null;
        }
        disposeTouchGuard();
        if (rafId) {
          cancelAnimationFrame(rafId);
          rafId = null;
        }
        window.removeEventListener('pointermove', onPointerMove);
        window.removeEventListener('pointerup', onPointerUp);
        window.removeEventListener('pointercancel', onPointerCancel);
        window.removeEventListener('keydown', onKeyDown, true);
        document.body.classList.remove('bb-char-dragging');
      };

      if (dragMode === 'long-press') {
        longPressTimer = setTimeout(() => {
          longPressTimer = null;
          activateDrag();
        }, TOUCH_LONG_PRESS_MS);
      }

      function onPointerMove(ev) {
        if (ev.pointerId !== e.pointerId) return;
        latestClientX = ev.clientX;
        latestClientY = ev.clientY;
        const dx = ev.clientX - startX;
        const dy = ev.clientY - startY;

        if (!started) {
          if (dragMode === 'long-press') {
            if (shouldCancelLongPressOnMove(dx, dy)) cleanup();
            return;
          }
          const minMove =
            dragMode === 'handle' ? TOUCH_HANDLE_THRESHOLD_PX : LIB_DRAG_THRESHOLD_PX;
          if (Math.hypot(dx, dy) < minMove) return;
          activateDrag();
        }

        if (ev.cancelable) ev.preventDefault();
        pushState();
      }

      function onPointerUp(ev) {
        if (ev.pointerId !== e.pointerId) return;
        cleanup();
        if (started) {
          swallowNextSyntheticClick();
          if (kind === 'folder') {
            suppressToggleRef.current = true;
            setTimeout(() => {
              suppressToggleRef.current = false;
            }, 180);
          }
          if (latestHover) {
            const result = applyLibraryDragDrop(groupedRef.current, kind, source, latestHover);
            if (result.changed) {
              if (result.expandFolderId) {
                const fid = result.expandFolderId;
                setCollapsedListFolders((prev) => {
                  const next = new Set(prev);
                  next.delete(fid);
                  return next;
                });
              }
              onCommitLibraryLayout?.({ folders: result.folders, rootWorlds: result.rootWorlds });
            }
          }
        }
        setDragState(null);
      }

      function onPointerCancel(ev) {
        if (ev.pointerId !== e.pointerId) return;
        cleanup();
        setDragState(null);
      }

      function onKeyDown(ev) {
        if (ev.key === 'Escape' && started) {
          ev.preventDefault();
          ev.stopPropagation();
          cleanup();
          setDragState(null);
        }
      }

      window.addEventListener('pointermove', onPointerMove, { passive: false });
      window.addEventListener('pointerup', onPointerUp);
      window.addEventListener('pointercancel', onPointerCancel);
      window.addEventListener('keydown', onKeyDown, true);
    },
    [isSearching, onCommitLibraryLayout],
  );



  const startFolderDrag = (e, folderIdx) => {
    if (isSearching) return;
    const onHandle = Boolean(e.target.closest?.('[data-bb-drag-handle]'));
    if (!onHandle && e.target.closest?.('[data-bb-nodrag]')) return;
    const slotEl = e.currentTarget.closest('[data-lib-folder-slot]');
    if (!slotEl) return;
    startLibraryDrag(e, {
      kind: 'folder',
      source: { index: folderIdx },
      slotEl,
      ghostNode: grouped.folders[folderIdx] || null,
    });
  };

  const startBookDrag = (e, scopeId, idx) => {
    if (isSearching) return;
    const onHandle = Boolean(e.target.closest?.('[data-bb-drag-handle]'));
    if (!onHandle && e.target.closest?.('[data-bb-nodrag]')) return;
    const slotEl = e.currentTarget.closest('[data-lib-book-slot]');
    if (!slotEl) return;
    let ghostNode = null;
    if (scopeId === 'root') {
      ghostNode = grouped.rootWorlds[idx] || null;
    } else if (scopeId.startsWith('folder:')) {
      const fid = scopeId.slice('folder:'.length);
      ghostNode = grouped.folders.find((f) => f.id === fid)?.items?.[idx] || null;
    }
    startLibraryDrag(e, { kind: 'book', source: { scopeId, index: idx }, slotEl, ghostNode });
  };

  const renderBookSlot = (w, idx, scopeId) => {
    const isSource =
      dragState?.kind === 'book' &&
      dragState.source.scopeId === scopeId &&
      dragState.source.index === idx;
    const bodyKey = scopeId.startsWith('folder:') ? scopeId.slice('folder:'.length) : null;
    const slotMetrics =
      scopeId === 'root'
        ? dragState?.metrics?.root || null
        : bodyKey
          ? dragState?.metrics?.folderBodies?.get(bodyKey) || null
          : null;
    const displacement = dragState
      ? computeSlotDisplacement(idx, dragState.hover, slotMetrics, BOOK_DRAG_HEIGHT_PX)
      : undefined;

    return (
      <div
        key={`slot:${w.name}`}
        data-lib-book-slot={idx}
        style={displacement}
        className={`bb-journal-dnd-slot ${isSource ? 'is-dragging-source' : ''}`.trim()}
      >
        <LorebookRow
          book={w}
          activeRoles={activeWorldMap.get(w.name.toLowerCase()) || EMPTY_ARRAY}
          linkedCharacters={linkedCharactersByWorld?.get(w.name.toLowerCase()) || EMPTY_ARRAY}
          activeCharacter={activeCharacter}
          bindingBusy={busyCharacterAction}
          onOpen={onOpenBook}
          onToggleBindActiveCharacter={onToggleBindActiveCharacter}
          onToggleGlobal={onToggleGlobalWorld}
          kebabItems={buildBookKebabItems(w)}
          draggable={!isSearching}
          onRowPointerDown={(e) => startBookDrag(e, scopeId, idx)}
        />
      </div>
    );
  };

  const { isMobile } = useViewport();
  const pageActions = (
    <div className="bb-journal-hub__top-actions">
      <Button
        variant="b1"
        emphasis="filled"
        size="md"
        pill
        icon="plus"
        onClick={() => onOpenCreateBookModal?.('')}
      >
        New Book
      </Button>
      <Button
        variant="b1"
        emphasis="tonal"
        size="md"
        pill
        icon="fileImport"
        onClick={onTriggerImportFiles}
      >
        Import .json
      </Button>
    </div>
  );

  return (
    <div className="bb-journal-hub">
      {isMobile ? pageActions : (
        <PanelScreenHeader title="Worlds" count={worlds.length} variant="page" fullBleed actions={
          <>
            <Button variant="b1" emphasis="outlined" size="sm" icon="fileImport"
              title="Import lorebooks (.json)" onClick={onTriggerImportFiles}>
              Import
            </Button>
            <Button variant="b1" emphasis="filled" size="sm" icon="plus"
              title="Create a new lorebook" onClick={() => onOpenCreateBookModal?.('')}>
              New
            </Button>
            <KebabMenu size="sm" title="Lorebook library actions" items={[
              { id: 'export-all-lorebooks', label: 'Export All Lorebooks', icon: 'fileExport',
                disabled: exportingWorlds || worlds.length === 0, onClick: onExportAllBooks },
            ]} />
          </>
        } />
      )}

      <ModuleNavCard
        icon="sliders"
        title="Scan & Budget Rules"
        badge={`Depth ${scanSettings?.scanDepth ?? 4} В· ${scanSettings?.contextBudgetPercent ?? 25}%`}
        badgeTone="neutral"
        subtitle={
          scanSettings?.recursive !== false
            ? `Recursive scanning (up to ${scanSettings?.maxRecursionSteps ?? 3} steps)`
            : 'Direct keyword scanning (recursion off)'
        }
        onClick={onOpenScanSettings}
      />

      <div className="bb-journal-hub__library">
        <div className="bb-journal-hub__lib-head">
          <SectionHeading icon="bookAtlas" title={`All Lorebooks${isMobile ? ` (${worlds.length})` : ''}`} />
          <div className="bb-journal-hub__lib-tools">
            <Button
              variant="b2"
              size="sm"
              icon="folderPlus"
              title="Create lorebook folder"
              onClick={onOpenCreateFolderModal}
            >
              New Folder
            </Button>
          </div>
        </div>

        {(worlds.length > 2 || Boolean(bookQuery)) && (
          <SearchInput
            value={bookQuery}
            onChange={onChangeBookQuery}
            placeholder="Filter lorebooks..."
          />
        )}

        {filteredWorlds.length === 0 && grouped.folders.length === 0 ? (
          <EmptyState
            icon="bookAtlas"
            title={worlds.length === 0 ? 'No Lorebooks Yet' : 'No Matching Lorebooks'}
            description={
              worlds.length === 0
                ? 'Create a new lorebook or import a SillyTavern World Info .json file.'
                : 'No lorebook matches your filter.'
            }
          />
        ) : isSearching ? (
          <div className="bb-journal-book-list">
            {filteredWorlds.map((world, index) => renderBookSlot(world, index, 'root'))}
          </div>
        ) : (
          <div className="bb-journal-book-list">
            <div ref={folderStackRef} className="bb-journal-folder-stack">
              {grouped.folders.map((fld, fIdx) => {
                const isCollapsed = collapsedListFolders.has(fld.id);
                const isSource = dragState?.kind === 'folder' && dragState.source.index === fIdx;
                const displacement = dragState
                  ? computeSlotDisplacement(
                      fIdx,
                      dragState.hover,
                      dragState.metrics?.folderStack,
                      54,
                    )
                  : undefined;

                return (
                  <div
                    key={`fld:${fld.id}`}
                    data-lib-folder-slot={fIdx}
                    style={displacement}
                    className={`bb-journal-dnd-slot ${isSource ? 'is-dragging-source' : ''}`.trim()}
                  >
                    <CollapsibleTreeGroup
                      headerRef={(el) => attachMapRef(folderHeaderRefs, fld.id, el)}
                      title={fld.name}
                      count={fld.items.length}
                      open={!isCollapsed}
                      onToggleOpen={() => {
                        if (suppressToggleRef.current) return;
                        toggleListFolder(fld.id);
                      }}
                      headerActions={
                        <Button
                          variant="b2"
                          size="sm"
                          icon="plus"
                          title={`Create lorebook in ${fld.name}`}
                          onClick={() => onOpenCreateBookModal?.(fld.name)}
                        />
                      }
                      kebabItems={buildFolderKebabItems(fld)}
                      draggable={!isSearching}
                      onHeaderPointerDown={(e) => startFolderDrag(e, fIdx)}
                      isHovered={
                        dragState?.hover?.folderId === fld.id &&
                        dragState.hover.mode === 'header'
                      }
                    >
                      <div
                        ref={(el) => attachMapRef(folderBodyRefs, fld.id, el)}
                        className="bb-journal-folder-body"
                      >
                        {fld.items.map((w, bIdx) => renderBookSlot(w, bIdx, `folder:${fld.id}`))}
                        {dragState?.hover?.scopeId === `folder:${fld.id}` &&
                          dragState.hover.mode === 'slot' && (
                            <CollapsibleTreeEmptySlot
                              style={computeDropSlotIndicator(
                                dragState.hover,
                                dragState.metrics?.folderBodies?.get(fld.id),
                                BOOK_DRAG_HEIGHT_PX,
                              )}
                            />
                          )}
                      </div>
                    </CollapsibleTreeGroup>
                  </div>
                );
              })}

              {dragState?.hover?.scopeId === 'folders' && (
                <CollapsibleTreeEmptySlot
                  style={computeDropSlotIndicator(
                    dragState.hover,
                    dragState.metrics?.folderStack,
                    54,
                  )}
                />
              )}
            </div>

            <div ref={rootBooksRef} className="bb-journal-root-books">
              {grouped.rootWorlds.map((w, idx) => renderBookSlot(w, idx, 'root'))}

              {dragState?.hover?.scopeId === 'root' && dragState.hover.mode === 'slot' && (
                <CollapsibleTreeEmptySlot
                  style={computeDropSlotIndicator(
                    dragState.hover,
                    dragState.metrics?.root,
                    BOOK_DRAG_HEIGHT_PX,
                  )}
                />
              )}

              {grouped.rootWorlds.length === 0 && !isSearching && (
                <div
                  ref={rootDropzoneRef}
                  className={`bb-journal-root-dropzone ${
                    dragState?.hover?.mode === 'dropzone' ? 'is-active' : ''
                  }`.trim()}
                >
                  {dragState?.kind === 'book' ? 'Drop here to un-group' : 'No loose lorebooks'}
                </div>
              )}
            </div>
          </div>
        )}
      </div>

      {dragState &&
        dragState.ghost &&
        createPortal(
          <div
            className="bb-journal-drag-ghost"
            style={{
              left: dragState.ghost.x,
              top: dragState.ghost.y,
              width: dragState.ghost.width,
              height: dragState.ghost.height,
            }}
          >
            {dragState.kind === 'folder' ? (
              <CollapsibleTreeGroup
                title={dragState.ghostNode?.name || 'Folder'}
                count={dragState.ghostNode?.items?.length || 0}
                open={false}
              />
            ) : (
              <LorebookRow book={dragState.ghostNode} isGhost />
            )}
          </div>,
          document.body,
        )}
    </div>
  );
}
