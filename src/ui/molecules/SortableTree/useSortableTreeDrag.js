import { useEffect, useRef } from 'react';
import {
  TOUCH_LONG_PRESS_MS, TOUCH_HANDLE_THRESHOLD_PX, resolvePointerDragMode,
  shouldCancelLongPressOnMove, triggerDragHaptic, installTouchDragGuard, swallowNextSyntheticClick,
} from '@core/hooks/touchGestureMath.js';
import { measureContainerSlots } from './sortableTreeMath.js';

const DRAG_THRESHOLD_PX = 5;
const PM_AUTO_SCROLL_EDGE_PX = 52;
const PM_AUTO_SCROLL_MAX_STEP_PX = 12;
function findScrollParent(el) {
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
/** Shared Prompt Manager pointer physics for hierarchical sortable lists. */
export function useSortableTreeDrag({
  rootListRef, groupBodyRefs, suppressNextClickRef, setDragState, onMove,
  disabled = false, canDrop = () => true,
  slotAttribute = 'data-sortable-tree-slot',
  handleSelector = '[data-bb-drag-handle]',
  ignoreSelector = 'button, input, label, [data-no-drag]',
  measureSlots = null,
}) {
  const cleanupRef = useRef(null);
  const onMoveRef = useRef(onMove);
  onMoveRef.current = onMove;
  useEffect(() => () => cleanupRef.current?.(), []);
  const handleStartPointerDrag = (e, { scopeId, index, node }) => {
    if (disabled || (e.button !== undefined && e.button !== 0)) return;
    if (e.ctrlKey || e.metaKey || e.shiftKey) return;
    const onHandle = Boolean(e.target.closest(handleSelector));
    if (!onHandle && e.target.closest(ignoreSelector)) return;
    e.stopPropagation();
    const slotEl = e.currentTarget.closest(`[${slotAttribute}]`);
    if (!slotEl) return;
    const slotRect = slotEl.getBoundingClientRect();
    const startX = e.clientX;
    const startY = e.clientY;
    const offsetY = startY - slotRect.top;

    const dragMode = resolvePointerDragMode({
      pointerType: e.pointerType,
      onHandle,
    });

    let started = false;
    let metricsMap = new Map();
    let latestHover = null;
    let latestClientX = startX;
    let latestClientY = startY;
    let scrollParent = null;
    let rafId = null;
    let longPressTimer = null;

    const disposeTouchGuard =
      dragMode !== 'threshold' ? installTouchDragGuard(() => started) : () => {};

    const captureAllMetrics = () => {
      if (measureSlots) return measureSlots();
      const m = new Map();
      if (rootListRef.current) {
        m.set('root', measureContainerSlots(rootListRef.current, 'root', slotAttribute));
      }
      for (const [gId, bodyEl] of groupBodyRefs.current.entries()) {
        if (bodyEl && bodyEl.isConnected) {
          m.set(gId, measureContainerSlots(bodyEl, gId, slotAttribute));
        }
      }
      return m;
    };

    const resolveHover = (clientX, clientY) => {
      if (measureSlots) metricsMap = captureAllMetrics();
      let targetMetrics = metricsMap.get('root') || null;

      for (const [gId, m] of metricsMap.entries()) {
        if (gId === 'root' || !m) continue;
        if (node.type === 'group' && node.groupId === gId) continue;
        const r = m.containerRect;
        if (
          clientY >= r.top - 6 &&
          clientY <= r.bottom + 6 &&
          clientX >= r.left - 12 &&
          clientX <= r.right + 12
        ) {
          targetMetrics = m;
        }
      }

      if (!targetMetrics) return null;
      const tScopeId = targetMetrics.scopeId;

      const forbidden = !canDrop(node, tScopeId);

      const rects = targetMetrics.rects;
      let targetIndex = rects.length;
      for (let i = 0; i < rects.length; i += 1) {
        if (clientY < rects[i].cy) {
          targetIndex = i;
          break;
        }
      }

      if (tScopeId === scopeId && targetIndex >= rects.length) {
        targetIndex = Math.max(0, rects.length - 1);
      }

      return {
        scopeId: tScopeId,
        sourceScopeId: scopeId,
        sourceIndex: tScopeId === scopeId ? index : -1,
        targetIndex,
        forbidden,
      };
    };

    const pushHoverAndGhost = () => {
      if (!started) return;
      latestHover = resolveHover(latestClientX, latestClientY);
      setDragState({
        active: true,
        sourceScopeId: scopeId,
        sourceIndex: index,
        node,
        metricsMap,
        hover: latestHover,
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
      if (latestClientY < spRect.top + PM_AUTO_SCROLL_EDGE_PX) {
        const ratio =
          (spRect.top + PM_AUTO_SCROLL_EDGE_PX - latestClientY) / PM_AUTO_SCROLL_EDGE_PX;
        delta = -Math.ceil(Math.min(1, ratio) * PM_AUTO_SCROLL_MAX_STEP_PX);
      } else if (latestClientY > spRect.bottom - PM_AUTO_SCROLL_EDGE_PX) {
        const ratio =
          (latestClientY - (spRect.bottom - PM_AUTO_SCROLL_EDGE_PX)) / PM_AUTO_SCROLL_EDGE_PX;
        delta = Math.ceil(Math.min(1, ratio) * PM_AUTO_SCROLL_MAX_STEP_PX);
      }

      if (delta !== 0) {
        const prevScroll = scrollParent.scrollTop;
        scrollParent.scrollTop += delta;
        const actualDelta = scrollParent.scrollTop - prevScroll;
        if (actualDelta !== 0) {
          metricsMap = captureAllMetrics();
          pushHoverAndGhost();
        }
      }
      rafId = requestAnimationFrame(runAutoScrollLoop);
    };

    const activateDrag = () => {
      if (started) return;
      started = true;
      if (dragMode !== 'threshold') {
        triggerDragHaptic(10);
      }
      document.body.classList.add('bb-char-dragging');
      metricsMap = captureAllMetrics();
      scrollParent = findScrollParent(rootListRef.current);
      if (scrollParent && !rafId) {
        rafId = requestAnimationFrame(runAutoScrollLoop);
      }
      pushHoverAndGhost();
    };

    const cleanup = () => {
      cleanupRef.current = null;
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
      document.body.classList.remove('bb-char-dragging');
    };

    cleanupRef.current = cleanup;

    if (dragMode === 'long-press') {
      longPressTimer = setTimeout(() => {
        longPressTimer = null;
        activateDrag();
      }, TOUCH_LONG_PRESS_MS);
    }

    const onPointerMove = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      latestClientX = ev.clientX;
      latestClientY = ev.clientY;
      const dx = ev.clientX - startX;
      const dy = ev.clientY - startY;

      if (!started) {
        cleanupRef.current = cleanup;

    if (dragMode === 'long-press') {
          if (shouldCancelLongPressOnMove(dx, dy)) {
            cleanup();
          }
          return;
        }
        const minMove = dragMode === 'handle' ? TOUCH_HANDLE_THRESHOLD_PX : DRAG_THRESHOLD_PX;
        if (Math.hypot(dx, dy) < minMove) return;
        activateDrag();
      }

      if (ev.cancelable) {
        ev.preventDefault();
      }
      pushHoverAndGhost();
    };

    const onPointerUp = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      cleanup();
      if (started) {
        suppressNextClickRef.current = true;
        swallowNextSyntheticClick();
        setTimeout(() => {
          suppressNextClickRef.current = false;
        }, 80);
        if (latestHover && !latestHover.forbidden) {
          onMoveRef.current(scopeId, index, latestHover.scopeId, latestHover.targetIndex);
        }
      }
      setDragState(null);
    };

    const onPointerCancel = (ev) => {
      if (ev.pointerId !== e.pointerId) return;
      cleanup();
      setDragState(null);
    };

    window.addEventListener('pointermove', onPointerMove, { passive: false });
    window.addEventListener('pointerup', onPointerUp);
    window.addEventListener('pointercancel', onPointerCancel);
  };

  return handleStartPointerDrag;
}
