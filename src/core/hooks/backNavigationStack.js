import { useEffect, useId, useRef } from 'react';

const overlayStack = [];
let fallbackHandler = null;
let guardArmed = false;
let suppressNextPopCount = 0;
let listenerInstalled = false;
let mobileGuardEnabled = false;

/**
 * Pure LIFO stack helpers (exported for unit tests).
 */
export function createBackStackController() {
  const entries = [];

  return {
    register(id, onBack) {
      const existingIdx = entries.findIndex((item) => item.id === id);
      if (existingIdx !== -1) {
        entries.splice(existingIdx, 1);
      }
      entries.push({ id, onBack });
      return () => {
        const idx = entries.findIndex((item) => item.id === id);
        if (idx !== -1) {
          entries.splice(idx, 1);
        }
      };
    },
    size() {
      return entries.length;
    },
    popTop() {
      if (entries.length === 0) return false;
      const top = entries[entries.length - 1];
      if (typeof top?.onBack === 'function') {
        const handled = top.onBack();
        if (handled !== false) return true;
      }
      return false;
    },
  };
}

function armHistoryGuard() {
  if (typeof window === 'undefined' || !window.history || guardArmed) return;
  try {
    const currentState =
      window.history.state && typeof window.history.state === 'object'
        ? window.history.state
        : {};
    window.history.pushState({ ...currentState, nexusBackTrap: true }, '');
    guardArmed = true;
  } catch {
    // Ignore restricted history contexts
  }
}

function disarmHistoryGuard() {
  if (typeof window === 'undefined' || !window.history || !guardArmed) return;
  guardArmed = false;
  if (window.history.state?.nexusBackTrap) {
    suppressNextPopCount += 1;
    try {
      window.history.back();
    } catch {
      suppressNextPopCount = Math.max(0, suppressNextPopCount - 1);
    }
  }
}

function handleGlobalPopState() {
  if (suppressNextPopCount > 0) {
    suppressNextPopCount -= 1;
    return;
  }

  guardArmed = false;

  // 1. Topmost open modal / bottom sheet / picker / menu / drawer
  if (overlayStack.length > 0) {
    const top = overlayStack[overlayStack.length - 1];
    top.onBack?.();
    if (mobileGuardEnabled || overlayStack.length > 0) {
      armHistoryGuard();
    }
    return;
  }

  // 2. Mobile shell navigation fallback (drawer, sub-screens, tabs)
  if (typeof fallbackHandler === 'function') {
    fallbackHandler();
  }

  // 3. Always re-arm on smartphones so hardware/gesture Back never closes the page
  if (mobileGuardEnabled) {
    armHistoryGuard();
  }
}

function ensurePopStateListener() {
  if (listenerInstalled || typeof window === 'undefined') return;
  window.addEventListener('popstate', handleGlobalPopState);
  listenerInstalled = true;

  // Browsers require at least one user gesture before history entries reliably trap Back-exit;
  // also arm immediately and re-verify on the first pointer/touch interaction if needed.
  const ensureArmedOnInteraction = () => {
    if ((mobileGuardEnabled || overlayStack.length > 0) && !guardArmed) {
      armHistoryGuard();
    }
  };

  window.addEventListener('pointerdown', ensureArmedOnInteraction, { passive: true, capture: true });
  window.addEventListener('touchstart', ensureArmedOnInteraction, { passive: true, capture: true });
}

/**
 * Registers a dismissible UI layer (Modal, BottomSheet, Picker, Dropdown, Lightbox, Drawer)
 * in the mobile hardware/gesture Back LIFO stack.
 */
export function useMobileBackIntercept(active, onBack) {
  const layerId = useId();
  const onBackRef = useRef(onBack);
  onBackRef.current = onBack;

  useEffect(() => {
    if (!active || typeof window === 'undefined') return undefined;

    ensurePopStateListener();
    const entry = {
      id: layerId,
      onBack: () => onBackRef.current?.(),
    };
    const existingIdx = overlayStack.findIndex((item) => item.id === layerId);
    if (existingIdx !== -1) overlayStack.splice(existingIdx, 1);
    overlayStack.push(entry);

    armHistoryGuard();

    return () => {
      const idx = overlayStack.findIndex((item) => item.id === layerId);
      if (idx !== -1) {
        overlayStack.splice(idx, 1);
      }
      if (!mobileGuardEnabled && overlayStack.length === 0) {
        disarmHistoryGuard();
      }
    };
  }, [active, layerId]);
}

/**
 * Keeps a persistent root history sentinel armed while in smartphone/mobile mode
 * so OS Back gestures close overlays/subscreens and never exit the page.
 */
export function useMobileRootBackShield(enabled, onFallbackBack) {
  const fallbackRef = useRef(onFallbackBack);
  fallbackRef.current = onFallbackBack;

  useEffect(() => {
    if (!enabled || typeof window === 'undefined') {
      mobileGuardEnabled = false;
      fallbackHandler = null;
      if (overlayStack.length === 0) {
        disarmHistoryGuard();
      }
      return undefined;
    }

    ensurePopStateListener();
    mobileGuardEnabled = true;
    fallbackHandler = () => fallbackRef.current?.();
    armHistoryGuard();

    return () => {
      mobileGuardEnabled = false;
      fallbackHandler = null;
      if (overlayStack.length === 0) {
        disarmHistoryGuard();
      }
    };
  }, [enabled]);
}
