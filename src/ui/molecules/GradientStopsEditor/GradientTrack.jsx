import React, { useRef, useState } from 'react';
import { hexToRgba } from '@core/customization/paletteEngine.js';

export function GradientTrack({
  stops = [],
  sortedStops = [],
  activeStopId = '',
  previewCss = '',
  fallbackColor = '#111115',
  disabled = false,
  onSelectStop,
  onAddStopAtPosition,
  onMoveStop,
}) {
  const trackRef = useRef(null);
  const [draggingStopId, setDraggingStopId] = useState(null);

  const computeTrackPercent = (clientX) => {
    const el = trackRef.current;
    if (!el) return 50;
    const rect = el.getBoundingClientRect();
    if (rect.width <= 0) return 50;
    const pct = ((clientX - rect.left) / rect.width) * 100;
    return Math.max(0, Math.min(100, Number(pct.toFixed(1))));
  };

  const handleTrackClick = (e) => {
    if (disabled || e.target !== e.currentTarget) return;
    const clickPos = computeTrackPercent(e.clientX);
    if (stops.length < 6) {
      onAddStopAtPosition?.(clickPos);
    } else if (activeStopId) {
      onMoveStop?.(activeStopId, clickPos);
    }
  };

  const handlePointerDown = (e, stop) => {
    if (disabled || (e.button !== undefined && e.button !== 0)) return;
    e.stopPropagation();
    e.currentTarget.setPointerCapture?.(e.pointerId);
    onSelectStop?.(stop.id);
    setDraggingStopId(stop.id);
  };

  const handlePointerMove = (e, stop) => {
    if (draggingStopId !== stop.id || disabled) return;
    onMoveStop?.(stop.id, computeTrackPercent(e.clientX));
  };

  const handlePointerEnd = (e, stop) => {
    if (draggingStopId === stop.id) {
      e.currentTarget.releasePointerCapture?.(e.pointerId);
      setDraggingStopId(null);
    }
  };

  const handleKeyDown = (e, stop) => {
    if (disabled) return;
    const step = e.shiftKey ? 5 : 1;
    if (e.key === 'ArrowLeft') {
      e.preventDefault();
      onMoveStop?.(stop.id, Math.max(0, stop.position - step));
    } else if (e.key === 'ArrowRight') {
      e.preventDefault();
      onMoveStop?.(stop.id, Math.min(100, stop.position + step));
    } else if (e.key === 'Home') {
      e.preventDefault();
      onMoveStop?.(stop.id, 0);
    } else if (e.key === 'End') {
      e.preventDefault();
      onMoveStop?.(stop.id, 100);
    }
  };

  return (
    <div className="bb-grad-editor__track-wrap">
      <div
        ref={trackRef}
        className="bb-grad-editor__track"
        onClick={handleTrackClick}
        title={
          stops.length < 6
            ? 'Drag handles to reposition, or click empty bar space to add a color stop'
            : 'Drag handles to reposition stops along the gradient'
        }
      >
        <div className="bb-grad-editor__track-fill" style={{ backgroundImage: previewCss }} />
      </div>

      {sortedStops.map((stop, orderIdx) => {
        const isSelected = stop.id === activeStopId;
        const isDragging = stop.id === draggingStopId;
        const swatchRgba = hexToRgba(stop.color || fallbackColor, stop.opacity / 100);
        return (
          <button
            key={stop.id}
            type="button"
            role="slider"
            aria-label={`Gradient color stop ${orderIdx + 1}`}
            aria-valuemin={0}
            aria-valuemax={100}
            aria-valuenow={Math.round(stop.position)}
            disabled={disabled}
            className={[
              'bb-grad-editor__handle',
              isSelected ? 'is-active' : '',
              isDragging ? 'is-dragging' : '',
            ]
              .filter(Boolean)
              .join(' ')}
            style={{ left: `calc(11px + (100% - 22px) * ${stop.position / 100})` }}
            onPointerDown={(e) => handlePointerDown(e, stop)}
            onPointerMove={(e) => handlePointerMove(e, stop)}
            onPointerUp={(e) => handlePointerEnd(e, stop)}
            onPointerCancel={(e) => handlePointerEnd(e, stop)}
            onKeyDown={(e) => handleKeyDown(e, stop)}
          >
            <span
              className="bb-grad-editor__handle-swatch"
              style={{ backgroundColor: swatchRgba }}
            />
          </button>
        );
      })}
    </div>
  );
}
