import React, { useEffect, useId, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useViewport } from '@core/hooks/useViewport.js';
import { useMobileBackIntercept } from '@core/hooks/backNavigationStack.js';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { OverlayScrollArea } from '@ui/atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import { useBottomSheetDrag } from '../BottomSheet/useBottomSheetDrag.js';
import './Modal.css';

const openModalStack = [];

export function Modal({
  open = false,
  onClose,
  title,
  showHeader = true,
  showCloseButton = true,
  subtitle,
  icon = 'window',
  tone,
  badge = null,
  headerActions = null,
  width,
  size = 'md',
  height,
  zIndex,
  className = '',
  overlayClassName = '',
  closeDurationMs,
  bodyClassName = '',
  bodyScrollable = true,
  scrollWatchValue,
  footer,
  frameActions = null,
  children,
}) {
  const resolvedTone =
    tone || (icon === 'trash' ? 'danger' : icon === 'warning' ? 'warning' : 'default');
  const modalId = useId();
  const overlayPressStartedRef = useRef(false);
  const frameRef = useRef(null);
  const onCloseRef = useRef(onClose);
  onCloseRef.current = onClose;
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
    sheetRef: frameRef,
    enabled: isMobile,
    closeDurationMs,
  });

  useMobileBackIntercept(Boolean(open && isMobile), () => {
    onCloseRef.current?.();
  });

  useEffect(() => {
    if (!open) return undefined;
    if (!openModalStack.includes(modalId)) {
      openModalStack.push(modalId);
    }
    const onKeyDown = (e) => {
      if (e.key === 'Escape' && openModalStack[openModalStack.length - 1] === modalId) {
        e.stopPropagation();
        onCloseRef.current?.();
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => {
      const idx = openModalStack.lastIndexOf(modalId);
      if (idx !== -1) openModalStack.splice(idx, 1);
      window.removeEventListener('keydown', onKeyDown);
    };
  }, [open, modalId]);

  if (!rendered || typeof document === 'undefined') return null;

  const existingIdx = openModalStack.indexOf(modalId);
  const stackOrder = existingIdx !== -1 ? existingIdx : openModalStack.length;
  const computedZIndex = zIndex ?? 3000 + stackOrder * 20;

  const frameStyle = {
    '--bb-sheet-close-from-y': `${closeStartY}px`,
  };
  if (width) {
    frameStyle.width = typeof width === 'number' ? `min(${width}px, 94vw)` : width;
  }
  if (height) {
    frameStyle.height =
      typeof height === 'number'
        ? `min(${height}px, calc(var(--bb-visual-viewport-height, 100dvh) - 16px))`
        : height;
  }
  if (isMobile && !isClosing && dragOffsetY !== 0) {
    frameStyle.transform = `translate3d(0, ${Math.round(dragOffsetY)}px, 0)`;
  }

  return createPortal(
    <div
      className={`bb-modal-overlay ${isClosing ? 'is-closing' : ''} ${
        isDragging ? 'is-dragging' : ''
      } ${overlayClassName}`.trim()}
      style={{
        zIndex: computedZIndex,
        '--bb-scrim-close-from': scrimProgress.toFixed(3),
        ...(isMobile && isDragging
          ? { backgroundColor: `rgba(8, 7, 10, ${(0.72 * scrimProgress).toFixed(3)})` }
          : null),
      }}
      onPointerDown={(e) => {
        e.stopPropagation();
        overlayPressStartedRef.current =
          e.target === e.currentTarget && (e.button === 0 || e.button === undefined);
      }}
      onClick={(e) => {
        e.stopPropagation();
        const shouldClose =
          e.target === e.currentTarget && overlayPressStartedRef.current === true;
        overlayPressStartedRef.current = false;
        if (shouldClose) {
          onClose?.();
        }
      }}
      role="dialog"
      aria-modal="true"
      aria-label={typeof title === 'string' ? title : undefined}
    >
      <div
        ref={frameRef}
        className={[
          'bb-modal-frame',
          `bb-modal-frame--${size}`,
          isDragging ? 'is-dragging' : '',
          isClosing ? 'is-closing' : '',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        style={Object.keys(frameStyle).length > 0 ? frameStyle : undefined}
        onClick={(e) => e.stopPropagation()}
        {...sheetTouchHandlers}
      >
        {frameActions}
        {showHeader && <header className="bb-modal-header" {...dragZoneHandlers}>
          <div className="bb-modal-grabber" aria-hidden="true" />
          <div className="bb-modal-header__row">
            <div className="bb-modal-title-group">
              {icon && (
                <span
                  className={`bb-modal-icon-badge ${
                    resolvedTone !== 'default' ? `bb-modal-icon-badge--${resolvedTone}` : ''
                  }`.trim()}
                  aria-hidden="true"
                >
                  <Icon name={icon} size={17} className="bb-modal-icon" />
                </span>
              )}
              <div className="bb-modal-title-copy">
                <div className="bb-modal-title-row">
                  <h3 className="bb-modal-title">{title}</h3>
                  {badge && <span className="bb-modal-title-badge">{badge}</span>}
                </div>
                {subtitle && <div className="bb-modal-subtitle">{subtitle}</div>}
              </div>
            </div>

            <div className="bb-modal-header__right">
              {headerActions && (
                <div
                  className="bb-modal-header__actions"
                  onClick={(e) => e.stopPropagation()}
                  onKeyDown={(e) => e.stopPropagation()}
                >
                  {headerActions}
                </div>
              )}
            </div>
          </div>
        </header>}

        {showCloseButton && <button
          type="button"
          aria-label="Close window"
          className="bb-modal-close-btn"
          onClick={onClose}
        >
          <Icon name="close" size={16} />
        </button>}

        <OverlayScrollArea
          className="bb-modal-body-wrap"
          viewportClassName={`bb-modal-body ${bodyClassName}`.trim()}
          disabled={!bodyScrollable}
          watchValue={scrollWatchValue}
        >
          {children}
        </OverlayScrollArea>

        {footer && <footer className="bb-modal-footer">{footer}</footer>}
      </div>
    </div>,
    document.body,
  );
}
