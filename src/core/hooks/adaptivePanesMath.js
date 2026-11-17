export const DEFAULT_TOME_WIDTH = 550;
export const MIN_DUAL_TOME_WIDTH = 400;
export const MIN_SINGLE_TOME_WIDTH = 380;
export const MODAL_DRAWER_MAX_WIDTH = 460;
export const MAX_STORED_TOME_WIDTH = 2400;
export const DEFAULT_CHAT_COLUMN_WIDTH = 784;

const TOME_TOGGLE_CLEARANCE = 52; // 8px from tome edge + 36px toggle button + 8px gap to chat edge

/**
 * Pure geometry calculator for Left & Right Tomes across M3 Window Size Classes:
 * - `'expanded-dual'`: 3-column desktop stage with resizable docked Side Tomes and zero overlap.
 * - `'medium'` / `'compact'`: Centered chat stage; Side Tomes open as M3 Modal Overlay Drawers with Scrim.
 */
export function computeAdaptiveTomeGeometry({
  layoutMode,
  viewportWidth,
  chatColumnMaxWidth = DEFAULT_CHAT_COLUMN_WIDTH,
  leftOpen = false,
  rightOpen = false,
  leftWidth = DEFAULT_TOME_WIDTH,
  rightWidth = DEFAULT_TOME_WIDTH,
}) {
  const safeVw = Math.max(320, Math.round(Number(viewportWidth) || 1280));
  const rawChatMax = Number(chatColumnMaxWidth);
  const resolvedChatWidth =
    Number.isFinite(rawChatMax) && rawChatMax >= 480 ? rawChatMax : DEFAULT_CHAT_COLUMN_WIDTH;

  if (layoutMode === 'expanded-dual') {
    const minTomeWidth = MIN_DUAL_TOME_WIDTH;
    const maxTomeWidth = Math.max(
      minTomeWidth,
      Math.floor((safeVw - resolvedChatWidth) / 2) - TOME_TOGGLE_CLEARANCE,
    );
    const effectiveLeftWidth = Math.max(minTomeWidth, Math.min(maxTomeWidth, leftWidth));
    const effectiveRightWidth = Math.max(minTomeWidth, Math.min(maxTomeWidth, rightWidth));
    return {
      minTomeWidth,
      maxTomeWidth,
      effectiveLeftWidth,
      effectiveRightWidth,
      leftTomeInset: leftOpen ? effectiveLeftWidth : 0,
      rightTomeInset: rightOpen ? effectiveRightWidth : 0,
      allowResize: true,
      isOverlayDrawer: false,
    };
  }

  const drawerWidth = Math.min(MODAL_DRAWER_MAX_WIDTH, Math.round(safeVw * 0.86));
  return {
    minTomeWidth: MIN_SINGLE_TOME_WIDTH,
    maxTomeWidth: drawerWidth,
    effectiveLeftWidth: drawerWidth,
    effectiveRightWidth: drawerWidth,
    leftTomeInset: 0,
    rightTomeInset: 0,
    allowResize: false,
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
