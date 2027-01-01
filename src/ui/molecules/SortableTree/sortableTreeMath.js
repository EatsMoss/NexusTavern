export function measureContainerSlots(containerEl, scopeId, slotAttribute = 'data-sortable-tree-slot') {
  if (!containerEl) return null;
  const containerRect = containerEl.getBoundingClientRect();
  const slotEls = Array.from(containerEl.children).filter((el) =>
    el.hasAttribute(slotAttribute),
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
  const stepY =
    rects.length >= 2
      ? rects[1].top - rects[0].top
      : rects.length === 1
        ? rects[0].height + 6
        : 48;
  return {
    scopeId,
    containerRect,
    rects,
    stepY,
  };
}

/**
 * Computes the smooth vertical `translate3d(0, dy, 0)` displacement for slot `index`
 * inside `scopeId` when items slide apart to make room at `targetIndex`.
 */
export function computeVerticalSlotDisplacement(index, hover, metrics, draggedHeight = 42) {
  if (!hover || !metrics || hover.scopeId !== metrics.scopeId) return undefined;
  const { sourceScopeId, sourceIndex, targetIndex } = hover;
  if (typeof targetIndex !== 'number') return undefined;

  const rects = metrics.rects || [];
  const currentRect = rects[index];
  if (!currentRect) return undefined;

  const shiftPx = Math.round((draggedHeight || currentRect.height) + 6);

  if (sourceScopeId === metrics.scopeId && typeof sourceIndex === 'number' && sourceIndex >= 0) {
    // Reorder within the same container
    if (index === sourceIndex) return undefined;
    if (sourceIndex < targetIndex && index > sourceIndex && index <= targetIndex) {
      return { transform: `translate3d(0, ${-shiftPx}px, 0)` };
    }
    if (sourceIndex > targetIndex && index >= targetIndex && index < sourceIndex) {
      return { transform: `translate3d(0, ${shiftPx}px, 0)` };
    }
    return undefined;
  }

  // External insertion into this container: shift items at >= targetIndex down
  if (index >= targetIndex) {
    return { transform: `translate3d(0, ${shiftPx}px, 0)` };
  }
  return undefined;
}

/**
 * Computes the dashed drop indicator box `{ top, height }` relative to the container.
 */
export function computeDropIndicatorBox(hover, metrics, draggedHeight = 42) {
  if (!hover || !metrics || hover.scopeId !== metrics.scopeId) return null;
  const { sourceScopeId, sourceIndex, targetIndex } = hover;
  if (typeof targetIndex !== 'number') return null;

  const { rects, containerRect } = metrics;
  const h = Math.max(38, Math.round(draggedHeight || 42));

  if (rects.length === 0) {
    return { top: 6, height: h };
  }

  if (sourceScopeId === metrics.scopeId && typeof sourceIndex === 'number' && sourceIndex >= 0) {
    if (targetIndex === sourceIndex) {
      return {
        top: Math.round(rects[sourceIndex].top - containerRect.top),
        height: Math.round(rects[sourceIndex].height),
      };
    }
    if (targetIndex < sourceIndex) {
      return {
        top: Math.round(rects[targetIndex].top - containerRect.top),
        height: h,
      };
    }
    // targetIndex > sourceIndex
    const targetRect = rects[targetIndex] || rects[rects.length - 1];
    return {
      top: Math.round(targetRect.bottom - containerRect.top - h),
      height: h,
    };
  }

  // External insertion
  if (targetIndex < rects.length) {
    return {
      top: Math.round(rects[targetIndex].top - containerRect.top),
      height: h,
    };
  }
  const lastRect = rects[rects.length - 1];
  return {
    top: Math.round(lastRect.bottom - containerRect.top + 6),
    height: h,
  };
}
