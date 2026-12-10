import { useEffect, useRef, useState, useCallback } from 'react';

const DISMISS_DISTANCE_PX = 82;
const DISMISS_VELOCITY_PX_PER_MS = 0.48;
const DEFAULT_CLOSE_DURATION_MS = 185;

function findInnerScrolledAncestor(target, boundaryEl) {
  if (typeof window === 'undefined' || !target || target.nodeType !== 1) return null;
  let el = target;
  while (el && el !== boundaryEl && el !== document.body) {
    if (el.tagName === 'TEXTAREA') {
      return el.scrollHeight > el.clientHeight + 1 ? el : null;
    }
    const style = window.getComputedStyle(el);
    const oy = style.overflowY;
    if (
      (oy === 'auto' || oy === 'scroll' || oy === 'overlay') &&
      el.scrollHeight > el.clientHeight + 1
    ) {
      return el;
    }
    el = el.parentElement;
  }
  return null;
}

export function useBottomSheetDrag({
  open = false,
  onClose,
  sheetRef,
  enabled = true,
  inline = false,
  closeDurationMs = DEFAULT_CLOSE_DURATION_MS,
}) {
  const dragStateRef = useRef(null);
  const bodyTouchRef = useRef(null);
  const dragOffsetRef = useRef(0);
  const [rendered, setRendered] = useState(Boolean(open));
  const [isClosing, setIsClosing] = useState(false);
  const [dragOffsetY, setDragOffsetY] = useState(0);
  const [closeStartY, setCloseStartY] = useState(0);
  const [isDragging, setIsDragging] = useState(false);

  const updateDragOffset = useCallback((nextY) => {
    dragOffsetRef.current = nextY;
    setDragOffsetY(nextY);
  }, []);

  useEffect(() => {
    if (inline) {
      setRendered(Boolean(open));
      setIsClosing(false);
      setCloseStartY(0);
      dragOffsetRef.current = 0;
      return undefined;
    }

    if (open) {
      setRendered(true);
      setIsClosing(false);
      setCloseStartY(0);
      updateDragOffset(0);
      setIsDragging(false);
      return undefined;
    }

    if (!rendered) return undefined;

    setCloseStartY(Math.max(0, Math.round(dragOffsetRef.current)));
    setIsClosing(true);
    setIsDragging(false);
    dragStateRef.current = null;
    bodyTouchRef.current = null;

    const timer = setTimeout(() => {
      setIsClosing(false);
      setRendered(false);
      setCloseStartY(0);
      updateDragOffset(0);
    }, closeDurationMs);

    return () => clearTimeout(timer);
  }, [open, inline, rendered, closeDurationMs, updateDragOffset]);

  const onPointerDown = useCallback(
    (e) => {
      if (!enabled || !open || inline) return;
      if (e.button !== undefined && e.button !== 0) return;
      if (
        e.target.closest(
          'button, a, input, textarea, select, label, [role="button"], .bb-color-picker__sv, .bb-color-picker__track',
        )
      ) {
        return;
      }
      e.stopPropagation();
      e.currentTarget.setPointerCapture?.(e.pointerId);
      dragStateRef.current = {
        pointerId: e.pointerId,
        startY: e.clientY,
        lastY: e.clientY,
        lastTime: performance.now(),
        velocityY: 0,
      };
      setIsDragging(true);
    },
    [enabled, open, inline],
  );

  const onPointerMove = useCallback((e) => {
    const st = dragStateRef.current;
    if (!st || st.pointerId !== e.pointerId) return;
    const now = performance.now();
    const dt = Math.max(1, now - st.lastTime);
    const dy = e.clientY - st.startY;
    st.velocityY = (e.clientY - st.lastY) / dt;
    st.lastY = e.clientY;
    st.lastTime = now;
    updateDragOffset(dy < 0 ? Math.max(-14, dy * 0.16) : dy);
  }, [updateDragOffset]);

  const finishPointerGesture = useCallback(
    (e) => {
      const st = dragStateRef.current;
      if (!st || st.pointerId !== e.pointerId) return;
      dragStateRef.current = null;
      setIsDragging(false);
      const totalDy = Math.max(0, e.clientY - st.startY);
      const sheetHeight = sheetRef?.current?.offsetHeight || 320;
      const threshold = Math.min(DISMISS_DISTANCE_PX, sheetHeight * 0.26);
      if (totalDy >= threshold || (totalDy > 22 && st.velocityY >= DISMISS_VELOCITY_PX_PER_MS)) {
        updateDragOffset(totalDy);
        onClose?.();
      } else {
        updateDragOffset(0);
      }
    },
    [onClose, sheetRef, updateDragOffset],
  );

  const onSheetTouchStart = useCallback(
    (e) => {
      if (!enabled || !open || inline || e.touches.length !== 1) return;
      if (dragStateRef.current) return;
      if (
        e.target.closest(
          'input[type="range"], .bb-color-picker__sv, .bb-color-picker__track, .bb-crop-stage',
        )
      ) {
        bodyTouchRef.current = null;
        return;
      }
      const t = e.touches[0];
      const scrollEl = findInnerScrolledAncestor(e.target, sheetRef?.current);
      if (scrollEl && scrollEl.scrollTop > 1) {
        bodyTouchRef.current = null;
        return;
      }
      bodyTouchRef.current = {
        startX: t.clientX,
        startY: t.clientY,
        lastY: t.clientY,
        lastTime: performance.now(),
        velocityY: 0,
        scrollEl,
        active: false,
      };
    },
    [enabled, open, inline, sheetRef],
  );

  const onSheetTouchMove = useCallback((e) => {
    const st = bodyTouchRef.current;
    if (!st || dragStateRef.current || e.touches.length !== 1) return;
    const t = e.touches[0];
    const dx = t.clientX - st.startX;
    const dy = t.clientY - st.startY;

    if (!st.active) {
      if (Math.abs(dx) < 7 && Math.abs(dy) < 7) return;
      if (dy <= 0 || Math.abs(dx) > Math.abs(dy) || (st.scrollEl && st.scrollEl.scrollTop > 1)) {
        bodyTouchRef.current = null;
        return;
      }
      st.active = true;
      setIsDragging(true);
    }

    if (e.cancelable) e.preventDefault();
    const now = performance.now();
    const dt = Math.max(1, now - st.lastTime);
    st.velocityY = (t.clientY - st.lastY) / dt;
    st.lastY = t.clientY;
    st.lastTime = now;
    updateDragOffset(Math.max(0, dy));
  }, [updateDragOffset]);

  const finishSheetTouch = useCallback(
    (e) => {
      const st = bodyTouchRef.current;
      if (!st) return;
      bodyTouchRef.current = null;
      if (!st.active) return;

      setIsDragging(false);
      const endY = e.changedTouches?.[0]?.clientY ?? st.lastY;
      const totalDy = Math.max(0, endY - st.startY);
      const sheetHeight = sheetRef?.current?.offsetHeight || 320;
      const threshold = Math.min(DISMISS_DISTANCE_PX, sheetHeight * 0.26);
      if (totalDy >= threshold || (totalDy > 22 && st.velocityY >= DISMISS_VELOCITY_PX_PER_MS)) {
        updateDragOffset(totalDy);
        onClose?.();
      } else {
        updateDragOffset(0);
      }
    },
    [onClose, sheetRef, updateDragOffset],
  );

  const estHeight = sheetRef?.current?.offsetHeight || 360;
  const effectiveOffset = isClosing ? closeStartY : dragOffsetY;
  const scrimProgress =
    effectiveOffset > 0 ? Math.max(0, 1 - effectiveOffset / Math.max(220, estHeight)) : 1;

  return {
    rendered: inline ? Boolean(open) : Boolean(open || rendered),
    isClosing: !open && (isClosing || rendered),
    dragOffsetY,
    closeStartY,
    isDragging,
    scrimProgress,
    dragZoneHandlers: enabled
      ? {
          onPointerDown,
          onPointerMove,
          onPointerUp: finishPointerGesture,
          onPointerCancel: finishPointerGesture,
        }
      : {},
    sheetTouchHandlers: enabled
      ? {
          onTouchStart: onSheetTouchStart,
          onTouchMove: onSheetTouchMove,
          onTouchEnd: finishSheetTouch,
          onTouchCancel: finishSheetTouch,
        }
      : {},
  };
}
