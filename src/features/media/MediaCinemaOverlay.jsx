import React, { useState, useEffect, useCallback, useRef } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '@ui/index.js';
import { formatMediaBytes } from '@core/media/mediaModel.js';

export function MediaCinemaOverlay({
  open = false,
  items = [],
  activeIndex = 0,
  onClose,
  onChangeIndex,
  onAttach,
  onDelete,
  canAttach = true,
}) {
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const panningRef = useRef(false);
  const panStartRef = useRef({ x: 0, y: 0 });
  const panRef = useRef(pan);
  panRef.current = pan;

  const count = items.length;
  const safeIndex = count > 0 ? ((activeIndex % count) + count) % count : 0;
  const item = open && count > 0 ? items[safeIndex] : null;

  const resetTransform = useCallback(() => {
    setZoom(1);
    setPan({ x: 0, y: 0 });
  }, []);

  useEffect(() => {
    resetTransform();
  }, [safeIndex, open, resetTransform]);

  const handlePrev = useCallback(() => {
    if (count <= 1) return;
    onChangeIndex?.((safeIndex - 1 + count) % count);
  }, [count, safeIndex, onChangeIndex]);

  const handleNext = useCallback(() => {
    if (count <= 1) return;
    onChangeIndex?.((safeIndex + 1) % count);
  }, [count, safeIndex, onChangeIndex]);

  useEffect(() => {
    if (!open) return undefined;
    const onKeyDown = (e) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        e.stopPropagation();
        onClose?.();
      } else if (e.key === 'ArrowLeft') {
        e.preventDefault();
        e.stopPropagation();
        handlePrev();
      } else if (e.key === 'ArrowRight') {
        e.preventDefault();
        e.stopPropagation();
        handleNext();
      }
    };
    window.addEventListener('keydown', onKeyDown, true);
    return () => window.removeEventListener('keydown', onKeyDown, true);
  }, [open, onClose, handlePrev, handleNext]);

  useEffect(() => {
    if (!open) return undefined;
    const onMouseMove = (e) => {
      if (!panningRef.current) return;
      setPan({
        x: e.clientX - panStartRef.current.x,
        y: e.clientY - panStartRef.current.y,
      });
    };
    const onMouseUp = () => {
      panningRef.current = false;
    };
    window.addEventListener('mousemove', onMouseMove);
    window.addEventListener('mouseup', onMouseUp);
    return () => {
      window.removeEventListener('mousemove', onMouseMove);
      window.removeEventListener('mouseup', onMouseUp);
    };
  }, [open]);

  if (!open || !item || typeof document === 'undefined') return null;

  const handleWheel = (e) => {
    e.preventDefault();
    const delta = e.deltaY < 0 ? 0.2 : -0.2;
    setZoom((prev) => {
      const next = Math.min(6, Math.max(0.5, Number((prev + delta).toFixed(2))));
      if (next <= 1) setPan({ x: 0, y: 0 });
      return next;
    });
  };

  const handleMouseDown = (e) => {
    if (e.button !== 0 || zoom <= 1) return;
    e.preventDefault();
    panningRef.current = true;
    panStartRef.current = {
      x: e.clientX - panRef.current.x,
      y: e.clientY - panRef.current.y,
    };
  };

  const handleDownload = () => {
    const a = document.createElement('a');
    a.href = item.url;
    a.download = item.name;
    a.rel = 'noopener noreferrer';
    a.referrerPolicy = 'no-referrer';
    document.body.appendChild(a);
    a.click();
    document.body.removeChild(a);
  };

  const sizeLabel = formatMediaBytes(item.size);
  const transformStyle = {
    transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
  };

  return createPortal(
    <div
      className="bb-mstudio-cinema is-open"
      role="dialog"
      aria-modal="true"
      aria-label={item.name}
    >
      <div
        className="bb-mstudio-cinema-stage"
        onWheel={handleWheel}
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose?.();
        }}
      >
        {count > 1 && (
          <button
            type="button"
            className="bb-mstudio-cinema-arrow is-prev"
            title="Previous (←)"
            aria-label="Previous media"
            onClick={(e) => {
              e.stopPropagation();
              handlePrev();
            }}
          >
            <Icon name="chevronLeft" size={22} />
          </button>
        )}

        <div
          className={`bb-mstudio-cinema-holder${zoom > 1 ? ' is-pannable' : ''}`}
          onMouseDown={handleMouseDown}
          onClick={(e) => {
            if (e.target === e.currentTarget) onClose?.();
          }}
        >
          {item.isVideo ? (
            <video
              key={item.url}
              src={item.url}
              controls
              autoPlay
              loop
              playsInline
              className="bb-mstudio-cinema-media"
              style={transformStyle}
            />
          ) : (
            <img
              key={item.url}
              src={item.url}
              alt={item.name}
              referrerPolicy="no-referrer"
              draggable={false}
              className="bb-mstudio-cinema-media"
              style={transformStyle}
            />
          )}
        </div>

        {count > 1 && (
          <button
            type="button"
            className="bb-mstudio-cinema-arrow is-next"
            title="Next (→)"
            aria-label="Next media"
            onClick={(e) => {
              e.stopPropagation();
              handleNext();
            }}
          >
            <Icon name="chevronRight" size={22} />
          </button>
        )}
      </div>

      <div className="bb-mstudio-cinema-hud" onClick={(e) => e.stopPropagation()}>
        <div className="bb-mstudio-cinema-meta">
          <span className="bb-mstudio-cinema-counter">
            {safeIndex + 1} / {count}
          </span>
          <span className="bb-mstudio-cinema-name" title={item.name}>
            {item.name}
          </span>
          {sizeLabel && <span className="bb-mstudio-cinema-size">{sizeLabel}</span>}
        </div>
        <div className="bb-mstudio-cinema-dock">
          <button
            type="button"
            className="bb-mstudio-icon-pill"
            title="Reset Zoom"
            onClick={resetTransform}
          >
            {Math.round(zoom * 100)}%
          </button>
          {canAttach && (
            <button
              type="button"
              className="bb-mstudio-icon-pill"
              title="Attach to Chat"
              onClick={() => onAttach?.([item])}
            >
              <Icon name="paperclip" size={14} />
              <span>Attach</span>
            </button>
          )}
          <button
            type="button"
            className="bb-mstudio-icon-pill"
            title="Download"
            aria-label="Download"
            onClick={handleDownload}
          >
            <Icon name="download" size={14} />
          </button>
          <button
            type="button"
            className="bb-mstudio-icon-pill is-danger"
            title="Delete"
            aria-label="Delete"
            onClick={() => onDelete?.([item])}
          >
            <Icon name="trash" size={14} />
          </button>
          <button
            type="button"
            className="bb-mstudio-icon-pill"
            title="Close (Esc)"
            aria-label="Close fullscreen"
            onClick={onClose}
          >
            <Icon name="close" size={15} />
          </button>
        </div>
      </div>
    </div>,
    document.body,
  );
}
