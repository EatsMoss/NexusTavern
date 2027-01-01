import React, { useCallback, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { useViewport } from '@core/hooks/useViewport.js';
import { EditorModal } from '@ui/index.js';
import { MediaGalleryStudio } from './MediaGalleryStudio.jsx';

const HEIGHT_STORAGE_KEY = 'bb_media_gallery_modal_height_v1';
const MIN_MODAL_HEIGHT = 420;

function loadStoredHeight() {
  try {
    const raw = window.localStorage.getItem(HEIGHT_STORAGE_KEY);
    if (!raw) return null;
    const num = Number(raw);
    return Number.isFinite(num) && num >= MIN_MODAL_HEIGHT ? Math.round(num) : null;
  } catch {
    return null;
  }
}

function saveStoredHeight(height) {
  try {
    if (height === null) window.localStorage.removeItem(HEIGHT_STORAGE_KEY);
    else window.localStorage.setItem(HEIGHT_STORAGE_KEY, String(Math.round(height)));
  } catch {
    // ignore storage errors
  }
}

export function MediaGalleryModal({
  open = false,
  onClose,
  scenarioFolder = '',
  onAttachFiles,
  onNotifyToast,
}) {
  const { isMobile } = useViewport();
  const rootRef = useRef(null);
  const [heightReadout, setHeightReadout] = useState(null);
  const [resizingHeight, setResizingHeight] = useState(false);

  const attachRoot = useCallback((node) => {
    rootRef.current = node;
    const frame = node?.closest('.bb-modal-frame');
    if (!frame) return;
    const saved = loadStoredHeight();
    if (saved !== null) {
      frame.style.setProperty(
        '--bb-media-modal-height',
        `min(${saved}px, calc(var(--bb-visual-viewport-height, 100dvh) - 24px))`,
      );
    } else {
      frame.style.removeProperty('--bb-media-modal-height');
    }
  }, []);

  const resetHeight = useCallback(() => {
    const frame = rootRef.current?.closest('.bb-modal-frame');
    if (frame) frame.style.removeProperty('--bb-media-modal-height');
    saveStoredHeight(null);
  }, []);

  const startHeightResize = useCallback((edge, e) => {
    if (e.pointerType === 'mouse' && e.button !== 0) return;
    const frame = rootRef.current?.closest('.bb-modal-frame');
    if (!frame) return;

    e.preventDefault();
    e.stopPropagation();

    const handleEl = e.currentTarget;
    const pointerId = e.pointerId;
    const startY = e.clientY;
    const startHeight = frame.offsetHeight || 720;
    const maxHeight = Math.max(MIN_MODAL_HEIGHT, window.innerHeight - 24);
    let currentHeight = startHeight;

    try {
      handleEl.setPointerCapture(pointerId);
    } catch {
      // ignore synthetic events
    }

    setResizingHeight(true);
    document.body.style.userSelect = 'none';
    document.body.style.cursor = 'ns-resize';

    const onMove = (moveEvt) => {
      if (moveEvt.pointerId !== pointerId) return;
      moveEvt.preventDefault();
      // Modal is centered vertically, so dragging either edge changes total height by 2 * delta
      const dy = moveEvt.clientY - startY;
      const signedDelta = edge === 'bottom' ? dy * 2 : -dy * 2;
      currentHeight = Math.round(
        Math.max(MIN_MODAL_HEIGHT, Math.min(maxHeight, startHeight + signedDelta)),
      );
      frame.style.setProperty(
        '--bb-media-modal-height',
        `min(${currentHeight}px, calc(var(--bb-visual-viewport-height, 100dvh) - 24px))`,
      );
      setHeightReadout({
        x: moveEvt.clientX,
        y: moveEvt.clientY,
        height: currentHeight,
        width: frame.offsetWidth || 0,
      });
    };

    const onEnd = (endEvt) => {
      if (endEvt.pointerId !== pointerId) return;
      handleEl.removeEventListener('pointermove', onMove);
      handleEl.removeEventListener('pointerup', onEnd);
      handleEl.removeEventListener('pointercancel', onEnd);
      try {
        if (handleEl.hasPointerCapture?.(pointerId)) {
          handleEl.releasePointerCapture(pointerId);
        }
      } catch {
        // ignore
      }
      setResizingHeight(false);
      setHeightReadout(null);
      document.body.style.userSelect = '';
      document.body.style.cursor = '';
      saveStoredHeight(currentHeight);
    };

    handleEl.addEventListener('pointermove', onMove);
    handleEl.addEventListener('pointerup', onEnd);
    handleEl.addEventListener('pointercancel', onEnd);
  }, []);

  return (
    <EditorModal
      open={open}
      onClose={onClose}
      title="Media Gallery"
      widthStorageKey="media-gallery"
      className="bb-media-gallery-modal"
    >
      <div ref={attachRoot} className="bb-media-modal-shell">
        {!isMobile && (
          <>
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label="Resize gallery height from top edge"
              title="Drag to resize height • Double-click to reset"
              className={`bb-media-height-curtain is-top${resizingHeight ? ' is-active' : ''}`}
              onPointerDown={(e) => startHeightResize('top', e)}
              onDoubleClick={resetHeight}
            />
            <div
              role="separator"
              aria-orientation="horizontal"
              aria-label="Resize gallery height from bottom edge"
              title="Drag to resize height • Double-click to reset"
              className={`bb-media-height-curtain is-bottom${resizingHeight ? ' is-active' : ''}`}
              onPointerDown={(e) => startHeightResize('bottom', e)}
              onDoubleClick={resetHeight}
            />
          </>
        )}

        <MediaGalleryStudio
          active={open}
          scenarioFolder={scenarioFolder}
          onAttachFiles={onAttachFiles}
          onNotifyToast={onNotifyToast}
          onClose={onClose}
        />

        {heightReadout &&
          typeof document !== 'undefined' &&
          createPortal(
            <div
              className="bb-media-resize-readout"
              style={{
                left: Math.min(window.innerWidth - 120, Math.max(12, heightReadout.x + 14)),
                top: Math.max(12, heightReadout.y - 34),
              }}
            >
              {heightReadout.width} × {heightReadout.height}
            </div>,
            document.body,
          )}
      </div>
    </EditorModal>
  );
}
