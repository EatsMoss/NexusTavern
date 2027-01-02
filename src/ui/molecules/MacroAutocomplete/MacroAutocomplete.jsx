import React, { useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { createPortal } from 'react-dom';
import { formatMacroSuggestion } from '@core/macros/macroCompletion.js';
import { ScrollIndicator } from '@ui/atoms/ScrollIndicator/ScrollIndicator.jsx';
import './MacroAutocomplete.css';

/** Non-modal suggestions preserve editor focus and the on-screen keyboard on every viewport. */
export function MacroAutocomplete({ controller, anchorRef, getAnchorRect }) {
  const { open, suggestions, activeIndex, setActiveIndex, select, close, listId, positioningKey } = controller;
  const surfaceRef = useRef(null);
  const listRef = useRef(null);
  const [position, setPosition] = useState(null);
  const updatePosition = useCallback(() => {
    const anchor = getAnchorRect?.() || anchorRef.current?.getBoundingClientRect();
    const surface = surfaceRef.current;
    if (!anchor || !surface) return;
    const viewport = window.visualViewport;
    const leftEdge = (viewport?.offsetLeft || 0) + 8;
    const topEdge = (viewport?.offsetTop || 0) + 8;
    const rightEdge = leftEdge + (viewport?.width || window.innerWidth) - 16;
    const bottomEdge = topEdge + (viewport?.height || window.innerHeight) - 16;
    const width = Math.min(420, rightEdge - leftEdge);
    const below = bottomEdge - anchor.bottom - 6;
    const above = anchor.top - topEdge - 6;
    const contentHeight = (surface.firstElementChild?.offsetHeight || 44) + (listRef.current?.scrollHeight || 0);
    const useAbove = below < Math.min(320, contentHeight) && above > below;
    const maxHeight = Math.max(0, Math.min(360, useAbove ? above : below));
    const height = Math.min(contentHeight, maxHeight);
    setPosition({
      left: Math.max(leftEdge, Math.min(anchor.left, rightEdge - width)),
      top: useAbove ? Math.max(topEdge, anchor.top - height - 6) : Math.max(topEdge, anchor.bottom + 6),
      width, maxHeight,
    });
  }, [anchorRef, getAnchorRect]);

  useLayoutEffect(() => {
    if (open) updatePosition();
    else setPosition(null);
  }, [open, suggestions.length, positioningKey, updatePosition]);
  useEffect(() => {
    if (!open) return undefined;
    let frame = 0;
    const schedule = () => {
      if (!frame) frame = window.requestAnimationFrame(() => { frame = 0; updatePosition(); });
    };
    const outside = (event) => {
      if (!surfaceRef.current?.contains(event.target) && !anchorRef.current?.contains(event.target)) close();
    };
    document.addEventListener('pointerdown', outside, true);
    window.addEventListener('resize', schedule);
    document.addEventListener('scroll', schedule, true);
    window.visualViewport?.addEventListener('resize', schedule);
    window.visualViewport?.addEventListener('scroll', schedule);
    return () => {
      window.cancelAnimationFrame(frame);
      document.removeEventListener('pointerdown', outside, true);
      window.removeEventListener('resize', schedule);
      document.removeEventListener('scroll', schedule, true);
      window.visualViewport?.removeEventListener('resize', schedule);
      window.visualViewport?.removeEventListener('scroll', schedule);
    };
  }, [open, close, anchorRef, updatePosition]);
  useEffect(() => {
    if (!open) return;
    const list = listRef.current;
    const row = list?.children[activeIndex];
    if (!row) return;
    if (row.offsetTop < list.scrollTop) list.scrollTop = row.offsetTop;
    else if (row.offsetTop + row.offsetHeight > list.scrollTop + list.clientHeight) {
      list.scrollTop = row.offsetTop + row.offsetHeight - list.clientHeight;
    }
  }, [open, activeIndex, suggestions.length]);

  if (!open) return null;
  return createPortal(
    <div ref={surfaceRef} className="bb-macro-autocomplete" style={{ ...position, visibility: position ? 'visible' : 'hidden' }}>
      <div className="bb-macro-autocomplete__header">Macros <span>↑ ↓ · Enter / Tab · Esc</span></div>
      <div className="bb-macro-autocomplete__list-wrap">
        <div ref={listRef} id={listId} role="listbox" data-macro-suggestions aria-label="Macro suggestions" className="bb-macro-autocomplete__list bb-scrollbar--hidden">
          {suggestions.map((entry, index) => (
            <div key={entry.name} id={`${listId}-${index}`} role="option" aria-selected={index === activeIndex}
              className={`bb-macro-autocomplete__item ${index === activeIndex ? 'is-active' : ''}`}
              onPointerMove={() => setActiveIndex(index)}
              onPointerDown={(event) => { if (event.pointerType === 'mouse') event.preventDefault(); }}
              onMouseDown={(event) => event.preventDefault()}
              onClick={() => select(entry)}>
              <code>{formatMacroSuggestion(entry)}</code>
              <span>{entry.description}</span>
            </div>
          ))}
        </div>
        <ScrollIndicator scrollRef={listRef} variant="compact" />
      </div>
    </div>, document.body,
  );
}