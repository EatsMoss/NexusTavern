import { hasOpenMacroSuggestions } from '@ui/molecules/MacroAutocomplete/macroKeyboard.js';
import React, { useEffect, useId, useMemo, useRef } from 'react';
import { createPortal } from 'react-dom';
import { useViewport } from '@core/hooks/useViewport.js';
import { useMobileBackIntercept } from '@core/hooks/backNavigationStack.js';
import { Icon } from '@ui/atoms/Icon/Icon.jsx';
import { OverlayScrollArea } from '@ui/atoms/OverlayScrollArea/OverlayScrollArea.jsx';
import { NavigationDrawerHeader } from './NavigationDrawerHeader.jsx';
import { useNavigationDrawerDrag } from './useNavigationDrawerDrag.js';
import './NavigationDrawer.css';

const openDrawerStack = [];

export function NavigationDrawer({
  open = false,
  onOpen,
  onClose,
  edgeSwipeEnabled = false,
  profile = null,
  header = null,
  sections = null,
  items = null,
  activeId = '',
  onSelect,
  closeOnSelect = true,
  footer = null,
  showCloseButton = true,
  width,
  zIndex,
  inline = false,
  ariaLabel = 'Workspace navigation drawer',
  className = '',
  children,
}) {
  const drawerId = useId();
  const drawerRef = useRef(null);
  const scrimPressRef = useRef(false);
  const { isMobile } = useViewport();

  const {
    visible,
    isClosing,
    isDragging,
    dragTranslateX,
    closeStartX,
    scrimProgress,
    drawerTouchHandlers,
  } = useNavigationDrawerDrag({
    open,
    onOpen,
    onClose,
    edgeSwipeEnabled,
    inline,
    drawerRef,
  });

  useMobileBackIntercept(Boolean(open && !inline && isMobile), () => {
    onClose?.();
  });

  useEffect(() => {
    if (!open || inline) return undefined;
    openDrawerStack.push(drawerId);
    const handleKeyDown = (e) => {
      if (hasOpenMacroSuggestions(e.target)) return;
      if (e.key === 'Escape' && openDrawerStack[openDrawerStack.length - 1] === drawerId) {
        e.stopPropagation();
        onClose?.();
      }
    };
    window.addEventListener('keydown', handleKeyDown, true);
    return () => {
      const idx = openDrawerStack.lastIndexOf(drawerId);
      if (idx !== -1) openDrawerStack.splice(idx, 1);
      window.removeEventListener('keydown', handleKeyDown, true);
    };
  }, [open, inline, onClose, drawerId]);

  const normalizedSections = useMemo(() => {
    if (Array.isArray(sections) && sections.length > 0) {
      return sections.filter((s) => s && Array.isArray(s.items) && s.items.length > 0);
    }
    if (Array.isArray(items) && items.length > 0) {
      return [{ id: 'default', label: '', items }];
    }
    return [];
  }, [sections, items]);

  if (!visible && !inline) return null;

  const existingIdx = openDrawerStack.indexOf(drawerId);
  const stackOrder = existingIdx !== -1 ? existingIdx : openDrawerStack.length;
  const computedZIndex = zIndex ?? 9960 + stackOrder * 10;

  const drawerStyle = {
    '--bb-drawer-close-from-x': `${closeStartX}px`,
    ...(width
      ? { '--bb-nav-drawer-custom-width': typeof width === 'number' ? `${width}px` : width }
      : null),
    ...(!isClosing && dragTranslateX !== null
      ? { transform: `translate3d(${Math.round(dragTranslateX)}px, 0, 0)` }
      : null),
  };

  const drawerSurface = (
    <aside
      ref={drawerRef}
      role={inline ? 'navigation' : 'dialog'}
      aria-modal={inline ? undefined : 'true'}
      aria-label={ariaLabel}
      className={[
        'bb-nav-drawer',
        inline ? 'bb-nav-drawer--inline' : '',
        isDragging ? 'is-dragging' : '',
        isClosing ? 'is-closing' : '',
        className,
      ]
        .filter(Boolean)
        .join(' ')}
      style={drawerStyle}
      onPointerDown={(e) => e.stopPropagation()}
      onClick={(e) => e.stopPropagation()}
      {...(!inline ? drawerTouchHandlers : null)}
    >
      {header || (
        <NavigationDrawerHeader
          profile={profile}
          showCloseButton={showCloseButton}
          closeOnSelect={closeOnSelect}
          inline={inline}
          onClose={onClose}
        />
      )}

      <OverlayScrollArea
        className="bb-nav-drawer__body-wrap"
        viewportClassName="bb-nav-drawer__body"
      >
        {normalizedSections.map((section, secIdx) => (
          <div
            key={section.id || `sec-${secIdx}`}
            className={`bb-nav-drawer__section ${secIdx > 0 ? 'has-divider' : ''}`.trim()}
          >
            {section.label && (
              <div className="bb-nav-drawer__section-label">{section.label}</div>
            )}

            <div className="bb-nav-drawer__items">
              {section.items.map((item) => {
                const isActive =
                  item.active !== undefined ? Boolean(item.active) : item.id === activeId;
                const isDisabled = Boolean(item.disabled);
                const badgeText =
                  item.badge !== undefined &&
                  item.badge !== null &&
                  item.badge !== '' &&
                  item.badge !== 0
                    ? String(item.badge)
                    : '';
                const showDot = Boolean(item.dot) && !badgeText;
                const dotTone = item.dotTone || 'primary';

                return (
                  <button
                    key={item.id}
                    type="button"
                    disabled={isDisabled}
                    aria-current={isActive ? 'page' : undefined}
                    className={[
                      'bb-nav-drawer__item',
                      isActive ? 'is-active' : '',
                      isDisabled ? 'is-disabled' : '',
                    ]
                      .filter(Boolean)
                      .join(' ')}
                    onClick={() => {
                      if (isDisabled) return;
                      if (typeof item.onClick === 'function') {
                        item.onClick(item.id, item);
                      } else {
                        onSelect?.(item.id, item);
                      }
                      if (item.closeOnSelect !== false && closeOnSelect && !inline) {
                        onClose?.();
                      }
                    }}
                  >
                    <span className="bb-nav-drawer__item-icon">
                      <Icon name={item.icon || 'sparkles'} size={20} />
                    </span>

                    <span className="bb-nav-drawer__item-text">
                      <span className="bb-nav-drawer__item-label">{item.label}</span>
                      {item.subtitle && (
                        <span className="bb-nav-drawer__item-sub">{item.subtitle}</span>
                      )}
                    </span>

                    {badgeText && (
                      <span
                        data-counter={/^\d+$/.test(badgeText) || undefined}
                        className={`bb-nav-drawer__badge ${
                          item.badgeTone ? `bb-nav-drawer__badge--${item.badgeTone}` : ''
                        }`.trim()}
                      >
                        {badgeText}
                      </span>
                    )}

                    {showDot && (
                      <span
                        className={`bb-nav-drawer__dot bb-nav-drawer__dot--${dotTone}`}
                        aria-hidden="true"
                      />
                    )}
                  </button>
                );
              })}
            </div>
          </div>
        ))}

        {children}
      </OverlayScrollArea>

      {footer && <footer className="bb-nav-drawer__footer">{footer}</footer>}
    </aside>
  );

  if (inline) return drawerSurface;
  if (typeof document === 'undefined') return null;

  return createPortal(
    <div
      className={`bb-nav-drawer__scrim ${isClosing ? 'is-closing' : ''} ${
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
      {...drawerTouchHandlers}
    >
      {drawerSurface}
    </div>,
    document.body,
  );
}
