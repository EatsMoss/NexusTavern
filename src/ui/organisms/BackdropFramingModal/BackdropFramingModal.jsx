import React, { useState, useEffect, useRef, useCallback } from 'react';
import {
  normalizeWheelDeltas,
  computeSmoothWheelZoom,
} from '@core/hooks/wheelGestureMath.js';
import {
  DEFAULT_BACKDROP_FRAMING,
  isDefaultBackdropFraming,
  normalizeBackdropFraming,
} from '@core/customization/stageBackdropMath.js';
import { Badge } from '@ui/atoms/Badge/Badge.jsx';
import { Button } from '@ui/atoms/Button/Button.jsx';
import { Switch } from '@ui/atoms/Switch/Switch.jsx';
import { StageBackdrop } from '@ui/atoms/StageBackdrop/StageBackdrop.jsx';
import { Slider } from '@ui/molecules/Slider/Slider.jsx';
import { Modal } from '@ui/organisms/Modal/Modal.jsx';
import './BackdropFramingModal.css';

function clamp(val, min, max) {
  return Math.max(min, Math.min(max, val));
}

/**
 * M3 Non-Destructive Backdrop Framing & Re-Framing Modal (`src/ui/organisms/BackdropFramingModal`).
 * Preserves 100% of original image & multi-frame GIF quality while letting the user
 * drag the image directly and zoom smoothly (mouse wheel, precision touchpad, 2-finger pinch, or slider).
 */
export function BackdropFramingModal({
  open = false,
  title = 'Frame Background',
  imageSrc = '',
  imageTitle = '',
  isGif = false,
  gifAnimated = true,
  initialFraming = DEFAULT_BACKDROP_FRAMING,
  previewEffects = null,
  onCancel,
  onApply,
}) {
  const stageRef = useRef(null);
  const pointersRef = useRef(new Map());
  const dragStartRef = useRef(null);
  const pinchStartRef = useRef(null);

  const [draft, setDraft] = useState(() => normalizeBackdropFraming(initialFraming));
  const [isDragging, setIsDragging] = useState(false);
  const [showEffects, setShowEffects] = useState(false);
  const draftRef = useRef(draft);
  draftRef.current = draft;

  useEffect(() => {
    if (!open) {
      setIsDragging(false);
      pointersRef.current.clear();
      return;
    }
    setDraft(normalizeBackdropFraming(initialFraming));
  }, [open, initialFraming, imageSrc]);

  const isAtDefault = isDefaultBackdropFraming(draft);

  const handleReset = useCallback(() => {
    setDraft({ ...DEFAULT_BACKDROP_FRAMING });
  }, []);

  useEffect(() => {
    const el = stageRef.current;
    if (!open || !el) return undefined;

    const onWheel = (e) => {
      e.preventDefault();
      const { dy } = normalizeWheelDeltas(e);
      const nextZoom = computeSmoothWheelZoom({
        currentZoom: draftRef.current.zoom,
        dy,
        ctrlKey: e.ctrlKey,
        minZoom: 1,
        maxZoom: 4,
      });
      setDraft((prev) => normalizeBackdropFraming({ ...prev, zoom: nextZoom }));
    };

    el.addEventListener('wheel', onWheel, { passive: false });
    return () => el.removeEventListener('wheel', onWheel);
  }, [open]);

  const handlePointerDown = (e) => {
    if (e.button !== undefined && e.button !== 0) return;
    const el = stageRef.current;
    if (!el) return;
    el.setPointerCapture?.(e.pointerId);
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      pinchStartRef.current = { dist, zoom: draftRef.current.zoom };
      setIsDragging(true);
      return;
    }

    dragStartRef.current = {
      pointerId: e.pointerId,
      startX: e.clientX,
      startY: e.clientY,
      basePosX: draftRef.current.posX,
      basePosY: draftRef.current.posY,
    };
    setIsDragging(true);
  };

  const handlePointerMove = (e) => {
    if (!pointersRef.current.has(e.pointerId)) return;
    pointersRef.current.set(e.pointerId, { x: e.clientX, y: e.clientY });

    if (pointersRef.current.size === 2 && pinchStartRef.current) {
      const pts = Array.from(pointersRef.current.values());
      const dist = Math.hypot(pts[1].x - pts[0].x, pts[1].y - pts[0].y) || 1;
      const nextZoom = clamp((pinchStartRef.current.zoom * dist) / pinchStartRef.current.dist, 1, 4);
      setDraft((prev) => normalizeBackdropFraming({ ...prev, zoom: nextZoom }));
      return;
    }

    const drag = dragStartRef.current;
    if (!drag || drag.pointerId !== e.pointerId) return;
    const rect = stageRef.current?.getBoundingClientRect();
    if (!rect || rect.width < 8 || rect.height < 8) return;

    const sensitivity = 100 / Math.max(1, draftRef.current.zoom * 0.85);
    const dxPct = ((e.clientX - drag.startX) / rect.width) * sensitivity;
    const dyPct = ((e.clientY - drag.startY) / rect.height) * sensitivity;

    setDraft((prev) =>
      normalizeBackdropFraming({
        ...prev,
        posX: clamp(drag.basePosX - dxPct, 0, 100),
        posY: clamp(drag.basePosY - dyPct, 0, 100),
      }),
    );
  };

  const handlePointerEnd = (e) => {
    pointersRef.current.delete(e.pointerId);
    if (pointersRef.current.size < 2) pinchStartRef.current = null;
    if (dragStartRef.current?.pointerId === e.pointerId) dragStartRef.current = null;
    if (pointersRef.current.size === 0) setIsDragging(false);
  };

  const activeEffects = showEffects && previewEffects ? previewEffects : null;

  return (
    <Modal
      open={open}
      onClose={onCancel}
      title={title}
      subtitle={
        imageTitle
          ? `${imageTitle} · Non-destructive stage framing`
          : 'Non-destructive stage framing (original file & GIF animation preserved)'
      }
      icon="crop"
      className="bb-bg-framing-modal"
      bodyClassName="bb-bg-framing-modal__body"
      footer={
        <div className="bb-bg-framing-footer">
          <div className="bb-bg-framing-footer__meta">
            {isGif && (
              <Badge variant="primary" size="sm" mono>
                GIF
              </Badge>
            )}
            <span>{draft.zoom.toFixed(2)}×</span>
            {previewEffects && (
              <Switch
                size="sm"
                checked={showEffects}
                onChange={setShowEffects}
                label="Preview effects"
              />
            )}
          </div>
          <div className="bb-bg-framing-footer__actions">
            <Button variant="b2" onClick={onCancel}>
              Cancel
            </Button>
            <Button
              variant="b1"
              emphasis="filled"
              icon="check"
              onClick={() => onApply?.(normalizeBackdropFraming(draft))}
            >
              Apply Framing
            </Button>
          </div>
        </div>
      }
    >
      <div
        ref={stageRef}
        className={`bb-bg-framing-stage ${isDragging ? 'is-dragging' : ''}`.trim()}
        onPointerDown={handlePointerDown}
        onPointerMove={handlePointerMove}
        onPointerUp={handlePointerEnd}
        onPointerCancel={handlePointerEnd}
        onDoubleClick={handleReset}
      >
        <StageBackdrop
          mode="image"
          src={imageSrc}
          posX={draft.posX}
          posY={draft.posY}
          zoom={draft.zoom}
          isGif={isGif}
          gifAnimated={gifAnimated}
          blurPx={activeEffects ? activeEffects.blurPx : 0}
          overlayColor={activeEffects ? activeEffects.overlayColor : undefined}
          overlayOpacity={activeEffects ? activeEffects.overlayOpacity : 0}
          overlayBlendMode={activeEffects ? activeEffects.overlayBlendMode : 'normal'}
          gradientCss={activeEffects ? activeEffects.gradientCss : 'none'}
          gradientOpacity={activeEffects ? activeEffects.gradientOpacity : 0}
          gradientBlendMode={activeEffects ? activeEffects.gradientBlendMode : 'normal'}
          dimOpacity={activeEffects ? activeEffects.dimOpacity : 0}
          className="bb-bg-framing-stage__backdrop"
        />

        <div className="bb-bg-framing-stage__grid" aria-hidden="true" />
        <div className="bb-bg-framing-stage__hint" aria-hidden="true">
          Drag to reposition · Scroll to zoom
        </div>
      </div>

      <div className="bb-bg-framing-zoom-bar">
        <span className="bb-bg-framing-zoom-bar__label">Zoom</span>
        <Slider
          variant="inline"
          ariaLabel="Backdrop zoom"
          value={draft.zoom}
          min={1}
          max={4}
          step={0.01}
          defaultValue={1}
          unit="×"
          onChange={(zoom) => setDraft((prev) => normalizeBackdropFraming({ ...prev, zoom }))}
          className="bb-bg-framing-zoom-bar__slider"
        />
        <Button
          variant="b2"
          size="sm"
          icon="refresh"
          disabled={isAtDefault}
          title="Reset zoom and center frame"
          onClick={handleReset}
        >
          Reset
        </Button>
      </div>
    </Modal>
  );
}


