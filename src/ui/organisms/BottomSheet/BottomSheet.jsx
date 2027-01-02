import { hasOpenMacroSuggestions } from '@ui/molecules/MacroAutocomplete/macroKeyboard.js';
import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useViewport } from '@core/hooks/useViewport.js';
import { useMobileBackIntercept } from '@core/hooks/backNavigationStack.js';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { Tooltip } from '@ui/atoms/Tooltip/Tooltip.jsx';
import { OverlayScrollArea } from '@ui/atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import { useBottomSheetDrag } from './useBottomSheetDrag.js';
import './BottomSheet.css';

const openSheetStack = [];

/**
 * BottomSheet — Native Material Design 3 Modal Bottom Sheet Organism.
 * Supports top grabber drag-to-dismiss, Escape stack, scrim dismiss, safe-area & visualViewport,
 * plus `inline` preview mode for `TokenSandbox`.
 */
export function BottomSheet({
  open = false,
  onClose,
  title = '',
  subtitle = '',
  icon = '',
  headerActions = null,
  footer = null,
  showCloseButton = true,
  showGrabber = true,
  bodyScrollable = true,
  maxWidth = 560,
  maxHeight,
  zIndex,
  inline = false,
  className = '',
  bodyClassName = '',
  ariaLabel,
  children,
}) {
  const sheetId = useId();
  const sheetRef = useRef(null);
  const scrimPressRef = useRef(false);
  const { isMobile } = useViewport();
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
    inline,
  });

  useMobileBackIntercept(Boolean(open && !inline && isMobile), () => {
    onClose?.();
  });

  useEffect(() => {
    if (!open || inline) return undefined;
    openSheetStack.push(sheetId);
    const handleKeyDown = (e) => {
      if (hasOpenMacroSuggestions(e.target)) return;
      if (e.target.matches?.('.bb-inline-title__input')) return;
      if (e.key === 'Escape' && openSheetStack[openSheetStack.length - 1] === sheetId) {
        e.stopPropagation();
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      const idx = openSheetStack.lastIndexOf(sheetId);
      if (idx !== -1) openSheetStack.splice(idx, 1);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, inline, onClose, sheetId]);

  if (!rendered) return null;

  const existingIdx = openSheetStack.indexOf(sheetId);
  const stackOrder = existingIdx !== -1 ? existingIdx : openSheetStack.length;
  const computedZIndex = zIndex ?? 9980 + stackOrder * 10;
  const hasHeader = Boolean(title || subtitle || icon || headerActions);

  const surfaceStyle = {
    '--bb-bs-max-width': typeof maxWidth === 'number' ? `${maxWidth}px` : maxWidth,
    '--bb-sheet-close-from-y': `${closeStartY}px`,
    ...(maxHeight
      ? { '--bb-bs-max-height': typeof maxHeight === 'number' ? `${maxHeight}px` : maxHeight }
      : null),
    ...(!isClosing && dragOffsetY !== 0
      ? { transform: `translate3d(0, ${Math.round(dragOffsetY)}px, 0)` }
      : null),
  };

  const sheetNode = (
    <div
      ref={sheetRef}
      role={inline ? 'region' : 'dialog'}
      aria-modal={inline ? undefined : 'true'}
      aria-label={ariaLabel || title || 'Bottom sheet'}
      className={[
        'bb-bottom-sheet',
        inline ? 'bb-bottom-sheet--inline' : '',
        isDragging ? 'is-dragging' : '',
        isClosing ? 'is-closing' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      style={surfaceStyle}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      {...(!inline ? sheetTouchHandlers : null)}
    >
      {(showGrabber || hasHeader) && (
        <div className="bb-bottom-sheet__drag-zone" {...dragZoneHandlers}>
          {showGrabber && (
            <div className="bb-bottom-sheet__grabber-wrap" aria-hidden="true">
              <span className="bb-bottom-sheet__grabber" />
            </div>
          )}
          {hasHeader && (
            <header className="bb-bottom-sheet__header">
              <div className="bb-bottom-sheet__title-group">
                {icon && (
                  <span className="bb-bottom-sheet__icon">
                    <Icon name={icon} size={18} />
                  </span>
                )}
                <div className="bb-bottom-sheet__titles">
                  {title && <h3 className="bb-bottom-sheet__title">{title}</h3>}
                  {subtitle && <span className="bb-bottom-sheet__subtitle">{subtitle}</span>}
                </div>
              </div>
              <div className="bb-bottom-sheet__header-actions">
                {headerActions}
                {showCloseButton && onClose && (
                  <Tooltip content="Close">
                    <button
                      type="button"
                      aria-label="Close sheet"
                      className="bb-bottom-sheet__close-btn"
                      onClick={(e) => {
                        e.stopPropagation();
                        onClose();
                      }}
                    >
                      <Icon name="close" size={16} />
                    </button>
                  </Tooltip>
                )}
              </div>
            </header>
          )}
        </div>
      )}

      <OverlayScrollArea
        className="bb-bottom-sheet__body-wrap"
        viewportClassName={`bb-bottom-sheet__body ${bodyClassName}`.trim()}
        disabled={!bodyScrollable}
      >
        {children}
      </OverlayScrollArea>

      {footer && <footer className="bb-bottom-sheet__footer">{footer}</footer>}
    </div>
  );

  if (inline) return sheetNode;
  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className={`bb-bottom-sheet__scrim ${isClosing ? 'is-closing' : ''} ${
        isDragging ? 'is-dragging' : ''
      }`.trim()}
      style={{
        zIndex: computedZIndex,
        '--bb-scrim-close-from': scrimProgress.toFixed(3),
        ...(isDragging
          ? { backgroundColor: `rgba(8, 8, 12, ${(0.56 * scrimProgress).toFixed(3)})` }
          : null),
      }}
      onPointerDown={(e) => {
        scrimPressRef.current =
          e.target === e.currentTarget && (e.button === 0 || e.button === undefined);
      }}
      onClick={(e) => {
        const shouldClose = e.target === e.currentTarget && scrimPressRef.current;
        scrimPressRef.current = false;
        if (shouldClose) onClose?.();
      }}
    >
      {sheetNode}
    </div>,
    document.body,
  );
}
