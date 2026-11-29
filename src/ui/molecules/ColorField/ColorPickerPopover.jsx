import React, { useState, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useViewport } from '@core/hooks/useViewport.js';
import { useMobileBackIntercept } from '@core/hooks/backNavigationStack.js';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { Button } from '@ui/atoms/Button/Button.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import { useBottomSheetDrag } from '@ui/organisms/BottomSheet/useBottomSheetDrag.js';
import {
  normalizeHex,
  isValidHexDraft,
  hexToRgb,
  rgbToHex,
  hsvToHex,
} from './colorMath.js';
import './ColorPickerPopover.css';

function clamp(val, min, max) {
  return Math.min(max, Math.max(min, val));
}

function createPointerDragHandler(elementRef, disabled, onMoveFraction) {
  return (e) => {
    if (disabled) return;
    e.preventDefault();
    e.stopPropagation();
    const el = elementRef.current;
    if (!el) return;
    const pointerId = e.pointerId;
    try {
      el.setPointerCapture(pointerId);
    } catch {
      // Ignore synthetic events
    }

    const applyAt = (clientX, clientY) => {
      const rect = el.getBoundingClientRect();
      if (!rect.width || !rect.height) return;
      const rx = clamp((clientX - rect.left) / rect.width, 0, 1);
      const ry = clamp((clientY - rect.top) / rect.height, 0, 1);
      onMoveFraction(rx, ry);
    };

    applyAt(e.clientX, e.clientY);

    const onMove = (moveEvt) => {
      if (moveEvt.pointerId !== pointerId) return;
      applyAt(moveEvt.clientX, moveEvt.clientY);
    };
    const onEnd = (endEvt) => {
      if (endEvt.pointerId !== pointerId) return;
      el.removeEventListener('pointermove', onMove);
      el.removeEventListener('pointerup', onEnd);
      el.removeEventListener('pointercancel', onEnd);
    };

    el.addEventListener('pointermove', onMove);
    el.addEventListener('pointerup', onEnd);
    el.addEventListener('pointercancel', onEnd);
  };
}

export function ColorPickerPopover({
  open = true,
  sheetRef,
  coords,
  label,
  effectiveHex,
  swatchCssColor,
  initialHexOnOpen,
  hsv,
  hsvRef,
  hasAlpha,
  safeAlpha,
  swatches,
  isAuto,
  onToggleAuto,
  canResetDefault,
  normalizedDefault,
  disabled,
  onEmitColor,
  onEmitHsv,
  onAlphaChange,
  onClose,
}) {
  const { isMobile } = useViewport();
  const [hexDraft, setHexDraft] = useState(effectiveHex);
  const [editingHex, setEditingHex] = useState(false);
  const [copied, setCopied] = useState(false);

  const {
    rendered,
    isClosing,
    dragOffsetY,
    closeStartY,
    isDragging,
    scrimProgress,
    dragZoneHandlers,
    sheetTouchHandlers,
  } = useBottomSheetDrag({
    open,
    onClose,
    sheetRef,
    enabled: isMobile,
  });

  useMobileBackIntercept(Boolean(open && isMobile), () => {
    onClose?.();
  });

  const svAreaRef = useRef(null);
  const hueTrackRef = useRef(null);
  const alphaTrackRef = useRef(null);

  const supportsEyeDropper =
    typeof window !== 'undefined' && typeof window.EyeDropper === 'function';

  const rgb = hexToRgb(effectiveHex);
  const pureHueHex = hsvToHex(hsv.h, 100, 100);

  const handleSvPointerDown = createPointerDragHandler(svAreaRef, disabled, (rx, ry) => {
    onEmitHsv({ h: hsvRef.current.h, s: rx * 100, v: (1 - ry) * 100 });
  });

  const handleHuePointerDown = createPointerDragHandler(hueTrackRef, disabled, (rx) => {
    onEmitHsv({ h: rx * 360, s: hsvRef.current.s, v: hsvRef.current.v });
  });

  const handleAlphaPointerDown = createPointerDragHandler(alphaTrackRef, disabled, (rx) => {
    onAlphaChange?.(Number(rx.toFixed(2)));
  });

  const handleEyeDropper = async () => {
    if (!supportsEyeDropper) return;
    try {
      const dropper = new window.EyeDropper();
      const res = await dropper.open();
      if (res?.sRGBHex) onEmitColor(res.sRGBHex);
    } catch {
      // Cancelled
    }
  };

  const handleCopyHex = async () => {
    try {
      await navigator.clipboard?.writeText(effectiveHex);
      setCopied(true);
      setTimeout(() => setCopied(false), 1400);
    } catch {
      // Clipboard blocked
    }
  };

  if (!rendered || typeof document === 'undefined') return null;

  const sheetInlineStyle = {
    '--bb-sheet-close-from-y': `${closeStartY}px`,
    ...(coords.top || coords.left
      ? {
          '--bb-cp-top': `${coords.top}px`,
          '--bb-cp-left': `${coords.left}px`,
        }
      : null),
    visibility: isMobile || coords.ready ? 'visible' : 'hidden',
    ...(isMobile && !isClosing && dragOffsetY !== 0
      ? { transform: `translate3d(0, ${Math.round(dragOffsetY)}px, 0)` }
      : null),
  };

  return createPortal(
    <div
      className={`bb-color-picker__overlay ${isClosing ? 'is-closing' : ''} ${
        isDragging ? 'is-dragging' : ''
      }`.trim()}
      style={
        isMobile
          ? {
              '--bb-scrim-close-from': scrimProgress.toFixed(3),
              ...(isDragging
                ? { backgroundColor: `rgba(8, 8, 12, ${(0.56 * scrimProgress).toFixed(3)})` }
                : null),
            }
          : undefined
      }
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        ref={sheetRef}
        role="dialog"
        aria-label={label ? `${label} color picker` : 'Color picker'}
        className={`bb-color-picker__sheet ${isClosing ? 'is-closing' : ''} ${
          isDragging ? 'is-dragging' : ''
        }`.trim()}
        style={sheetInlineStyle}
        onPointerDown={(e) => e.stopPropagation()}
        onClick={(e) => e.stopPropagation()}
        {...sheetTouchHandlers}
      >
        <header className="bb-color-picker__header" {...dragZoneHandlers}>
          <div className="bb-color-picker__grabber" aria-hidden="true" />
          <div className="bb-color-picker__header-row">
            <div className="bb-color-picker__header-title">
            <span className="bb-color-picker__compare" aria-hidden="true">
              <Tooltip content={`Previous: ${initialHexOnOpen}`}>
                <span
                  className="bb-color-picker__compare-half"
                  style={{ backgroundColor: initialHexOnOpen }}
                />
              </Tooltip>
              <Tooltip content={`Current: ${effectiveHex}`}>
                <span
                  className="bb-color-picker__compare-half"
                  style={{ backgroundColor: swatchCssColor }}
                />
              </Tooltip>
            </span>
            <span className="bb-color-picker__title-text">{label || 'Select Color'}</span>
          </div>

          <div className="bb-color-picker__header-actions">
            {supportsEyeDropper ? (
              <Tooltip content="Sample color from screen">
                <button
                  type="button"
                  className="bb-color-picker__icon-btn"
                  disabled={disabled}
                  aria-label="Sample color from screen"
                  onClick={handleEyeDropper}
                >
                  <Icon name="eyedropper" size={16} />
                </button>
              </Tooltip>
            ) : (
              <Tooltip content="Open system color picker & eyedropper">
                <label
                  className={`bb-color-picker__icon-btn bb-color-picker__native-trigger ${
                    disabled ? 'is-disabled' : ''
                  }`.trim()}
                >
                  <Icon name="eyedropper" size={16} />
                  <input
                    type="color"
                    value={effectiveHex}
                    disabled={disabled}
                    aria-label="Open system color picker and eyedropper"
                    className="bb-color-picker__native-input"
                    onChange={(e) => {
                      if (e.target.value) {
                        onEmitColor(e.target.value);
                      }
                    }}
                  />
                </label>
              </Tooltip>
            )}
            <Tooltip content={copied ? 'Copied!' : 'Copy HEX'}>
              <button
                type="button"
                className="bb-color-picker__icon-btn"
                aria-label="Copy HEX code"
                onClick={handleCopyHex}
              >
                <Icon name={copied ? 'check' : 'copy'} size={15} />
              </button>
            </Tooltip>
            <Tooltip content="Close color picker">
              <button
                type="button"
                className="bb-color-picker__icon-btn"
                aria-label="Close color picker"
                onClick={onClose}
              >
                <Icon name="close" size={16} />
              </button>
            </Tooltip>
          </div>
          </div>
        </header>

        <div className="bb-color-picker__body">
          <div
            ref={svAreaRef}
            className="bb-color-picker__sv"
            style={{ backgroundColor: pureHueHex }}
            onPointerDown={handleSvPointerDown}
          >
            <div className="bb-color-picker__sv-white" />
            <div className="bb-color-picker__sv-black" />
            <span
              className="bb-color-picker__sv-thumb"
              style={{
                left: `${hsv.s}%`,
                top: `${100 - hsv.v}%`,
                backgroundColor: effectiveHex,
              }}
            />
          </div>

          <div className="bb-color-picker__sliders">
            <div
              ref={hueTrackRef}
              className="bb-color-picker__track bb-color-picker__track--hue"
              onPointerDown={handleHuePointerDown}
            >
              <span
                className="bb-color-picker__track-thumb"
                style={{ left: `${(hsv.h / 360) * 100}%`, backgroundColor: pureHueHex }}
              />
            </div>

            {hasAlpha && (
              <div
                ref={alphaTrackRef}
                className="bb-color-picker__track bb-color-picker__track--alpha"
                onPointerDown={handleAlphaPointerDown}
              >
                <span
                  className="bb-color-picker__alpha-gradient"
                  style={{
                    background: `linear-gradient(90deg, rgba(${rgb.r}, ${rgb.g}, ${rgb.b}, 0) 0%, ${effectiveHex} 100%)`,
                  }}
                />
                <span
                  className="bb-color-picker__track-thumb"
                  style={{ left: `${safeAlpha * 100}%`, backgroundColor: swatchCssColor }}
                />
              </div>
            )}
          </div>
          <div className="bb-color-picker__inputs">
            <label className="bb-color-picker__channel bb-color-picker__channel--hex">
              <span className="bb-color-picker__channel-lbl">HEX</span>
              <input
                type="text"
                maxLength={7}
                spellCheck={false}
                value={editingHex ? hexDraft : effectiveHex}
                onFocus={(e) => {
                  setEditingHex(true);
                  setHexDraft(effectiveHex);
                  e.target.select();
                }}
                onBlur={() => {
                  setEditingHex(false);
                  if (isValidHexDraft(hexDraft)) {
                    onEmitColor(normalizeHex(hexDraft, effectiveHex));
                  } else {
                    setHexDraft(effectiveHex);
                  }
                }}
                onChange={(e) => {
                  const raw = e.target.value;
                  setHexDraft(raw);
                  if (/^#?[0-9a-fA-F]{6}$/.test(raw.trim())) onEmitColor(raw);
                }}
                onKeyDown={(e) => {
                  if (e.key === 'Enter') e.currentTarget.blur();
                }}
                className="bb-color-picker__channel-input"
              />
            </label>

            {(['r', 'g', 'b']).map((ch) => (
              <label key={ch} className="bb-color-picker__channel">
                <span className="bb-color-picker__channel-lbl">{ch.toUpperCase()}</span>
                <input
                  type="number"
                  min={0}
                  max={255}
                  value={rgb[ch]}
                  onWheel={(e) => {
                    if (
                      typeof document !== 'undefined' &&
                      document.activeElement === e.currentTarget
                    ) {
                      e.currentTarget.blur();
                    }
                  }}
                  onChange={(e) => {
                    const num = clamp(Math.round(Number(e.target.value) || 0), 0, 255);
                    const next = { ...rgb, [ch]: num };
                    onEmitColor(rgbToHex(next.r, next.g, next.b));
                  }}
                  className="bb-color-picker__channel-input"
                />
              </label>
            ))}

            {hasAlpha && (
              <label className="bb-color-picker__channel">
                <span className="bb-color-picker__channel-lbl">A%</span>
                <input
                  type="number"
                  min={0}
                  max={100}
                  value={Math.round(safeAlpha * 100)}
                  onWheel={(e) => {
                    if (
                      typeof document !== 'undefined' &&
                      document.activeElement === e.currentTarget
                    ) {
                      e.currentTarget.blur();
                    }
                  }}
                  onChange={(e) => {
                    const pct = clamp(Math.round(Number(e.target.value) || 0), 0, 100);
                    onAlphaChange?.(Number((pct / 100).toFixed(2)));
                  }}
                  className="bb-color-picker__channel-input"
                />
              </label>
            )}
          </div>

          {Array.isArray(swatches) && swatches.length > 0 && (
            <div className="bb-color-picker__swatches">
              {swatches.map((sw) => {
                const norm = normalizeHex(sw);
                const isSelected = norm === effectiveHex;
                return (
                  <Tooltip key={norm} content={norm} mono>
                    <button
                      type="button"
                      aria-label={`Select swatch ${norm}`}
                      className={`bb-color-picker__swatch-dot ${isSelected ? 'is-selected' : ''}`}
                      style={{ backgroundColor: norm }}
                      onClick={() => onEmitColor(norm)}
                    />
                  </Tooltip>
                );
              })}
            </div>
          )}

          {(typeof onToggleAuto === 'function' || canResetDefault) && (
            <div className="bb-color-picker__footer">
              {typeof onToggleAuto === 'function' && (
                <Button
                  variant="b2"
                  size="sm"
                  icon="sparkles"
                  active={isAuto}
                  onClick={() => {
                    onToggleAuto(!isAuto);
                    if (!isAuto) onClose();
                  }}
                >
                  {isAuto ? 'Auto Theme Color Active' : 'Reset to Auto Theme Color'}
                </Button>
              )}
              {canResetDefault && (
                <Button
                  variant="b2"
                  size="sm"
                  icon="refresh"
                  onClick={() => onEmitColor(normalizedDefault)}
                >
                  Default ({normalizedDefault})
                </Button>
              )}
            </div>
          )}
        </div>
      </div>
    </div>,
    document.body,
  );
}


