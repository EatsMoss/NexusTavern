import React, { useState, useRef, useLayoutEffect, useEffect, useId, useCallback } from 'react';
import { createPortal } from 'react-dom';
import { Icon } from '../Icon/Icon.jsx';
import './Tooltip.css';

function assignRef(ref, node) {
  if (!ref) return;
  if (typeof ref === 'function') {
    ref(node);
  } else if (typeof ref === 'object') {
    ref.current = node;
  }
}

/**
 * M3 Plain & Rich Tooltip Atom — opaque tonal surface rendered in a portal
 * with automatic viewport collision clamping and zero-wrapper DOM cloning
 * for native elements so flex/grid/ellipsis layouts never shift.
 */
export function Tooltip({
  content,
  placement = 'top',
  mono = false,
  rich = false,
  offset = 7,
  delayMs = 800,
  disabled = false,
  toggleOnTap = false,
  className = '',
  triggerClassName = '',
  children,
}) {
  const [open, setOpen] = useState(false);
  const [coords, setCoords] = useState({ left: -9999, top: -9999 });
  const triggerRef = useRef(null);
  const tooltipRef = useRef(null);
  const timerRef = useRef(null);
  const pointerRef = useRef({ x: 0, y: 0, hasPointer: false });
  const tooltipId = useId();

  const isNodeContent = React.isValidElement(content);
  const hasContent =
    content !== null &&
    content !== undefined &&
    (isNodeContent || String(content).trim() !== '');

  const clearTimer = useCallback(() => {
    if (timerRef.current) {
      clearTimeout(timerRef.current);
      timerRef.current = null;
    }
  }, []);

  const show = useCallback(
    (e) => {
      if (disabled || !hasContent) return;
      if (e && typeof e.clientX === 'number' && (e.clientX !== 0 || e.clientY !== 0)) {
        pointerRef.current = { x: e.clientX, y: e.clientY, hasPointer: true };
      }
      clearTimer();
      if (delayMs <= 0) {
        setOpen(true);
      } else {
        timerRef.current = setTimeout(() => {
          timerRef.current = null;
          setOpen(true);
        }, delayMs);
      }
    },
    [disabled, hasContent, delayMs, clearTimer],
  );

  const hide = useCallback(() => {
    clearTimer();
    setOpen(false);
  }, [clearTimer]);

  useEffect(() => () => clearTimer(), [clearTimer]);

  const updatePosition = useCallback(() => {
    const anchor = triggerRef.current;
    const tip = tooltipRef.current;
    if (!anchor || !tip || typeof window === 'undefined') return;

    const anchorRect = anchor.getBoundingClientRect();
    const tipRect = tip.getBoundingClientRect();
    const pad = 8;

    const usePointerX = pointerRef.current.hasPointer && anchorRect.width > 360;
    const usePointerY = pointerRef.current.hasPointer && anchorRect.height > 140;

    const centerX = usePointerX
      ? pointerRef.current.x
      : anchorRect.left + anchorRect.width / 2;

    const topEdge = usePointerY ? pointerRef.current.y - 10 : anchorRect.top;
    const bottomEdge = usePointerY ? pointerRef.current.y + 16 : anchorRect.bottom;

    let left = centerX - tipRect.width / 2;
    if (left + tipRect.width > window.innerWidth - pad) {
      left = window.innerWidth - tipRect.width - pad;
    }
    if (left < pad) left = pad;

    let top =
      placement === 'bottom'
        ? bottomEdge + offset
        : topEdge - tipRect.height - offset;

    if (placement !== 'bottom' && top < pad) {
      top = bottomEdge + offset;
    } else if (placement === 'bottom' && top + tipRect.height > window.innerHeight - pad) {
      top = Math.max(pad, topEdge - tipRect.height - offset);
    }

    if (top + tipRect.height > window.innerHeight - pad) {
      top = Math.max(pad, window.innerHeight - tipRect.height - pad);
    }

    setCoords({ left: Math.round(left), top: Math.round(top) });
  }, [placement, offset]);

  useLayoutEffect(() => {
    if (!open || !hasContent) return;
    updatePosition();
  }, [open, hasContent, content, updatePosition]);

  useEffect(() => {
    if (!open) return undefined;
    const handleDismiss = (e) => {
      if (toggleOnTap && triggerRef.current && triggerRef.current.contains(e.target)) {
        return;
      }
      hide();
    };
    window.addEventListener('scroll', hide, true);
    window.addEventListener('resize', updatePosition);
    window.addEventListener('pointerdown', handleDismiss, true);
    window.addEventListener('keydown', hide, true);
    return () => {
      window.removeEventListener('scroll', hide, true);
      window.removeEventListener('resize', updatePosition);
      window.removeEventListener('pointerdown', handleDismiss, true);
      window.removeEventListener('keydown', hide, true);
    };
  }, [open, hide, updatePosition, toggleOnTap]);

  if (!hasContent || disabled) {
    return children;
  }

  const canCloneDirectly =
    !triggerClassName &&
    React.isValidElement(children) &&
    typeof children.type === 'string' &&
    !children.props?.disabled;

  const portalNode =
    open &&
    typeof document !== 'undefined' &&
    createPortal(
      <div
        ref={tooltipRef}
        id={tooltipId}
        role="tooltip"
        className={[
          'bb-m3-tooltip',
          mono ? 'bb-m3-tooltip--mono' : '',
          rich || isNodeContent ? 'bb-m3-tooltip--rich' : '',
          className,
        ]
          .filter(Boolean)
          .join(' ')}
        style={{ left: `${coords.left}px`, top: `${coords.top}px` }}
      >
        {content}
      </div>,
      document.body,
    );

  if (canCloneDirectly) {
    const childProps = children.props || {};
    const childRef = childProps.ref !== undefined ? childProps.ref : children.ref;

    return (
      <>
        {React.cloneElement(children, {
          ref: (node) => {
            triggerRef.current = node;
            assignRef(childRef, node);
          },
          title: undefined,
          'aria-describedby': open ? tooltipId : childProps['aria-describedby'],
          onMouseEnter: (e) => {
            childProps.onMouseEnter?.(e);
            show(e);
          },
          onMouseMove: (e) => {
            childProps.onMouseMove?.(e);
            if (!open && typeof e.clientX === 'number') {
              pointerRef.current = { x: e.clientX, y: e.clientY, hasPointer: true };
            }
          },
          onMouseLeave: (e) => {
            childProps.onMouseLeave?.(e);
            hide();
          },
          onFocus: (e) => {
            childProps.onFocus?.(e);
            if (e.target?.matches?.(':focus-visible')) {
              show(e);
            }
          },
          onBlur: (e) => {
            childProps.onBlur?.(e);
            hide();
          },
          onClick: (e) => {
            childProps.onClick?.(e);
            if (toggleOnTap === 'always' || toggleOnTap && (e.detail === 0 || window.matchMedia?.('(hover: none)').matches)) {
              setOpen((prev) => !prev);
            } else {
              hide();
            }
          },
        })}
        {portalNode}
      </>
    );
  }

  return (
    <>
      <span
        ref={triggerRef}
        className={`bb-m3-tooltip-trigger ${triggerClassName}`.trim()}
        aria-describedby={open ? tooltipId : undefined}
        onMouseEnter={show}
        onMouseLeave={hide}
        onFocus={(e) => {
          if (e.target?.matches?.(':focus-visible')) {
            show(e);
          }
        }}
        onBlur={hide}
        onClick={(e) => {
          if (toggleOnTap === 'always' || toggleOnTap && (e.detail === 0 || window.matchMedia?.('(hover: none)').matches)) {
            setOpen((prev) => !prev);
          } else {
            hide();
          }
        }}
      >
        {children}
      </span>
      {portalNode}
    </>
  );
}

/**
 * Reusable M3 Contextual Help Icon Atom (`?` trigger + Portal Tooltip).
 * Works on desktop hover/focus and mobile tap.
 */
export function HelpTooltip({
  content,
  placement = 'top',
  size = 15,
  ariaLabel = 'More information',
  className = '',
}) {
  return (
    <Tooltip content={content} rich toggleOnTap placement={placement} delayMs={80}>
      <button
        type="button"
        className={`bb-m3-help-tooltip-btn ${className}`.trim()}
        aria-label={ariaLabel}
        onClick={(e) => e.stopPropagation()}
      >
        <Icon name="helpCircle" size={size} />
      </button>
    </Tooltip>
  );
}
