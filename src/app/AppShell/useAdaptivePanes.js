import { useState, useEffect, useCallback, useMemo, useRef } from 'react';
import { resolveLayoutMode } from '@core/hooks/useViewport.js';
import { COMPACT_MAX_WIDTH } from '@core/hooks/viewportMath.js';
import { resolveWorkspaceWidth } from '@core/session/workspaceNavigation.js';
import {
  DEFAULT_TOME_WIDTH,
  MIN_SINGLE_TOME_WIDTH,
  MAX_STORED_TOME_WIDTH,
  DEFAULT_CHAT_COLUMN_WIDTH,
  computeAdaptiveTomeGeometry,
  resolveModeTransitionPanes,
} from '@core/hooks/adaptivePanesMath.js';
import { hasOpenTopLayerOverlay } from './useWorkspaceSheetDismiss.js';

export {
  DEFAULT_TOME_WIDTH,
  MIN_SINGLE_TOME_WIDTH,
  MAX_STORED_TOME_WIDTH,
  DEFAULT_CHAT_COLUMN_WIDTH,
};

function applySideChange(curr, side, nextOpen, mode, desktopPanesRef) {
  const isLeft = side === 'left';

  if (mode === 'expanded-dual') {
    const next = isLeft ? { ...curr, leftOpen: nextOpen } : { ...curr, rightOpen: nextOpen };
    desktopPanesRef.current = next;
    return curr.leftOpen === next.leftOpen && curr.rightOpen === next.rightOpen ? curr : next;
  }

  // In overlay drawer mode (`medium`), opening one side closes the opposite drawer cleanly
  const nextLeft = isLeft ? nextOpen : nextOpen ? false : curr.leftOpen;
  const nextRight = !isLeft ? nextOpen : nextOpen ? false : curr.rightOpen;

  return curr.leftOpen === nextLeft && curr.rightOpen === nextRight
    ? curr
    : { leftOpen: nextLeft, rightOpen: nextRight };
}

export function useAdaptivePanes({
  viewportWidth,
  chatColumnMaxWidth = DEFAULT_CHAT_COLUMN_WIDTH,
  initialLeftOpen = true,
  initialRightOpen = true,
  leftWidth,
  rightWidth,
}) {
  const layoutMode = useMemo(
    () => resolveLayoutMode(
      viewportWidth <= COMPACT_MAX_WIDTH ? viewportWidth : Math.max(COMPACT_MAX_WIDTH + 1, resolveWorkspaceWidth(viewportWidth)),
      chatColumnMaxWidth,
    ),
    [viewportWidth, chatColumnMaxWidth],
  );

  const desktopPanesRef = useRef({
    leftOpen: Boolean(initialLeftOpen),
    rightOpen: Boolean(initialRightOpen),
  });
  const layoutModeRef = useRef(layoutMode);
  layoutModeRef.current = layoutMode;

  const [panes, setPanes] = useState(() =>
    resolveModeTransitionPanes({
      prevMode: 'expanded-dual',
      nextMode: layoutMode,
      leftOpen: Boolean(initialLeftOpen),
      rightOpen: Boolean(initialRightOpen),
      desktopPanes: desktopPanesRef.current,
    }),
  );

  const prevModeRef = useRef(layoutMode);
  useEffect(() => {
    const prevMode = prevModeRef.current;
    if (prevMode === layoutMode) return;
    prevModeRef.current = layoutMode;

    setPanes((curr) =>
      resolveModeTransitionPanes({
        prevMode,
        nextMode: layoutMode,
        leftOpen: curr.leftOpen,
        rightOpen: curr.rightOpen,
        desktopPanes: desktopPanesRef.current,
      }),
    );
  }, [layoutMode]);

  const setLeftOpen = useCallback((updater) => {
    setPanes((curr) => {
      const nextOpen = Boolean(typeof updater === 'function' ? updater(curr.leftOpen) : updater);
      return applySideChange(curr, 'left', nextOpen, layoutModeRef.current, desktopPanesRef);
    });
  }, []);

  const setRightOpen = useCallback((updater) => {
    setPanes((curr) => {
      const nextOpen = Boolean(typeof updater === 'function' ? updater(curr.rightOpen) : updater);
      return applySideChange(curr, 'right', nextOpen, layoutModeRef.current, desktopPanesRef);
    });
  }, []);

  const closeDrawers = useCallback(() => {
    setPanes((curr) =>
      !curr.leftOpen && !curr.rightOpen ? curr : { leftOpen: false, rightOpen: false },
    );
  }, []);

  const hydrateDesktopPanes = useCallback((srvLeftOpen, srvRightOpen) => {
    desktopPanesRef.current = {
      leftOpen: Boolean(srvLeftOpen),
      rightOpen: Boolean(srvRightOpen),
    };
    setPanes(
      resolveModeTransitionPanes({
        prevMode: 'expanded-dual',
        nextMode: layoutModeRef.current,
        leftOpen: Boolean(srvLeftOpen),
        rightOpen: Boolean(srvRightOpen),
        desktopPanes: desktopPanesRef.current,
      }),
    );
  }, []);

  useEffect(() => {
    if (layoutMode !== 'medium' || (!panes.leftOpen && !panes.rightOpen)) return undefined;
    const handleKeyDown = (e) => {
      if (e.key !== 'Escape' || e.defaultPrevented || hasOpenTopLayerOverlay()) return;
      e.stopPropagation();
      closeDrawers();
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, [layoutMode, panes.leftOpen, panes.rightOpen, closeDrawers]);

  const geometry = useMemo(
    () =>
      computeAdaptiveTomeGeometry({
        layoutMode,
        viewportWidth: layoutMode === 'compact' ? viewportWidth : resolveWorkspaceWidth(viewportWidth),
        chatColumnMaxWidth,
        leftOpen: panes.leftOpen,
        rightOpen: panes.rightOpen,
        leftWidth,
        rightWidth,
      }),
    [
      layoutMode,
      viewportWidth,
      chatColumnMaxWidth,
      panes.leftOpen,
      panes.rightOpen,
      leftWidth,
      rightWidth,
    ],
  );

  return {
    layoutMode,
    leftOpen: panes.leftOpen,
    rightOpen: panes.rightOpen,
    setLeftOpen,
    setRightOpen,
    closeDrawers,
    hydrateDesktopPanes,
    desktopPanesRef,
    ...geometry,
    // Docked panels now occupy the flex layout instead of overlaying the central stage.
    leftTomeInset: 0,
    rightTomeInset: 0,
  };
}
