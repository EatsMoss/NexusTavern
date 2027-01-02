import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { buildVirtualTreeLayout, sliceVirtualTree, measureVirtualTreeSlots,
  findVirtualTreeRow, computeVirtualTreeRevealScroll } from './virtualTreeMath.js';
import './VirtualTree.css';

const EMPTY_KEYS = new Set();
const signature = (table) => table.parts.map((part) => part.node ? `${part.node.key}:${part.children ? signature(part.children) : ''}` : `s${part.spacer}`).join('|');

/** Windowed nested list that preserves existing group containers and measured row heights. */
export function VirtualTree({ nodes, scrollRef: providedScrollRef = null, renderItem, renderGroup, resetKey = '', pinnedKeys = EMPTY_KEYS, overscan = 400,
  listRef = null, metricsRef = null, slotProps = null, children = null, revealRequest = null, resetScroll = true,
  className = '', layoutOptions = null }) {
  const rootRef = useRef(null);
  const automaticScrollRef = useRef(null);
  const scrollRef = providedScrollRef || automaticScrollRef;
  useLayoutEffect(() => {
    if (providedScrollRef) return;
    let parent = rootRef.current?.parentElement;
    while (parent && !/auto|scroll/.test(getComputedStyle(parent).overflowY)) parent = parent.parentElement;
    automaticScrollRef.current = parent || document.scrollingElement;
  }, [providedScrollRef]);
  const elements = useRef(new Map());
  const callbacks = useRef(new Map());
  const frame = useRef(0);
  const observer = useRef(null);
  const measuredWidth = useRef(null);
  const needsMeasurement = useRef(true);
  const revealedRequest = useRef(null);
  const [focusedKey, setFocusedKey] = useState(null);
  const retainedKeys = useMemo(() => {
    if (!focusedKey) return pinnedKeys;
    return new Set([...pinnedKeys, focusedKey]);
  }, [pinnedKeys, focusedKey]);
  const [geometry, setGeometry] = useState(() => ({ measurements: new Map(), gap: 8, groupGap: 4, headerHeight: 42, itemHeight: 48, ...layoutOptions }));
  const [windowState, setWindowState] = useState({ scrollTop: 0, viewportHeight: 640 });
  const layout = useMemo(() => buildVirtualTreeLayout(nodes, geometry), [nodes, geometry]);
  const slice = useMemo(() => sliceVirtualTree(layout, { ...windowState, overscan, pinnedKeys: retainedKeys }), [layout, windowState, overscan, retainedKeys]);
  const signatureRef = useRef('');
  const latest = useRef(null);
  useLayoutEffect(() => { latest.current = { layout, overscan, pinnedKeys: retainedKeys }; }, [layout, overscan, retainedKeys]);
  useLayoutEffect(() => {
    if (!metricsRef) return undefined;
    metricsRef.current = () => rootRef.current
      ? measureVirtualTreeSlots(latest.current.layout, rootRef.current.getBoundingClientRect()) : new Map();
    return () => { metricsRef.current = null; };
  }, [metricsRef]);

  const measure = useCallback(() => {
    frame.current = 0;
    const scroll = scrollRef.current;
    const root = rootRef.current;
    if (!scroll || !root) return;
    const style = getComputedStyle(root);
    const token = (name, fallback) => {
      const value = parseFloat(style.getPropertyValue(name));
      return Number.isFinite(value) ? value : fallback;
    };
    const widthSignature = `${scroll.clientWidth}:${token('--bb-font-scale', 1)}:${token('--bb-list-row-height', 42)}`;
    const invalidate = measuredWidth.current !== widthSignature;
    measuredWidth.current = widthSignature;
    if (invalidate || needsMeasurement.current) setGeometry((prev) => {
      const next = { ...prev, ...layoutOptions,
        gap: layoutOptions?.gap ?? token('--bb-space-2', 8),
        groupGap: layoutOptions?.groupGap ?? token('--bb-space-1', 4),
        headerHeight: layoutOptions?.headerHeight ?? token('--bb-list-row-height', 42),
      };
      let changed = invalidate || next.gap !== prev.gap || next.groupGap !== prev.groupGap || next.headerHeight !== prev.headerHeight;
      const measurements = invalidate ? new Map() : new Map(prev.measurements);
      let sampledItem = false;
      for (const [key, element] of elements.current) {
        const height = element.getBoundingClientRect().height;
        if (height > 0 && Math.abs(height - (measurements.get(key) || 0)) > 0.5) {
          measurements.set(key, height);
          changed = true;
        }
        if (!layoutOptions?.itemHeight && !sampledItem && key.startsWith('item:') && height > 0) {
          sampledItem = true;
          if (Math.abs(prev.itemHeight - height) > 0.5) changed = true;
          next.itemHeight = height;
        }
      }
      return changed ? { ...next, measurements } : prev;
    });
    needsMeasurement.current = false;
    const scrollTop = Math.max(0, (scroll === document.scrollingElement ? 0 : scroll.getBoundingClientRect().top) - root.getBoundingClientRect().top);
    const viewportHeight = scroll.clientHeight || 640;
    const current = latest.current;
    const nextSlice = sliceVirtualTree(current.layout, { scrollTop, viewportHeight, overscan: current.overscan, pinnedKeys: current.pinnedKeys });
    const nextSignature = signature(nextSlice);
    if (signatureRef.current !== nextSignature) {
      signatureRef.current = nextSignature;
      setWindowState({ scrollTop, viewportHeight });
    }
  }, [scrollRef, layoutOptions]);
  const schedule = useCallback(() => {
    if (!frame.current) frame.current = requestAnimationFrame(measure);
  }, [measure]);
  const measuredRef = useCallback((key) => {
    if (!callbacks.current.has(key)) callbacks.current.set(key, (element) => {
      const previous = elements.current.get(key);
      if (previous) observer.current?.unobserve(previous);
      if (element) {
        elements.current.set(key, element);
        observer.current?.observe(element);
        needsMeasurement.current = true;
        schedule();
      } else elements.current.delete(key);
    });
    return callbacks.current.get(key);
  }, [schedule]);

  useLayoutEffect(() => {
    if (resetScroll && scrollRef.current) scrollRef.current.scrollTop = 0;
    signatureRef.current = '';
    measuredWidth.current = null;
    needsMeasurement.current = true;
    setFocusedKey(null);
    schedule();
  }, [resetKey, scrollRef, schedule, resetScroll]);
  useLayoutEffect(() => {
    if (!revealRequest || revealedRequest.current === revealRequest) return;
    const scroll = scrollRef.current;
    const root = rootRef.current;
    const row = findVirtualTreeRow(layout, revealRequest.key);
    if (!scroll || !root || !row) return;
    const rootOffset = root.getBoundingClientRect().top
      - (scroll === document.scrollingElement ? 0 : scroll.getBoundingClientRect().top) + scroll.scrollTop;
    const scrollTop = computeVirtualTreeRevealScroll(row, scroll.scrollTop, scroll.clientHeight, rootOffset);
    scroll.scrollTop = scrollTop;
    setWindowState({ scrollTop: Math.max(0, scrollTop - rootOffset), viewportHeight: scroll.clientHeight || 640 });
    revealedRequest.current = revealRequest;
    schedule();
  }, [revealRequest, layout, scrollRef, schedule]);
  useEffect(() => {
    const scroll = scrollRef.current;
    const scrollTarget = scroll === document.scrollingElement ? window : scroll;
    const ro = new ResizeObserver(() => {
      needsMeasurement.current = true;
      schedule();
    });
    observer.current = ro;
    if (scroll) ro.observe(scroll);
    for (const element of elements.current.values()) ro.observe(element);
    scrollTarget?.addEventListener('scroll', schedule, { passive: true });
    schedule();
    return () => {
      ro.disconnect();
      observer.current = null;
      scrollTarget?.removeEventListener('scroll', schedule);
      cancelAnimationFrame(frame.current);
      frame.current = 0;
    };
  }, [scrollRef, schedule]);
  useEffect(() => { schedule(); }, [layout, retainedKeys, schedule]);

  const render = (table, scopeId = 'root') => table.parts.map((part, index) => {
    if (!part.node) return <div key={`spacer:${index}`} className="bb-virtual-tree__spacer" style={{ height: part.spacer }} aria-hidden="true" />;
    const node = part.node;
    const props = slotProps?.(node, scopeId, positions.get(node.key)) || {};
    if (node.children) {
      const group = renderGroup(node, part.children ? render(part.children, node.key) : null, measuredRef(`header:${node.key}`));
      return <div key={node.key} data-virtual-key={node.key} {...props}>{group}</div>;
    }
    return <div key={node.key} data-virtual-key={node.key} ref={measuredRef(`item:${node.key}`)}
      {...props} className={['bb-virtual-tree__item', props.className].filter(Boolean).join(' ')}>{renderItem(node)}</div>;
  });
  const positions = useMemo(() => {
    const result = new Map();
    const indexNodes = (list) => list.forEach((node, index) => {
      result.set(node.key, index);
      if (node.children) indexNodes(node.children);
    });
    indexNodes(nodes);
    return result;
  }, [nodes]);
  return <div ref={(element) => { rootRef.current = element; if (listRef) listRef.current = element; }}
    className={['bb-virtual-tree', className].filter(Boolean).join(' ')} style={layoutOptions ? { gap: geometry.gap } : undefined}
    onFocusCapture={(event) => setFocusedKey(event.target.closest('[data-virtual-key]')?.dataset.virtualKey || null)}
    onBlurCapture={(event) => {
      if (!event.currentTarget.contains(event.relatedTarget)) setFocusedKey(null);
    }}>{children}{render(slice)}</div>;
}