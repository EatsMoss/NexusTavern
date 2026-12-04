/**
 * Pure geometry & tree mutation helpers for pointer/touch Drag & Drop
 * of Lorebook folders and Lorebook cards in `JournalHubView`.
 */

export function findLibraryScrollParent(el) {
  let cur = el?.parentElement || null;
  while (cur && cur !== document.body && cur !== document.documentElement) {
    const style = window.getComputedStyle(cur);
    const oy = style.overflowY;
    if ((oy === 'auto' || oy === 'scroll') && cur.scrollHeight > cur.clientHeight + 2) {
      return cur;
    }
    cur = cur.parentElement;
  }
  return null;
}

export function measureDirectSlots(containerEl, slotAttr, scopeId) {
  if (!containerEl) return null;
  const containerRect = containerEl.getBoundingClientRect();
  const slotEls = Array.from(containerEl.children).filter((el) =>
    el.hasAttribute(slotAttr),
  );
  const rects = slotEls.map((el) => {
    const r = el.getBoundingClientRect();
    return {
      top: r.top,
      bottom: r.bottom,
      left: r.left,
      right: r.right,
      width: r.width,
      height: r.height,
      cy: r.top + r.height / 2,
    };
  });
  let gap = 6;
  if (rects.length >= 2) {
    gap = Math.max(0, rects[1].top - rects[0].bottom);
  }
  return { scopeId, containerRect, rects, gap };
}

export function hitTestSameStack(clientY, metrics, sourceIndex) {
  if (!metrics || !metrics.rects || metrics.rects.length === 0) return sourceIndex;
  const { rects, gap } = metrics;
  if (!rects[sourceIndex]) return sourceIndex;

  const otherIndices = [];
  for (let i = 0; i < rects.length; i += 1) {
    if (i !== sourceIndex) otherIndices.push(i);
  }

  let cursorTop = rects[0].top;
  let targetSlot = otherIndices.length;

  for (let pos = 0; pos < otherIndices.length; pos += 1) {
    const itemRect = rects[otherIndices[pos]];
    const midpoint = cursorTop + itemRect.height / 2;
    if (clientY < midpoint) {
      targetSlot = pos;
      break;
    }
    cursorTop += itemRect.height + gap;
  }

  return targetSlot;
}

export function hitTestExternalStack(clientY, metrics) {
  if (!metrics || !metrics.rects || metrics.rects.length === 0) return 0;
  const { rects } = metrics;
  for (let i = 0; i < rects.length; i += 1) {
    if (clientY < rects[i].cy) return i;
  }
  return rects.length;
}

export function computeSlotDisplacement(index, hover, metrics, draggedHeight = 58) {
  if (!hover || !metrics || hover.scopeId !== metrics.scopeId || hover.mode !== 'slot') {
    return undefined;
  }
  const { sourceScopeId, sourceIndex, targetIndex } = hover;
  if (typeof targetIndex !== 'number') return undefined;

  const rects = metrics.rects || [];
  const currentRect = rects[index];
  if (!currentRect) return undefined;

  const gap = metrics.gap ?? 6;

  if (sourceScopeId === metrics.scopeId && typeof sourceIndex === 'number' && sourceIndex >= 0) {
    if (index === sourceIndex) return undefined;
    const srcRect = rects[sourceIndex];
    const pitch = Math.round((srcRect ? srcRect.height : draggedHeight) + gap);
    if (sourceIndex < targetIndex && index > sourceIndex && index <= targetIndex) {
      return { transform: `translate3d(0, ${-pitch}px, 0)` };
    }
    if (sourceIndex > targetIndex && index >= targetIndex && index < sourceIndex) {
      return { transform: `translate3d(0, ${pitch}px, 0)` };
    }
    return undefined;
  }

  const extPitch = Math.round((draggedHeight || currentRect.height) + gap);
  if (index >= targetIndex) {
    return { transform: `translate3d(0, ${extPitch}px, 0)` };
  }
  return undefined;
}

export function computeDropSlotIndicator(hover, metrics, draggedHeight = 58) {
  if (!hover || !metrics || hover.scopeId !== metrics.scopeId || hover.mode !== 'slot') {
    return null;
  }
  const { sourceScopeId, sourceIndex, targetIndex } = hover;
  if (typeof targetIndex !== 'number') return null;

  const { rects, gap, containerRect } = metrics;
  const h = Math.max(40, Math.round(draggedHeight || 58));

  if (rects.length === 0) {
    return { top: 6, height: h };
  }

  if (sourceScopeId === metrics.scopeId && typeof sourceIndex === 'number' && sourceIndex >= 0) {
    const srcRect = rects[sourceIndex];
    if (!srcRect) return null;
    const otherIndices = [];
    for (let i = 0; i < rects.length; i += 1) {
      if (i !== sourceIndex) otherIndices.push(i);
    }
    let cursorTop = rects[0].top - containerRect.top;
    for (let pos = 0; pos < targetIndex && pos < otherIndices.length; pos += 1) {
      cursorTop += rects[otherIndices[pos]].height + gap;
    }
    return {
      top: Math.round(cursorTop),
      height: Math.round(srcRect.height),
    };
  }

  if (targetIndex < rects.length) {
    return {
      top: Math.round(rects[targetIndex].top - containerRect.top),
      height: h,
    };
  }
  const lastRect = rects[rects.length - 1];
  return {
    top: Math.round(lastRect.bottom - containerRect.top + gap),
    height: h,
  };
}

export function resolveBookHoverTarget({
  clientX,
  clientY,
  sourceScopeId,
  sourceIndex,
  folders = [],
  folderHeaderRects,
  folderBodyMetricsMap,
  rootBooksMetrics,
  folderStackRect = null,
  emptyRootDropzoneRect,
}) {
  for (const fld of folders) {
    const fldScopeId = `folder:${fld.id}`;
    const bodyMetrics = folderBodyMetricsMap?.get(fld.id) || null;
    const headerRect = folderHeaderRects?.get(fld.id) || null;

    if (bodyMetrics) {
      const br = bodyMetrics.containerRect;
      if (
        clientY >= br.top - 4 &&
        clientY <= br.bottom + 6 &&
        clientX >= br.left - 14 &&
        clientX <= br.right + 14
      ) {
        const isSame = sourceScopeId === fldScopeId;
        const targetIndex = isSame
          ? hitTestSameStack(clientY, bodyMetrics, sourceIndex)
          : hitTestExternalStack(clientY, bodyMetrics);
        return {
          scopeId: fldScopeId,
          folderId: fld.id,
          mode: 'slot',
          sourceScopeId,
          sourceIndex: isSame ? sourceIndex : -1,
          targetIndex,
        };
      }
    }

    if (headerRect) {
      if (
        clientY >= headerRect.top - 4 &&
        clientY <= headerRect.bottom + 4 &&
        clientX >= headerRect.left - 14 &&
        clientX <= headerRect.right + 14
      ) {
        if (bodyMetrics) {
          const isSame = sourceScopeId === fldScopeId;
          const targetIndex = isSame
            ? hitTestSameStack(clientY, bodyMetrics, sourceIndex)
            : 0;
          return {
            scopeId: fldScopeId,
            folderId: fld.id,
            mode: 'slot',
            sourceScopeId,
            sourceIndex: isSame ? sourceIndex : -1,
            targetIndex,
          };
        }
        return {
          scopeId: fldScopeId,
          folderId: fld.id,
          mode: 'header',
          sourceScopeId,
          sourceIndex: -1,
          targetIndex: fld.items.length,
        };
      }
    }
  }

  if (emptyRootDropzoneRect && clientY >= emptyRootDropzoneRect.top - 10) {
    return {
      scopeId: 'root',
      folderId: null,
      mode: 'dropzone',
      sourceScopeId,
      sourceIndex: -1,
      targetIndex: 0,
    };
  }

  if (
    rootBooksMetrics &&
    (folders.length === 0 || clientY >= rootBooksMetrics.containerRect.top - 10)
  ) {
    const isSame = sourceScopeId === 'root';
    const targetIndex = isSame
      ? hitTestSameStack(clientY, rootBooksMetrics, sourceIndex)
      : hitTestExternalStack(clientY, rootBooksMetrics);
    return {
      scopeId: 'root',
      folderId: null,
      mode: 'slot',
      sourceScopeId,
      sourceIndex: isSame ? sourceIndex : -1,
      targetIndex,
    };
  }

  if (folderStackRect && clientY < folderStackRect.top - 6) {
    return {
      scopeId: 'root',
      folderId: null,
      mode: 'slot',
      sourceScopeId,
      sourceIndex: sourceScopeId === 'root' ? sourceIndex : -1,
      targetIndex: 0,
    };
  }

  return {
    scopeId: sourceScopeId,
    folderId: sourceScopeId.startsWith('folder:') ? sourceScopeId.slice('folder:'.length) : null,
    mode: 'slot',
    sourceScopeId,
    sourceIndex,
    targetIndex: sourceIndex,
  };
}

/**
 * Purely applies a completed folder or book drag operation to `{ folders, rootWorlds }`,
 * returning `{ changed, folders, rootWorlds, expandFolderId }`.
 */
export function applyLibraryDragDrop(grouped, dragKind, source, hover) {
  if (!grouped || !hover) return { changed: false };

  const folders = grouped.folders.map((f) => ({ ...f, items: [...f.items] }));
  const rootWorlds = [...grouped.rootWorlds];

  if (dragKind === 'folder') {
    const fromIdx = source.index;
    const toIdx = hover.targetIndex;
    if (
      typeof fromIdx !== 'number' ||
      typeof toIdx !== 'number' ||
      fromIdx === toIdx ||
      !folders[fromIdx]
    ) {
      return { changed: false };
    }
    const [movedFolder] = folders.splice(fromIdx, 1);
    folders.splice(toIdx, 0, movedFolder);
    return { changed: true, folders, rootWorlds, expandFolderId: null };
  }

  if (dragKind === 'book') {
    let movedBook = null;
    if (source.scopeId === 'root') {
      if (!rootWorlds[source.index]) return { changed: false };
      [movedBook] = rootWorlds.splice(source.index, 1);
    } else if (source.scopeId.startsWith('folder:')) {
      const srcFolderId = source.scopeId.slice('folder:'.length);
      const srcFolder = folders.find((f) => f.id === srcFolderId);
      if (!srcFolder || !srcFolder.items[source.index]) return { changed: false };
      [movedBook] = srcFolder.items.splice(source.index, 1);
    }

    if (!movedBook) return { changed: false };

    if (
      hover.scopeId === source.scopeId &&
      hover.mode === 'slot' &&
      hover.targetIndex === source.index
    ) {
      return { changed: false };
    }

    let expandFolderId = null;
    if (hover.scopeId === 'root') {
      const clamped = Math.max(0, Math.min(rootWorlds.length, hover.targetIndex));
      rootWorlds.splice(clamped, 0, movedBook);
    } else if (hover.scopeId.startsWith('folder:')) {
      const dstFolderId = hover.scopeId.slice('folder:'.length);
      const dstFolder = folders.find((f) => f.id === dstFolderId);
      if (!dstFolder) return { changed: false };
      const clamped =
        hover.mode === 'header'
          ? dstFolder.items.length
          : Math.max(0, Math.min(dstFolder.items.length, hover.targetIndex));
      dstFolder.items.splice(clamped, 0, movedBook);
      if (hover.mode === 'header') {
        expandFolderId = dstFolder.id;
      }
    } else {
      return { changed: false };
    }

    return { changed: true, folders, rootWorlds, expandFolderId };
  }

  return { changed: false };
}


