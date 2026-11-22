import { useEffect, useRef, useState, useCallback } from 'react';
import {
  DEFAULT_DRAWER_WIDTH_PX,
  EDGE_SWIPE_ZONE_PX,
  canStartEdgeDrawerSwipe,
  classifyDrawerSwipeAxis,
  computeDrawerDragTranslateX,
  computeDrawerOpenProgress,
  shouldCommitDrawerOpen,
  shouldCommitDrawerClose,
} from './navigationDrawerMath.js';

function isEdgeSwipeBlockedTarget(target) {
  if (!target || target.nodeType !== 1) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' || tag === 'TEXTAREA' || tag === 'SELECT') return true;
  if (target.isContentEditable) return true;
  if (typeof target.closest === 'function') {
    if (
      target.closest(
        '.bb-modal-overlay, .bb-bottom-sheet__scrim, .bb-persona-picker__overlay, .bb-conn-picker__overlay, .bb-tl-canvas, .bb-crop-stage, [data-no-drawer-swipe="true"]',
      )
    ) {
      return true;
    }
  }
  return false;
}

export function useNavigationDrawerDrag({
  open = false,
  onOpen,
  onClose,
  edgeSwipeEnabled = false,
  inline = false,
  drawerRef,
}) {
  const [rendered, setRendered] = useState(Boolean(open));
  const [isClosing, setIsClosing] = useState(false);
  const [dragTranslateX, setDragTranslateX] = useState(null);
  const [closeStartX, setCloseStartX] = useState(0);
  const [isPeeking, setIsPeeking] = useState(false);
  const [isDragging, setIsDragging] = useState(false);
  const closeGestureRef = useRef(null);
  const dragTranslateRef = useRef(null);

  const updateDragTranslate = useCallback((nextX) => {
    dragTranslateRef.current = nextX;
    setDragTranslateX(nextX);
  }, []);

  useEffect(() => {
    if (inline) {
      setRendered(Boolean(open));
      setIsClosing(false);
      setCloseStartX(0);
      dragTranslateRef.current = null;
      return undefined;
    }

    if (open) {
      setRendered(true);
      setIsClosing(false);
      setCloseStartX(0);
      updateDragTranslate(null);
      setIsDragging(false);
      setIsPeeking(false);
      closeGestureRef.current = null;
      return undefined;
    }

    setIsPeeking(false);
    setIsDragging(false);
    closeGestureRef.current = null;

    if (!rendered) return undefined;

    setCloseStartX(Math.min(0, Math.round(dragTranslateRef.current ?? 0)));
    setIsClosing(true);
    const timer = setTimeout(() => {
      setIsClosing(false);
      setRendered(false);
      setCloseStartX(0);
      updateDragTranslate(null);
    }, 185);
    return () => clearTimeout(timer);
  }, [open, inline, rendered, updateDragTranslate]);

  const measureWidth = useCallback(() => {
    const elWidth = drawerRef?.current?.offsetWidth;
    if (elWidth && elWidth > 120) return elWidth;
    if (typeof window !== 'undefined') {
      return Math.min(312, Math.round(window.innerWidth * 0.84));
    }
    return DEFAULT_DRAWER_WIDTH_PX;
  }, [drawerRef]);

  const onDrawerTouchStart = useCallback(
    (e) => {
      if (!open || inline || e.touches.length !== 1) return;
      const t = e.touches[0];
      closeGestureRef.current = {
        startX: t.clientX,
        startY: t.clientY,
        lastX: t.clientX,
        lastTime: performance.now(),
        velocityX: 0,
        axis: 'pending',
        width: measureWidth(),
      };
    },
    [open, inline, measureWidth],
  );

  const onDrawerTouchMove = useCallback(
    (e) => {
      const st = closeGestureRef.current;
      if (!st || !open || inline || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - st.startX;
      const dy = t.clientY - st.startY;

      if (st.axis === 'pending') {
        const nextAxis = classifyDrawerSwipeAxis(dx, dy);
        if (nextAxis === 'pending') return;
        if (nextAxis === 'vertical' || dx > 6) {
          closeGestureRef.current = null;
          return;
        }
        st.axis = 'horizontal';
        setIsDragging(true);
      }

      if (st.axis !== 'horizontal') return;
      if (e.cancelable) e.preventDefault();

      const now = performance.now();
      const dt = Math.max(1, now - st.lastTime);
      st.velocityX = (t.clientX - st.lastX) / dt;
      st.lastX = t.clientX;
      st.lastTime = now;

      updateDragTranslate(
        computeDrawerDragTranslateX({
          mode: 'closing',
          deltaX: dx,
          drawerWidth: st.width,
        }),
      );
    },
    [open, inline, updateDragTranslate],
  );

  const finishCloseGesture = useCallback(
    (e) => {
      const st = closeGestureRef.current;
      if (!st) return;
      closeGestureRef.current = null;
      if (st.axis !== 'horizontal') return;

      const endX = e.changedTouches?.[0]?.clientX ?? st.lastX;
      const dx = endX - st.startX;
      setIsDragging(false);

      if (
        shouldCommitDrawerClose({
          deltaX: dx,
          velocityX: st.velocityX,
          drawerWidth: st.width,
        })
      ) {
        updateDragTranslate(
          computeDrawerDragTranslateX({
            mode: 'closing',
            deltaX: dx,
            drawerWidth: st.width,
          }),
        );
        onClose?.();
      } else {
        updateDragTranslate(null);
      }
    },
    [onClose, updateDragTranslate],
  );

  useEffect(() => {
    if (inline || open || !edgeSwipeEnabled || typeof onOpen !== 'function') {
      return undefined;
    }
    if (typeof document === 'undefined' || typeof window === 'undefined') {
      return undefined;
    }

    let edgeState = null;

    const handleDocTouchStart = (e) => {
      if (e.touches.length !== 1) {
        edgeState = null;
        return;
      }
      const t = e.touches[0];
      const vvScale = window.visualViewport?.scale || 1;
      const hasBlockingOverlay = Boolean(
        document.querySelector(
          '.bb-modal-overlay, .bb-bottom-sheet__scrim, .bb-persona-picker__overlay, .bb-conn-picker__overlay',
        ),
      );
      if (
        !canStartEdgeDrawerSwipe({
          clientX: t.clientX,
          edgeZonePx: EDGE_SWIPE_ZONE_PX,
          touchCount: e.touches.length,
          isZoomed: vvScale > 1.05,
          hasBlockingOverlay: hasBlockingOverlay || isEdgeSwipeBlockedTarget(e.target),
        })
      ) {
        edgeState = null;
        return;
      }

      const estWidth = Math.min(312, Math.round(window.innerWidth * 0.84));
      edgeState = {
        startX: t.clientX,
        startY: t.clientY,
        lastX: t.clientX,
        lastTime: performance.now(),
        velocityX: 0,
        axis: 'pending',
        width: estWidth,
      };
    };

    const handleDocTouchMove = (e) => {
      if (!edgeState || e.touches.length !== 1) return;
      const t = e.touches[0];
      const dx = t.clientX - edgeState.startX;
      const dy = t.clientY - edgeState.startY;

      if (edgeState.axis === 'pending') {
        const nextAxis = classifyDrawerSwipeAxis(dx, dy);
        if (nextAxis === 'pending') return;
        if (nextAxis !== 'horizontal' || dx <= 0) {
          edgeState = null;
          return;
        }
        edgeState.axis = 'horizontal';
        setIsPeeking(true);
        setIsDragging(true);
      }

      if (edgeState.axis !== 'horizontal') return;
      if (e.cancelable) e.preventDefault();

      const now = performance.now();
      const dt = Math.max(1, now - edgeState.lastTime);
      edgeState.velocityX = (t.clientX - edgeState.lastX) / dt;
      edgeState.lastX = t.clientX;
      edgeState.lastTime = now;

      const measured = drawerRef?.current?.offsetWidth;
      if (measured && measured > 120) {
        edgeState.width = measured;
      }

      updateDragTranslate(
        computeDrawerDragTranslateX({
          mode: 'opening',
          deltaX: dx,
          drawerWidth: edgeState.width,
        }),
      );
    };

    const finishEdgeSwipe = (e) => {
      if (!edgeState) return;
      const st = edgeState;
      edgeState = null;
      if (st.axis !== 'horizontal') return;

      const endX = e.changedTouches?.[0]?.clientX ?? st.lastX;
      const dx = endX - st.startX;
      const commitOpen = shouldCommitDrawerOpen({
        deltaX: dx,
        velocityX: st.velocityX,
        drawerWidth: st.width,
      });

      setIsDragging(false);
      setIsPeeking(false);
      updateDragTranslate(null);

      if (commitOpen) {
        onOpen();
      }
    };

    document.addEventListener('touchstart', handleDocTouchStart, { passive: true });
    document.addEventListener('touchmove', handleDocTouchMove, { passive: false });
    document.addEventListener('touchend', finishEdgeSwipe, { passive: true });
    document.addEventListener('touchcancel', finishEdgeSwipe, { passive: true });

    return () => {
      document.removeEventListener('touchstart', handleDocTouchStart);
      document.removeEventListener('touchmove', handleDocTouchMove);
      document.removeEventListener('touchend', finishEdgeSwipe);
      document.removeEventListener('touchcancel', finishEdgeSwipe);
    };
  }, [inline, open, edgeSwipeEnabled, onOpen, drawerRef, updateDragTranslate]);

  const widthForProgress = measureWidth();
  const effectiveX = isClosing ? closeStartX : dragTranslateX;
  const scrimProgress =
    effectiveX !== null
      ? computeDrawerOpenProgress(effectiveX, widthForProgress)
      : open
        ? 1
        : 0;

  return {
    visible: rendered || isPeeking,
    isClosing,
    isDragging,
    dragTranslateX,
    closeStartX,
    scrimProgress,
    drawerTouchHandlers: {
      onTouchStart: onDrawerTouchStart,
      onTouchMove: onDrawerTouchMove,
      onTouchEnd: finishCloseGesture,
      onTouchCancel: finishCloseGesture,
    },
  };
}
