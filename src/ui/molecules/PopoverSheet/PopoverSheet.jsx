import React, { useState, useRef, useEffect, useLayoutEffect, useCallback, useId } from 'react';
import { createPortal } from 'react-dom';
import { useViewport } from '@core/hooks/useViewport.js';
import { Button } from '../../atoms/Button/Button.jsx';
import { Icon } from '../../atoms/Icon/Icon.jsx';
import { OverlayScrollArea } from '../../atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import { BottomSheet } from '../../organisms/BottomSheet/BottomSheet.jsx';
import './PopoverSheet.css';
import { PopoverLayerContext } from './popoverLayerContext.js';

/**
 * Reusable M3 Solid Sheet Popover Molecule.
 * Anchors an opaque M3 surface (`--bb-sheet-bg`) on desktop/tablet and automatically
 * promotes to an M3 Modal BottomSheet on `compact` viewports (`mobileSheet = true`).
 */
export function PopoverSheet({
  open: controlledOpen,
  onOpenChange,
  icon = 'sliders',
  label = '',
  size = 'sm',
  variant = 'b2',
  ghostTrigger = false,
  align = 'right',
  title = 'Options',
  appearance = 'plain',
  activeIndicator = false,
  disabled = false,
  mobileSheet = true,
  width = 276,
  maxHeight,
  avoidAnchorOverlap = false,
  triggerClassName = '',
  popoverClassName = '',
  className = '',
  renderTrigger,
  children,
}) {
  const { isMobile } = useViewport();
  const [uncontrolledOpen, setUncontrolledOpen] = useState(false);
  const isControlled = controlledOpen !== undefined;
  const open = isControlled ? Boolean(controlledOpen) : uncontrolledOpen;
  const useMobileBottomSheet = Boolean(mobileSheet && isMobile);

  const setOpen = useCallback(
    (next) => {
      const resolved = typeof next === 'function' ? next(open) : Boolean(next);
      if (!isControlled) {
        setUncontrolledOpen(resolved);
      }
      onOpenChange?.(resolved);
    },
    [isControlled, open, onOpenChange],
  );

  const [coords, setCoords] = useState({ top: 0, left: 0, ready: false });
  const rootRef = useRef(null);
  const popoverRef = useRef(null);
  const layerId = useId();

  useEffect(() => {
    if (disabled && open) {
      setOpen(false);
    }
  }, [disabled, open, setOpen]);

  const updatePosition = useCallback(() => {
    const anchor = rootRef.current;
    const popEl = popoverRef.current;
    if (!anchor || !popEl) return;

    const rect = anchor.getBoundingClientRect();
    const pRect = popEl.getBoundingClientRect();
    const vw = window.innerWidth;
    const vh = window.innerHeight;

    let left =
      align === 'left'
        ? rect.left
        : align === 'center'
          ? rect.left + rect.width / 2 - pRect.width / 2
          : rect.right - pRect.width;
    let top = rect.bottom + 6;

    if (left < 8) left = 8;
    if (left + pRect.width > vw - 8) {
      left = Math.max(8, vw - pRect.width - 8);
    }
    if (top + pRect.height > vh - 8) {
      top = Math.max(8, rect.top - pRect.height - 6);
    }

    let availableHeight;
    if (avoidAnchorOverlap) {
      const below = Math.max(0, vh - rect.bottom - 14);
      const above = Math.max(0, rect.top - 14);
      const placeBelow = below >= above;
      availableHeight = placeBelow ? below : above;
      top = placeBelow ? rect.bottom + 6 : rect.top - Math.min(pRect.height, above) - 6;
    }

    setCoords({
      top: Math.round(top),
      left: Math.round(left),
      ready: true,
      availableHeight,
    });
  }, [align, avoidAnchorOverlap]);

  useLayoutEffect(() => {
    if (!open || useMobileBottomSheet) {
      setCoords((prev) => (prev.ready ? { top: 0, left: 0, ready: false } : prev));
      return;
    }
    updatePosition();
  }, [open, useMobileBottomSheet, updatePosition]);

  useEffect(() => {
    if (!open || useMobileBottomSheet) return undefined;

    const handlePointerDown = (e) => {
      if (e.target.closest?.('[data-popover-owner]')?.dataset.popoverOwner === layerId) return;
      if (
        rootRef.current &&
        !rootRef.current.contains(e.target) &&
        (!popoverRef.current || !popoverRef.current.contains(e.target))
      ) {
        // Commit inline edits before removing the field on outside pointerdown.
        const activeElement = document.activeElement;
        if (popoverRef.current?.contains(activeElement) && activeElement.matches?.('.bb-inline-title__input')) {
          activeElement.blur();
        }
        setOpen(false);
      }
    };

    const handleKeyDown = (e) => {
      if (e.key === 'Escape') {
        if (e.target.matches?.('.bb-inline-title__input')) return;
        if (document.querySelector(`[data-popover-owner="${CSS.escape(layerId)}"]`)) return;
        setOpen(false);
      }
    };

    const handleResize = () => {
      updatePosition();
    };
    const handleScroll = (e) => {
      if (!popoverRef.current?.contains(e.target)) updatePosition();
    };
    const observer = new ResizeObserver(updatePosition);
    if (popoverRef.current) observer.observe(popoverRef.current);

    document.addEventListener('pointerdown', handlePointerDown, true);
    document.addEventListener('keydown', handleKeyDown, true);
    window.addEventListener('resize', handleResize);
    window.addEventListener('scroll', handleScroll, true);
    return () => {
      document.removeEventListener('pointerdown', handlePointerDown, true);
      document.removeEventListener('keydown', handleKeyDown, true);
      window.removeEventListener('resize', handleResize);
      window.removeEventListener('scroll', handleScroll, true);
      observer.disconnect();
    };
  }, [open, useMobileBottomSheet, setOpen, updatePosition, layerId]);

  const resolvedContent = open ? <PopoverLayerContext.Provider value={layerId}>
    {typeof children === 'function' ? children({ close: () => setOpen(false) }) : children}
  </PopoverLayerContext.Provider> : null;

  return (
    <div
      ref={rootRef}
      className={`bb-popover-sheet ${open ? 'is-open' : ''} ${className}`.trim()}
    >
      {renderTrigger ? renderTrigger({
        open,
        disabled,
        toggle: () => { if (!disabled) setOpen((prev) => !prev); },
      }) : <Button
        variant={variant}
        size={size}
        icon={icon}
        active={!ghostTrigger && (open || activeIndicator)}
        disabled={disabled}
        title={title}
        aria-label={title}
        aria-haspopup="dialog"
        aria-expanded={open}
        className={[
          'bb-popover-sheet__trigger',
          ghostTrigger ? 'bb-popover-sheet__trigger--ghost' : '',
          ghostTrigger && (open || activeIndicator) ? 'is-ghost-active' : '',
          triggerClassName,
        ]
          .filter(Boolean)
          .join(' ')}
        onClick={(e) => {
          e.preventDefault();
          e.stopPropagation();
          if (disabled) return;
          setOpen((prev) => !prev);
        }}
      >
        {label || null}
      </Button>}

      {useMobileBottomSheet ? (
        <BottomSheet
          open={open}
          onClose={() => setOpen(false)}
          title={title}
          icon={icon}
          className={appearance === 'picker' ? 'bb-popover-sheet--picker' : ''}
          maxHeight={maxHeight}
          zIndex={9988}
          bodyClassName={`bb-popover-sheet__mobile-body ${popoverClassName}`.trim()}
        >
          {resolvedContent}
        </BottomSheet>
      ) : (
        open &&
        typeof document !== 'undefined' &&
        createPortal(
          <div
            ref={popoverRef}
            role="dialog"
            aria-label={title}
            className={`bb-popover-sheet__surface ${appearance === 'picker' ? 'bb-popover-sheet--picker' : ''} ${popoverClassName}`.trim()}
            style={{
              position: 'fixed',
              top: `${coords.top}px`,
              left: `${coords.left}px`,
              width: typeof width === 'number' ? `${width}px` : width,
              maxWidth: 'calc(100vw - 16px)',
              maxHeight: coords.availableHeight !== undefined
                ? `min(${maxHeight || '100dvh'}, ${coords.availableHeight}px)` : maxHeight,
              visibility: coords.ready ? 'visible' : 'hidden',
            }}
            onPointerDown={(e) => e.stopPropagation()}
            onClick={(e) => e.stopPropagation()}
          >
            {appearance === 'picker' ? <>
              <header className="bb-popover-sheet__header">
                {icon && <Icon name={icon} size={16} />}
                <h3 className="bb-popover-sheet__title">{title}</h3>
              </header>
              <OverlayScrollArea className="bb-popover-sheet__body-wrap"
                viewportClassName="bb-popover-sheet__body">
                {resolvedContent}
              </OverlayScrollArea>
            </> : resolvedContent}
          </div>,
          document.body,
        )
      )}
    </div>
  );
}

