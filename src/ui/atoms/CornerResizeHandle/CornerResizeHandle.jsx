import React, { useState, useRef, useLayoutEffect } from 'react';
import { createPortal } from 'react-dom';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import {
  computeCornerResizedBox,
  normalizeResizeCorner,
} from './cornerResizeMath.js';
import './CornerResizeHandle.css';

/**
 * CornerResizeHandle — Reusable M3 corner drag grip atom for floating frames,
 * minimaps, and inspector cards.
 *
 * - Dragging smoothly resizes `{ width, height }` via PointerCapture (mouse, trackpad, touch).
 * - Shows a crisp M3 floating monospace pixel readout while actively dragging.
 * - Double-clicking resets to default dimensions (`onReset`).
 */
export function CornerResizeHandle({
  corner = 'top-left',
  width = 204,
  height = 120,
  minWidth = 160,
  maxWidth = 560,
  minHeight = 78,
  maxHeight = 420,
  aspectRatio = null,
  onResizeStart,
  onResize,
  onResizeEnd,
  onReset,
  showReadout = true,
  formatReadout = null,
  title = 'Drag corner to resize • Double-click to reset size',
  ariaLabel = 'Resize panel',
  disabled = false,
  className = '',
}) {
  const resolvedCorner = normalizeResizeCorner(corner);
  const handleRef = useRef(null);
  const tooltipRef = useRef(null);

  const [dragging, setDragging] = useState(false);
  const [readout, setReadout] = useState(null);

  const latestRef = useRef(null);
  latestRef.current = {
    corner: resolvedCorner,
    width,
    height,
    minWidth,
    maxWidth,
    minHeight,
    maxHeight,
    aspectRatio,
    onResizeStart,
    onResize,
    onResizeEnd,
    onReset,
    showReadout,
  };

  useLayoutEffect(() => {
    if (!readout || !tooltipRef.current) return;
    const el = tooltipRef.current;
    const rect = el.getBoundingClientRect();
    let left = readout.x + 14;
    let top = readout.y - 34;
    if (left + rect.width > window.innerWidth - 8) {
      left = readout.x - rect.width - 14;
    }
    if (left < 8) left = 8;
    if (top < 8) top = readout.y + 18;
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
  }, [readout]);

  const handlePointerDown = (e) => {
    if (disabled || (e.pointerType === 'mouse' && e.button !== 0)) return;
    e.preventDefault();
    e.stopPropagation();

    const handleEl = handleRef.current;
    if (!handleEl) return;

    const pointerId = e.pointerId;
    const startX = e.clientX;
    const startY = e.clientY;
    const { width: initialW, height: initialH } = latestRef.current;

    let lastSize = { width: initialW, height: initialH };
    let hasMoved = false;

    try {
      handleEl.setPointerCapture(pointerId);
    } catch {
      // Synthetic events in tests may omit pointer capture
    }

    setDragging(true);
    document.body.classList.add('bb-corner-resize-dragging');
    latestRef.current.onResizeStart?.({
      corner: latestRef.current.corner,
      width: initialW,
      height: initialH,
    });

    const onPointerMove = (moveEvt) => {
      if (moveEvt.pointerId !== pointerId) return;
      moveEvt.preventDefault();
      moveEvt.stopPropagation();

      const dx = moveEvt.clientX - startX;
      const dy = moveEvt.clientY - startY;
      if (!hasMoved && Math.hypot(dx, dy) < 2) return;
      hasMoved = true;

      const cur = latestRef.current;
      const next = computeCornerResizedBox({
        corner: cur.corner,
        startWidth: initialW,
        startHeight: initialH,
        deltaX: dx,
        deltaY: dy,
        minWidth: cur.minWidth,
        maxWidth: cur.maxWidth,
        minHeight: cur.minHeight,
        maxHeight: cur.maxHeight,
        aspectRatio: cur.aspectRatio,
      });

      lastSize = next;
      cur.onResize?.(next);

      if (cur.showReadout) {
        setReadout({
          x: moveEvt.clientX,
          y: moveEvt.clientY,
          width: next.width,
          height: next.height,
        });
      }
    };

    const onPointerUp = (upEvt) => {
      if (upEvt.pointerId !== pointerId) return;
      upEvt.stopPropagation();

      handleEl.removeEventListener('pointermove', onPointerMove);
      handleEl.removeEventListener('pointerup', onPointerUp);
      handleEl.removeEventListener('pointercancel', onPointerUp);

      try {
        if (handleEl.hasPointerCapture?.(pointerId)) {
          handleEl.releasePointerCapture(pointerId);
        }
      } catch {
        // ignore
      }

      setDragging(false);
      setReadout(null);
      document.body.classList.remove('bb-corner-resize-dragging');

      if (hasMoved) {
        latestRef.current.onResizeEnd?.(lastSize);
      }
    };

    handleEl.addEventListener('pointermove', onPointerMove);
    handleEl.addEventListener('pointerup', onPointerUp);
    handleEl.addEventListener('pointercancel', onPointerUp);
  };

  const handleDoubleClick = (e) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    setReadout(null);
    latestRef.current.onReset?.();
  };

  const handleKeyDown = (e) => {
    if (disabled) return;
    const step = e.shiftKey ? 24 : 12;
    let dw = 0;
    let dh = 0;
    if (e.key === 'ArrowLeft') {
      dw = resolvedCorner.endsWith('left') ? step : -step;
    } else if (e.key === 'ArrowRight') {
      dw = resolvedCorner.endsWith('left') ? -step : step;
    } else if (e.key === 'ArrowUp') {
      dh = resolvedCorner.startsWith('top') ? step : -step;
    } else if (e.key === 'ArrowDown') {
      dh = resolvedCorner.startsWith('top') ? -step : step;
    } else if (e.key === 'Home' || e.key === 'Backspace') {
      e.preventDefault();
      e.stopPropagation();
      latestRef.current.onReset?.();
      return;
    } else {
      return;
    }

    e.preventDefault();
    e.stopPropagation();
    const cur = latestRef.current;
    const next = computeCornerResizedBox({
      corner: 'bottom-right',
      startWidth: cur.width,
      startHeight: cur.height,
      deltaX: dw,
      deltaY: dh,
      minWidth: cur.minWidth,
      maxWidth: cur.maxWidth,
      minHeight: cur.minHeight,
      maxHeight: cur.maxHeight,
      aspectRatio: cur.aspectRatio,
    });
    cur.onResize?.(next);
    cur.onResizeEnd?.(next);
  };

  if (disabled) return null;

  const readoutLabel = readout
    ? typeof formatReadout === 'function'
      ? formatReadout(readout)
      : `${Math.round(readout.width)} × ${Math.round(readout.height)} px`
    : '';

  return (
    <>
      <Tooltip content={title} disabled={dragging}>
        <div
          ref={handleRef}
          role="slider"
          tabIndex={0}
          aria-label={ariaLabel}
          aria-valuenow={Math.round(width)}
          aria-valuemin={Math.round(minWidth)}
          aria-valuemax={Math.round(Math.max(minWidth, maxWidth))}
          className={[
            'bb-corner-resize-handle',
            `bb-corner-resize-handle--${resolvedCorner}`,
            dragging ? 'is-dragging' : '',
            className,
          ]
            .filter(Boolean)
            .join(' ')}
          onPointerDown={handlePointerDown}
          onClick={(e) => e.stopPropagation()}
          onDoubleClick={handleDoubleClick}
          onKeyDown={handleKeyDown}
        >
          <svg
            viewBox="0 0 12 12"
            width="11"
            height="11"
            aria-hidden="true"
            className="bb-corner-resize-handle__grip"
          >
            <path
              d="M2.5 8.5V3.5C2.5 2.95 2.95 2.5 3.5 2.5H8.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.65"
              strokeLinecap="round"
            />
            <path
              d="M5.75 8.5V5.75H8.5"
              fill="none"
              stroke="currentColor"
              strokeWidth="1.35"
              strokeLinecap="round"
              strokeLinejoin="round"
              opacity="0.72"
            />
          </svg>
        </div>
      </Tooltip>

      {readout &&
        showReadout &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={tooltipRef}
            className="bb-corner-resize-readout"
            aria-hidden="true"
            style={{ left: readout.x + 14, top: readout.y - 34 }}
          >
            {readoutLabel}
          </div>,
          document.body,
        )}
    </>
  );
}
