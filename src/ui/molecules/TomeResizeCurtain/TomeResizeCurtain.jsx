import React, { useState, useRef, useEffect, useLayoutEffect, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Tooltip } from '../../atoms/Tooltip/Tooltip.jsx';
import { IconToggleButton } from '../IconToggleGroup/IconToggleGroup.jsx';
import { clampResizeSize, resolveResizeSize } from './resizeCurtainMath.js';
import './TomeResizeCurtain.css';

/**
 * TomeResizeCurtain — Shared vertical or horizontal edge/gutter resize handle.
 * - Dragging resizes the tome within [minWidth, maxWidth] and shows a floating pixel readout at the cursor.
 * - Single-clicking (without dragging) opens a compact pixel input at the click point (Enter applies, Esc/outside cancels).
 * - Double-clicking resets the tome width to `defaultWidth` (clamped to [minWidth, maxWidth]).
 */
export function TomeResizeCurtain({
  side = 'left',
  width = 550,
  minWidth = 400,
  maxWidth = 900,
  defaultWidth = 550,
  onChangeWidth,
  linked = false,
  onToggleLinked,
  placement = 'edge',
  orientation = 'vertical',
  symmetric = false,
  label,
  onReset,
  onResizeStart,
  onResizeEnd,
}) {
  const horizontal = orientation === 'horizontal';
  const curtainRef = useRef(null);
  const tooltipRef = useRef(null);
  const editorRef = useRef(null);
  const editorInputRef = useRef(null);

  const [dragging, setDragging] = useState(false);
  const [tooltip, setTooltip] = useState(null); // { x, y, widthPx }
  const [editor, setEditor] = useState(null); // { sessionId, x, y, draftValue }
  const editorSessionRef = useRef(0);
  const dragCleanupRef = useRef(null);
  useEffect(() => () => dragCleanupRef.current?.(), []);

  const latestPropsRef = useRef({ width, minWidth, maxWidth, defaultWidth, onChangeWidth });
  latestPropsRef.current = { width, minWidth, maxWidth, defaultWidth, onChangeWidth };

  const closeEditor = useCallback(() => {
    setEditor(null);
  }, []);

  // Position the floating drag tooltip inside viewport bounds
  useLayoutEffect(() => {
    if (!tooltip || !tooltipRef.current) return;
    const el = tooltipRef.current;
    const rect = el.getBoundingClientRect();
    let left = tooltip.x + 14;
    let top = tooltip.y - 32;
    if (left + rect.width > window.innerWidth - 8) {
      left = tooltip.x - rect.width - 14;
    }
    if (left < 8) left = 8;
    if (top < 8) top = tooltip.y + 18;
    el.style.left = `${Math.round(left)}px`;
    el.style.top = `${Math.round(top)}px`;
  }, [tooltip]);

  // Position and focus the single-click width editor inside viewport bounds
  const editorSessionId = editor?.sessionId ?? 0;
  const editorX = editor?.x;
  const editorY = editor?.y;

  useLayoutEffect(() => {
    if (!editorSessionId || !editorRef.current) return;
    const wrap = editorRef.current;
    const rect = wrap.getBoundingClientRect();
    let left = editorX + 12;
    let top = editorY - 14;
    if (left + rect.width > window.innerWidth - 8) {
      left = editorX - rect.width - 12;
    }
    if (left < 8) left = 8;
    if (top + rect.height > window.innerHeight - 8) {
      top = editorY - rect.height - 12;
    }
    if (top < 8) top = 8;
    wrap.style.left = `${Math.round(left)}px`;
    wrap.style.top = `${Math.round(top)}px`;
  }, [editorSessionId, editorX, editorY]);

  useEffect(() => {
    if (!editorSessionId) return undefined;
    const input = editorInputRef.current;
    if (input) {
      input.focus();
      input.select();
    }

    const handleOutsidePointerDown = (e) => {
      if (editorRef.current && !editorRef.current.contains(e.target)) {
        closeEditor();
      }
    };

    const handleWindowResize = () => {
      closeEditor();
    };

    document.addEventListener('pointerdown', handleOutsidePointerDown, true);
    window.addEventListener('resize', handleWindowResize);
    return () => {
      document.removeEventListener('pointerdown', handleOutsidePointerDown, true);
      window.removeEventListener('resize', handleWindowResize);
    };
  }, [editorSessionId, closeEditor]);

  const handlePointerDown = (e) => {
    if (e.button !== 0) return;
    e.preventDefault();

    const curtain = curtainRef.current;
    if (!curtain) return;

    try {
      curtain.setPointerCapture(e.pointerId);
    } catch (_err) {
      // pointer capture is best-effort
    }

    const startX = e.clientX;
    const startY = e.clientY;
    const startW = latestPropsRef.current.width;
    let movedDuringDrag = false;

    setDragging(true);
    document.body.classList.add('bb-panel-resize-dragging');
    if (horizontal) document.body.classList.add('bb-panel-resize-dragging--horizontal');
    onResizeStart?.();

    const onPointerMove = (ev) => {
      const dx = horizontal ? ev.clientY - startY : ev.clientX - startX;
      if (!movedDuringDrag && Math.abs(dx) < 2) {
        return;
      }
      if (!movedDuringDrag) {
        movedDuringDrag = true;
        setEditor(null);
      }

      const { minWidth: minW, maxWidth: maxW, onChangeWidth: applyWidth } =
        latestPropsRef.current;
      const nextW = resolveResizeSize({ startSize: startW, startX, startY, clientX: ev.clientX, clientY: ev.clientY, orientation, side, symmetric, minSize: minW, maxSize: maxW });
      if (applyWidth) applyWidth(nextW);
      setTooltip({ x: ev.clientX, y: ev.clientY, widthPx: nextW });
    };

    const onPointerUp = (ev) => {
      curtain.removeEventListener('pointermove', onPointerMove);
      curtain.removeEventListener('pointerup', onPointerUp);
      curtain.removeEventListener('pointercancel', onPointerUp);
      window.removeEventListener('blur', onPointerUp);
      dragCleanupRef.current = null;
      document.body.classList.remove('bb-panel-resize-dragging');
      document.body.classList.remove('bb-panel-resize-dragging--horizontal');
      onResizeEnd?.();
      setDragging(false);

      try {
        curtain.releasePointerCapture(ev.pointerId);
      } catch (_err) {
        // ignore
      }

      if (movedDuringDrag) {
        setTooltip(null);
      } else if (ev.type === 'pointerup') {
        const currentW = Math.round(latestPropsRef.current.width);
        editorSessionRef.current += 1;
        setEditor({
          sessionId: editorSessionRef.current,
          x: ev.clientX,
          y: ev.clientY,
          draftValue: String(currentW),
        });
      }
      movedDuringDrag = false;
    };

    curtain.addEventListener('pointermove', onPointerMove);
    curtain.addEventListener('pointerup', onPointerUp);
    curtain.addEventListener('pointercancel', onPointerUp);
    window.addEventListener('blur', onPointerUp);
    dragCleanupRef.current = () => onPointerUp({ type: 'pointercancel', pointerId: e.pointerId });
  };

  const handleDoubleClick = (e) => {
    e.preventDefault();
    setEditor(null);
    setTooltip(null);
    const { minWidth: minW, defaultWidth: defW, onChangeWidth: applyWidth } =
      latestPropsRef.current;
    if (onReset) {
      onReset();
    } else if (applyWidth) {
      applyWidth(clampResizeSize(defW, minW, latestPropsRef.current.maxWidth));
    }
  };

  const handleEditorKeyDown = (e) => {
    e.stopPropagation();
    if (e.key === 'Enter') {
      e.preventDefault();
      const { width: currentW, minWidth: minW, maxWidth: maxW, onChangeWidth: applyWidth } =
        latestPropsRef.current;
      const parsed = Number(editor?.draftValue);
      const raw = Number.isFinite(parsed) && parsed > 0 ? parsed : currentW;
      const nextW = clampResizeSize(raw, minW, maxW);
      if (applyWidth) applyWidth(nextW);
      closeEditor();
    } else if (e.key === 'Escape') {
      e.preventDefault();
      closeEditor();
    }
  };

  const curtainPositionClass =
    side === 'left' ? 'bb-tome-curtain--right' : 'bb-tome-curtain--left';

  const dimension = horizontal ? 'height' : 'width';
  const resizeLabel = label || (side === 'left' ? 'Left Tome' : 'Right Tome');
  const titleText = `Drag to resize ${resizeLabel} • Click to enter ${dimension} in px • Double-click or Home to reset`;

  return (
    <>
      <Tooltip content={titleText} disabled={dragging || Boolean(editor)}>
        <div
          ref={curtainRef}
          role="separator"
          aria-orientation={orientation}
          aria-label={`Resize ${resizeLabel}`}
          tabIndex={0}
          aria-valuenow={Math.round(width)}
          aria-valuemin={minWidth}
          aria-valuemax={Math.max(minWidth, maxWidth)}
          className={`bb-tome-curtain ${curtainPositionClass} ${placement === 'gutter' ? 'bb-tome-curtain--gutter' : ''} ${horizontal ? 'bb-tome-curtain--horizontal' : ''} ${dragging ? 'is-active' : ''}`.trim()}
          onPointerDown={handlePointerDown}
          onDoubleClick={handleDoubleClick}
          onKeyDown={(e) => {
            const decrease = horizontal ? 'ArrowUp' : 'ArrowLeft';
            const increase = horizontal ? 'ArrowDown' : 'ArrowRight';
            if (e.key === 'Home') handleDoubleClick(e);
            else if (e.key === decrease || e.key === increase) {
              e.preventDefault();
              const direction = side === 'left' ? 1 : -1;
              onChangeWidth?.(clampResizeSize(width + (e.key === increase ? 24 : -24) * direction, minWidth, maxWidth));
            }
          }}
        />
      </Tooltip>

      {tooltip &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={tooltipRef}
            className="bb-panel-resize-tooltip"
            aria-hidden="true"
            style={{ left: tooltip.x + 14, top: tooltip.y - 32 }}
          >
            {Math.round(tooltip.widthPx)} px
          </div>,
          document.body,
        )}

      {editor &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={editorRef}
            className="bb-panel-resize-editor"
            style={{ left: editor.x + 12, top: editor.y - 14 }}
            onPointerDown={(e) => e.stopPropagation()}
            onMouseDown={(e) => e.stopPropagation()}
          >
            <input
              ref={editorInputRef}
              type="number"
              className="bb-panel-resize-editor-input"
              min={minWidth}
              max={Math.max(minWidth, maxWidth)}
              step={1}
              inputMode="numeric"
              aria-label={`${resizeLabel} ${dimension} in pixels`}
              value={editor.draftValue}
              onChange={(e) =>
                setEditor((prev) => (prev ? { ...prev, draftValue: e.target.value } : null))
              }
              onKeyDown={handleEditorKeyDown}
            />
            <span className="bb-panel-resize-editor-unit">px</span>
            {onToggleLinked && (
              <IconToggleButton
                variant="ghost"
                size="sm"
                icon="link"
                active={linked}
                label="Resize both panels together"
                tooltip={linked ? 'Resize both panels together · Click to resize separately' : 'Resize panels separately · Click to link widths'}
                onToggle={onToggleLinked}
              />
            )}
          </div>,
          document.body,
        )}
    </>
  );
}
