export const DEFAULT_TOME_WIDTH = 550;
export const MIN_DUAL_TOME_WIDTH = 400;
export const MIN_SINGLE_TOME_WIDTH = 380;
export const MAX_STORED_TOME_WIDTH = 2400;
export const DEFAULT_CHAT_COLUMN_WIDTH = 784;
export const MIN_CHAT_COLUMN_WIDTH = 360;
export const CHAT_COLUMN_GUTTER = 18;

import { WORKSPACE_NAV_RAIL_WIDTH, WORKSPACE_PANEL_GAP } from '../session/workspaceNavigation.js';

/**
 * Pure geometry calculator for Left & Right Tomes across M3 Window Size Classes:
 * - `'expanded-dual'`: 3-column desktop stage with resizable docked Side Tomes and zero overlap.
 * - `'medium'` / `'compact'`: Centered chat stage; Side Tomes open as M3 Modal Overlay Drawers with Scrim.
 */
export function computeAdaptiveTomeGeometry({
  layoutMode,
  viewportWidth,
  leftOpen = false,
  rightOpen = false,
  leftWidth = DEFAULT_TOME_WIDTH,
  rightWidth = DEFAULT_TOME_WIDTH,
  navigationRailWidth = WORKSPACE_NAV_RAIL_WIDTH,
}) {
  const safeVw = Math.max(320, Math.round(Number(viewportWidth) || 1280));
  const railWidth = Math.max(0, Number(navigationRailWidth) || 0);
  const clampWidth = (width, min, max) => Math.max(min, Math.min(max, Number(width) || DEFAULT_TOME_WIDTH));

  if (layoutMode === 'expanded-dual') {
    const minTomeWidth = MIN_DUAL_TOME_WIDTH;
    const maxInset = Math.floor((safeVw - MIN_CHAT_COLUMN_WIDTH - CHAT_COLUMN_GUTTER * 2) / 2);
    const maxLeftTomeWidth = Math.max(minTomeWidth, maxInset - railWidth - WORKSPACE_PANEL_GAP * 2);
    const maxRightTomeWidth = Math.max(minTomeWidth, maxInset - WORKSPACE_PANEL_GAP * 2);
    const effectiveLeftWidth = clampWidth(leftWidth, minTomeWidth, maxLeftTomeWidth);
    const effectiveRightWidth = clampWidth(rightWidth, minTomeWidth, maxRightTomeWidth);
    return {
      minTomeWidth,
      maxLeftTomeWidth,
      maxRightTomeWidth,
      effectiveLeftWidth,
      effectiveRightWidth,
      leftTomeInset: leftOpen ? effectiveLeftWidth : 0,
      rightTomeInset: rightOpen ? effectiveRightWidth : 0,
      allowResize: true,
      isOverlayDrawer: false,
    };
  }

  const maxRightTomeWidth = Math.floor(safeVw * 0.86) - WORKSPACE_PANEL_GAP * 2;
  const maxLeftTomeWidth = Math.max(0, maxRightTomeWidth - railWidth);
  const minTomeWidth = Math.min(MIN_SINGLE_TOME_WIDTH, maxLeftTomeWidth);
  return {
    minTomeWidth,
    maxLeftTomeWidth,
    maxRightTomeWidth,
    effectiveLeftWidth: clampWidth(leftWidth, minTomeWidth, maxLeftTomeWidth),
    effectiveRightWidth: clampWidth(rightWidth, minTomeWidth, maxRightTomeWidth),
    leftTomeInset: 0,
    rightTomeInset: 0,
    allowResize: layoutMode === 'medium',
    isOverlayDrawer: true,
  };
}

/**
 * Pure state-transition resolver when the browser window crosses an M3 Size Class boundary.
 * Below `expanded-dual`, both side tomes collapse so the chat remains centered without a scrim
 * covering the screen; returning to `expanded-dual` restores the user's docked desktop panes.
 */
export function resolveModeTransitionPanes({
  prevMode,
  nextMode,
  leftOpen,
  rightOpen,
  desktopPanes,
}) {
  if (prevMode === nextMode) {
    return { leftOpen, rightOpen };
  }

  if (nextMode !== 'expanded-dual') {
    return { leftOpen: false, rightOpen: false };
  }

  return {
    leftOpen: Boolean(desktopPanes?.leftOpen),
    rightOpen: Boolean(desktopPanes?.rightOpen),
  };
}
