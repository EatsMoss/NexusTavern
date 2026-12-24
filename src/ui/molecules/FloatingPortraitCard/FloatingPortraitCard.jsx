import React, { useState, useRef, useEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { SafeImage } from '../../atoms/SafeImage/SafeImage.jsx';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { CornerResizeHandle } from '../../atoms/CornerResizeHandle/CornerResizeHandle.jsx';
import {
  DEFAULT_PORTRAIT_ASPECT_RATIO,
  FLOATING_PORTRAIT_DEFAULT_WIDTH,
  FLOATING_PORTRAIT_MIN_WIDTH,
  FLOATING_PORTRAIT_MAX_WIDTH,
  resolvePortraitAspectFromNatural,
  resolveFloatingPortraitBounds,
  computeProportionalPortraitSize,
  clampFloatingPortraitPosition,
  applyAnchoredCornerResize,
  computeInitialFloatingPlacement,
} from './floatingPortraitMath.js';
import './FloatingPortraitCard.css';

function getViewportSize() {
  if (typeof window === 'undefined') {
    return { width: 1280, height: 800 };
  }
  return {
    width: window.innerWidth || 1280,
    height: window.innerHeight || 800,
  };
}

/**
 * FloatingPortraitCard — Edge-to-edge Material Design 3 floating portrait viewer.
 *
 * - Freely draggable anywhere on screen via PointerCapture (`translate3d`).
 * - Proportionally resizable from bottom-right or bottom-left corners via `CornerResizeHandle`
 *   (double-click corner grip resets to default dimensions).
 * - Dismissible via the top-right `✕` button (`onClose`).
 * - Supports `inline` mode for `TokenSandbox` showcase rendering.
 */
export function FloatingPortraitCard({
  open = false,
  src = '',
  alt = 'Portrait',
  fallbackText = 'CH',
  anchorRect = null,
  defaultWidth = FLOATING_PORTRAIT_DEFAULT_WIDTH,
  minWidth = FLOATING_PORTRAIT_MIN_WIDTH,
  maxWidth = FLOATING_PORTRAIT_MAX_WIDTH,
  inline = false,
  onClose,
  className = '',
}) {
  const [viewport, setViewport] = useState(getViewportSize);
  const [aspectRatio, setAspectRatio] = useState(DEFAULT_PORTRAIT_ASPECT_RATIO);
  const [dragging, setDragging] = useState(false);

  const bounds = resolveFloatingPortraitBounds({
    aspectRatio,
    minWidth,
    maxWidth: inline ? Math.min(maxWidth, 380) : maxWidth,
    viewportWidth: viewport.width,
    viewportHeight: viewport.height,
  });

  const [box, setBox] = useState(() => {
    const vp = getViewportSize();
    const initialBounds = resolveFloatingPortraitBounds({
      aspectRatio: DEFAULT_PORTRAIT_ASPECT_RATIO,
      minWidth,
      maxWidth,
      viewportWidth: vp.width,
      viewportHeight: vp.height,
    });
    const size = computeProportionalPortraitSize(defaultWidth, initialBounds);
    const pos = computeInitialFloatingPlacement({
      anchorRect,
      width: size.width,
      height: size.height,
      viewportWidth: vp.width,
      viewportHeight: vp.height,
    });
    return { x: pos.x, y: pos.y, width: size.width, height: size.height };
  });

  const wasOpenRef = useRef(false);
  const frameRef = useRef(null);
  const resizeOriginRef = useRef(null);
  const boxRef = useRef(box);
  boxRef.current = box;

  useEffect(() => {
    if (!open) {
      wasOpenRef.current = false;
      return;
    }
    if (!wasOpenRef.current) {
      wasOpenRef.current = true;
      if (inline) return;
      const vp = getViewportSize();
      setViewport(vp);
      const nextBounds = resolveFloatingPortraitBounds({
        aspectRatio,
        minWidth,
        maxWidth,
        viewportWidth: vp.width,
        viewportHeight: vp.height,
      });
      const size = computeProportionalPortraitSize(
        boxRef.current.width || defaultWidth,
        nextBounds,
      );
      const pos = computeInitialFloatingPlacement({
        anchorRect,
        width: size.width,
        height: size.height,
        viewportWidth: vp.width,
        viewportHeight: vp.height,
      });
      setBox({ x: pos.x, y: pos.y, width: size.width, height: size.height });
    }
  }, [open, anchorRect, aspectRatio, defaultWidth, inline, maxWidth, minWidth]);

  useEffect(() => {
    if (!open || inline || typeof window === 'undefined') return undefined;
    const handleWindowResize = () => {
      const vp = getViewportSize();
      setViewport(vp);
      setBox((prev) => {
        const nextBounds = resolveFloatingPortraitBounds({
          aspectRatio,
          minWidth,
          maxWidth,
          viewportWidth: vp.width,
          viewportHeight: vp.height,
        });
        const size = computeProportionalPortraitSize(prev.width, nextBounds);
        const pos = clampFloatingPortraitPosition({
          x: prev.x,
          y: prev.y,
          width: size.width,
          height: size.height,
          viewportWidth: vp.width,
          viewportHeight: vp.height,
        });
        return { x: pos.x, y: pos.y, width: size.width, height: size.height };
      });
    };
    window.addEventListener('resize', handleWindowResize);
    return () => window.removeEventListener('resize', handleWindowResize);
  }, [open, inline, aspectRatio, minWidth, maxWidth]);

  const handleImageLoad = useCallback(
    (e) => {
      const img = e?.currentTarget;
      if (!img) return;
      const nextRatio = resolvePortraitAspectFromNatural(img.naturalWidth, img.naturalHeight);
      setAspectRatio(nextRatio);
      const vp = getViewportSize();
      const nextBounds = resolveFloatingPortraitBounds({
        aspectRatio: nextRatio,
        minWidth,
        maxWidth: inline ? Math.min(maxWidth, 380) : maxWidth,
        viewportWidth: vp.width,
        viewportHeight: vp.height,
      });
      setBox((prev) => {
        const size = computeProportionalPortraitSize(prev.width, nextBounds);
        if (inline) {
          return { ...prev, width: size.width, height: size.height };
        }
        const pos = clampFloatingPortraitPosition({
          x: prev.x,
          y: prev.y,
          width: size.width,
          height: size.height,
          viewportWidth: vp.width,
          viewportHeight: vp.height,
        });
        return { x: pos.x, y: pos.y, width: size.width, height: size.height };
      });
    },
    [inline, maxWidth, minWidth],
  );

  const handlePointerDownFrame = (e) => {
    if (inline) return;
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    if (
      e.target instanceof Element &&
      e.target.closest('.bb-floating-portrait__close, .bb-corner-resize-handle')
    ) {
      return;
    }

    e.preventDefault();
    e.stopPropagation();

    const frameEl = frameRef.current;
    if (!frameEl) return;

    const pointerId = e.pointerId;
    const startClientX = e.clientX;
    const startClientY = e.clientY;
    const originX = boxRef.current.x;
    const originY = boxRef.current.y;

    try {
      frameEl.setPointerCapture(pointerId);
    } catch {
      // ignore synthetic events
    }

    setDragging(true);
    document.body.classList.add('bb-floating-portrait-dragging');

    const onPointerMove = (moveEvt) => {
      if (moveEvt.pointerId !== pointerId) return;
      moveEvt.preventDefault();
      const dx = moveEvt.clientX - startClientX;
      const dy = moveEvt.clientY - startClientY;
      const vp = getViewportSize();
      const cur = boxRef.current;
      const clamped = clampFloatingPortraitPosition({
        x: originX + dx,
        y: originY + dy,
        width: cur.width,
        height: cur.height,
        viewportWidth: vp.width,
        viewportHeight: vp.height,
      });
      setBox((prev) =>
        prev.x === clamped.x && prev.y === clamped.y
          ? prev
          : { ...prev, x: clamped.x, y: clamped.y },
      );
    };

    const onPointerUp = (upEvt) => {
      if (upEvt.pointerId !== pointerId) return;
      frameEl.removeEventListener('pointermove', onPointerMove);
      frameEl.removeEventListener('pointerup', onPointerUp);
      frameEl.removeEventListener('pointercancel', onPointerUp);
      try {
        if (frameEl.hasPointerCapture?.(pointerId)) {
          frameEl.releasePointerCapture(pointerId);
        }
      } catch {
        // ignore
      }
      setDragging(false);
      document.body.classList.remove('bb-floating-portrait-dragging');
    };

    frameEl.addEventListener('pointermove', onPointerMove);
    frameEl.addEventListener('pointerup', onPointerUp);
    frameEl.addEventListener('pointercancel', onPointerUp);
  };

  const handleResizeStart = useCallback(() => {
    resizeOriginRef.current = { ...boxRef.current };
  }, []);

  const makeCornerResizeHandler = useCallback(
    (corner) => (nextSize) => {
      if (inline) {
        setBox((prev) => ({
          ...prev,
          width: nextSize.width,
          height: nextSize.height,
        }));
        return;
      }
      const vp = getViewportSize();
      const origin = resizeOriginRef.current || boxRef.current;
      const nextBox = applyAnchoredCornerResize({
        corner,
        origin,
        nextSize,
        viewportWidth: vp.width,
        viewportHeight: vp.height,
      });
      setBox(nextBox);
    },
    [inline],
  );

  const handleResetSize = useCallback(() => {
    const vp = getViewportSize();
    const size = computeProportionalPortraitSize(defaultWidth, bounds);
    if (inline) {
      setBox((prev) => ({ ...prev, width: size.width, height: size.height }));
      return;
    }
    const clamped = clampFloatingPortraitPosition({
      x: boxRef.current.x,
      y: boxRef.current.y,
      width: size.width,
      height: size.height,
      viewportWidth: vp.width,
      viewportHeight: vp.height,
    });
    setBox({ x: clamped.x, y: clamped.y, width: size.width, height: size.height });
  }, [bounds, defaultWidth, inline]);

  if (!open) return null;

  const cardNode = (
    <div
      role="region"
      aria-label={`${alt} floating portrait`}
      className={[
        'bb-floating-portrait',
        inline ? 'bb-floating-portrait--inline' : '',
        dragging ? 'is-dragging' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      style={{
        '--bb-portrait-short-side': `${Math.min(box.width, box.height)}px`,
        width: `${box.width}px`,
        height: `${box.height}px`,
        transform: inline ? undefined : `translate3d(${box.x}px, ${box.y}px, 0)`,
      }}
      onClick={(e) => e.stopPropagation()}
    >
      <div
        ref={frameRef}
        className="bb-floating-portrait__frame"
        onPointerDown={handlePointerDownFrame}
      >
        <SafeImage portrait
          src={src}
          alt={alt}
          draggable={false}
          onLoad={handleImageLoad}
          className="bb-floating-portrait__img"
          fallback={<div className="bb-floating-portrait__fallback">{fallbackText}</div>}
        />

        {onClose && (
          <Tooltip content="Close portrait">
            <button
              type="button"
              className="bb-floating-portrait__close"
              aria-label="Close floating portrait"
              onClick={(e) => {
                e.stopPropagation();
                onClose();
              }}
            >
              <Icon name="close" size={15} />
            </button>
          </Tooltip>
        )}

        {!inline && (
          <CornerResizeHandle
            corner="bottom-left"
            width={box.width}
            height={box.height}
            minWidth={bounds.minWidth}
            maxWidth={bounds.maxWidth}
            minHeight={bounds.minHeight}
            maxHeight={bounds.maxHeight}
            aspectRatio={bounds.aspectRatio}
            onResizeStart={handleResizeStart}
            onResize={makeCornerResizeHandler('bottom-left')}
            onReset={handleResetSize}
            ariaLabel="Resize portrait from bottom-left corner"
          />
        )}

        <CornerResizeHandle
          corner="bottom-right"
          width={box.width}
          height={box.height}
          minWidth={bounds.minWidth}
          maxWidth={bounds.maxWidth}
          minHeight={bounds.minHeight}
          maxHeight={bounds.maxHeight}
          aspectRatio={bounds.aspectRatio}
          onResizeStart={handleResizeStart}
          onResize={makeCornerResizeHandler('bottom-right')}
          onReset={handleResetSize}
          ariaLabel="Resize portrait from bottom-right corner"
        />
      </div>
    </div>
  );

  if (inline || typeof document === 'undefined') {
    return cardNode;
  }

  return createPortal(cardNode, document.body);
}

