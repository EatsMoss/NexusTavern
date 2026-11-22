import { useEffect, useMemo, useSyncExternalStore } from 'react';
import {
  COMPACT_MAX_WIDTH,
  TABLET_TOUCH_FALLBACK_MAX_WIDTH,
  DEFAULT_EXPANDED_DUAL_MIN_WIDTH,
  SHORT_VIEWPORT_MAX_HEIGHT,
  KEYBOARD_OPEN_THRESHOLD_PX,
  computeDualTomeMinWidth,
  resolveLayoutMode,
  computeViewportSnapshot,
  shouldBlockKeyboardOverscroll,
  snapshotsEqual,
} from './viewportMath.js';

export {
  COMPACT_MAX_WIDTH,
  TABLET_TOUCH_FALLBACK_MAX_WIDTH,
  DEFAULT_EXPANDED_DUAL_MIN_WIDTH,
  SHORT_VIEWPORT_MAX_HEIGHT,
  KEYBOARD_OPEN_THRESHOLD_PX,
  computeDualTomeMinWidth,
  resolveLayoutMode,
  computeViewportSnapshot,
  shouldBlockKeyboardOverscroll,
};

const NON_TEXT_INPUT_TYPES = new Set([
  'button',
  'checkbox',
  'radio',
  'range',
  'submit',
  'reset',
  'file',
  'color',
]);

function isEditableElementFocused(doc) {
  const el = doc?.activeElement;
  if (!el) return false;
  const tag = String(el.tagName || '').toUpperCase();
  if (tag === 'TEXTAREA') return true;
  if (tag === 'INPUT') {
    return !NON_TEXT_INPUT_TYPES.has(String(el.type || 'text').toLowerCase());
  }
  return Boolean(el.isContentEditable);
}

const SERVER_SNAPSHOT = Object.freeze(computeViewportSnapshot());

let cachedSnapshot = null;
const listeners = new Set();
let teardownGlobalListeners = null;

function readBrowserSnapshot() {
  if (typeof window === 'undefined') return SERVER_SNAPSHOT;
  const vv = window.visualViewport;
  const coarseMql =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse), (hover: none)')
      : null;

  return computeViewportSnapshot({
    width: window.innerWidth,
    height: window.innerHeight,
    visualHeight: vv ? vv.height : window.innerHeight,
    visualOffsetTop: vv ? vv.offsetTop : 0,
    visualScale: vv ? vv.scale : 1,
    isCoarsePointer: Boolean(coarseMql?.matches),
    editableFocused: typeof document !== 'undefined' ? isEditableElementFocused(document) : false,
  });
}

function syncRootViewportAttributes(snap) {
  if (typeof document === 'undefined' || !document.documentElement) return;
  const root = document.documentElement;
  root.setAttribute('data-layout-mode', snap.layoutMode);
  if (snap.isShortViewport) root.setAttribute('data-short-viewport', 'true');
  else root.removeAttribute('data-short-viewport');

  if (snap.isKeyboardOpen) root.setAttribute('data-keyboard-open', 'true');
  else root.removeAttribute('data-keyboard-open');

  if (snap.isCoarsePointer) root.setAttribute('data-coarse-pointer', 'true');
  else root.removeAttribute('data-coarse-pointer');

  root.style.setProperty('--bb-visual-viewport-height', `${snap.visualHeight}px`);
  root.style.setProperty('--bb-visual-viewport-offset-top', `${snap.visualOffsetTop || 0}px`);
  root.style.setProperty('--bb-keyboard-inset', `${snap.keyboardInset}px`);
}

function findVerticalScrollAncestor(startTarget) {
  if (typeof window === 'undefined' || !startTarget || startTarget.nodeType !== 1) {
    return null;
  }
  let el = startTarget;
  const docBody = document.body;
  const docRoot = document.documentElement;
  while (el && el !== docBody && el !== docRoot) {
    const tag = el.tagName;
    if (tag === 'TEXTAREA') {
      return el.scrollHeight > el.clientHeight + 1 ? el : null;
    }
    const style = window.getComputedStyle(el);
    const overflowY = style.overflowY;
    if (
      (overflowY === 'auto' || overflowY === 'scroll' || overflowY === 'overlay') &&
      el.scrollHeight > el.clientHeight + 1
    ) {
      return el;
    }
    el = el.parentElement;
  }
  return null;
}

function isGestureExemptTarget(target) {
  if (!target || target.nodeType !== 1) return false;
  const tag = target.tagName;
  if (tag === 'INPUT' && String(target.type || '').toLowerCase() === 'range') {
    return true;
  }
  if (target.isContentEditable) return true;
  if (typeof target.closest === 'function') {
    if (
      target.closest(
        '[contenteditable="true"], .bb-bottom-sheet, .bb-tl-canvas, .bb-crop-stage',
      )
    ) {
      return true;
    }
  }
  return false;
}

function ensureGlobalViewportStore() {
  if (typeof window === 'undefined') return;
  if (cachedSnapshot === null) {
    cachedSnapshot = readBrowserSnapshot();
    syncRootViewportAttributes(cachedSnapshot);
  }
  if (teardownGlobalListeners) return;

  let rafId = null;
  const applyLiveUpdate = () => {
    const vv = window.visualViewport;
    const isZoomed = (vv?.scale || 1) > 1.05;
    const next = readBrowserSnapshot();
    if (next.isKeyboardOpen && !isZoomed && (window.scrollY !== 0 || window.scrollX !== 0)) {
      window.scrollTo(0, 0);
    }
    // Sync CSS viewport offset/height immediately so fixed shells never lag behind iOS keyboard pan
    if (
      cachedSnapshot &&
      (cachedSnapshot.visualHeight !== next.visualHeight ||
        cachedSnapshot.visualOffsetTop !== next.visualOffsetTop)
    ) {
      syncRootViewportAttributes(next);
    }
    if (!snapshotsEqual(cachedSnapshot, next)) {
      cachedSnapshot = next;
      syncRootViewportAttributes(next);
      listeners.forEach((fn) => fn());
    }
  };

  const scheduleUpdate = () => {
    if (rafId !== null) return;
    rafId = window.requestAnimationFrame(() => {
      rafId = null;
      applyLiveUpdate();
    });
  };

  let touchStartPoint = null;
  const handleTouchStart = (e) => {
    if (!cachedSnapshot?.isKeyboardOpen || e.touches.length !== 1) {
      touchStartPoint = null;
      return;
    }
    const t = e.touches[0];
    touchStartPoint = {
      x: t.clientX,
      y: t.clientY,
      exempt: isGestureExemptTarget(e.target),
      scrollEl: findVerticalScrollAncestor(e.target),
    };
  };

  const handleTouchMove = (e) => {
    if (!touchStartPoint || !cachedSnapshot?.isKeyboardOpen) return;
    if (touchStartPoint.exempt || e.touches.length !== 1) return;
    const vv = window.visualViewport;
    const isPageZoomed = (vv?.scale || 1) > 1.05;
    const t = e.touches[0];
    const deltaX = t.clientX - touchStartPoint.x;
    const deltaY = t.clientY - touchStartPoint.y;
    const scrollEl = touchStartPoint.scrollEl;

    const shouldBlock = shouldBlockKeyboardOverscroll({
      isKeyboardOpen: true,
      isPageZoomed,
      touchCount: e.touches.length,
      deltaX,
      deltaY,
      hasScrollableAncestor: Boolean(scrollEl),
      scrollTop: scrollEl ? scrollEl.scrollTop : 0,
      clientHeight: scrollEl ? scrollEl.clientHeight : 0,
      scrollHeight: scrollEl ? scrollEl.scrollHeight : 0,
    });

    if (shouldBlock && e.cancelable) {
      e.preventDefault();
    }
  };

  const handleTouchEnd = () => {
    touchStartPoint = null;
  };

  const vv = window.visualViewport;
  const coarseMql =
    typeof window.matchMedia === 'function'
      ? window.matchMedia('(pointer: coarse), (hover: none)')
      : null;

  window.addEventListener('resize', scheduleUpdate, { passive: true });
  window.addEventListener('scroll', applyLiveUpdate, { passive: true });
  window.addEventListener('orientationchange', scheduleUpdate, { passive: true });
  document.addEventListener('focusin', scheduleUpdate, true);
  document.addEventListener('focusout', scheduleUpdate, true);
  document.addEventListener('touchstart', handleTouchStart, { passive: true });
  document.addEventListener('touchmove', handleTouchMove, { passive: false });
  document.addEventListener('touchend', handleTouchEnd, { passive: true });
  document.addEventListener('touchcancel', handleTouchEnd, { passive: true });
  vv?.addEventListener('resize', applyLiveUpdate, { passive: true });
  vv?.addEventListener('scroll', applyLiveUpdate, { passive: true });
  coarseMql?.addEventListener?.('change', scheduleUpdate);

  teardownGlobalListeners = () => {
    window.removeEventListener('resize', scheduleUpdate);
    window.removeEventListener('scroll', applyLiveUpdate);
    window.removeEventListener('orientationchange', scheduleUpdate);
    document.removeEventListener('focusin', scheduleUpdate, true);
    document.removeEventListener('focusout', scheduleUpdate, true);
    document.removeEventListener('touchstart', handleTouchStart);
    document.removeEventListener('touchmove', handleTouchMove);
    document.removeEventListener('touchend', handleTouchEnd);
    document.removeEventListener('touchcancel', handleTouchEnd);
    vv?.removeEventListener('resize', applyLiveUpdate);
    vv?.removeEventListener('scroll', applyLiveUpdate);
    coarseMql?.removeEventListener?.('change', scheduleUpdate);
    if (rafId !== null) window.cancelAnimationFrame(rafId);
    teardownGlobalListeners = null;
  };
}

function subscribeViewport(listener) {
  ensureGlobalViewportStore();
  listeners.add(listener);
  return () => {
    listeners.delete(listener);
    if (listeners.size === 0 && teardownGlobalListeners) {
      teardownGlobalListeners();
    }
  };
}

function getViewportSnapshot() {
  if (typeof window === 'undefined') return SERVER_SNAPSHOT;
  if (cachedSnapshot === null) {
    cachedSnapshot = readBrowserSnapshot();
    syncRootViewportAttributes(cachedSnapshot);
  }
  return cachedSnapshot;
}

export function useViewport(options = undefined) {
  const base = useSyncExternalStore(
    subscribeViewport,
    getViewportSnapshot,
    () => SERVER_SNAPSHOT,
  );

  const customChatWidth = options?.chatColumnMaxWidth;
  const resolvedLayoutMode = useMemo(() => {
    if (customChatWidth === undefined || customChatWidth === null) {
      return base.layoutMode;
    }
    return resolveLayoutMode(base.width, customChatWidth);
  }, [base.layoutMode, base.width, customChatWidth]);

  useEffect(() => {
    if (customChatWidth === undefined || customChatWidth === null) return;
    if (typeof document !== 'undefined' && document.documentElement) {
      document.documentElement.setAttribute('data-layout-mode', resolvedLayoutMode);
    }
  }, [customChatWidth, resolvedLayoutMode]);

  return resolvedLayoutMode === base.layoutMode
    ? base
    : { ...base, layoutMode: resolvedLayoutMode };
}

