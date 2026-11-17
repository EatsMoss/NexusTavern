export const COMPACT_MAX_WIDTH = 767;
export const TABLET_TOUCH_FALLBACK_MAX_WIDTH = 1179;
export const DEFAULT_EXPANDED_DUAL_MIN_WIDTH = 1680;
export const SHORT_VIEWPORT_MAX_HEIGHT = 520;
export const KEYBOARD_OPEN_THRESHOLD_PX = 132;

const DEFAULT_CHAT_COLUMN_WIDTH = 784;
const MIN_SIDE_TOME_CLEARANCE = 448; // 400px min tome + 48px toggle clearance

/**
 * Minimum viewport width required to keep both Left & Right Tomes docked beside the chat column.
 */
export function computeDualTomeMinWidth(chatColumnMaxWidth = DEFAULT_CHAT_COLUMN_WIDTH) {
  const numericChatWidth = Number(chatColumnMaxWidth);
  const resolvedChatWidth =
    Number.isFinite(numericChatWidth) && numericChatWidth > 0
      ? numericChatWidth
      : DEFAULT_CHAT_COLUMN_WIDTH;
  return Math.max(
    DEFAULT_EXPANDED_DUAL_MIN_WIDTH,
    Math.round(resolvedChatWidth + MIN_SIDE_TOME_CLEARANCE * 2),
  );
}

/**
 * Resolves the canonical M3 Window Size Class:
 * - `'compact'` (`<= 767px`): Native smartphone shell with BottomNavBar / NavigationRail
 * - `'medium'` (`768px` up to `dualTomeMinWidth - 1`): Centered chat stage + M3 Modal Overlay Drawers with Scrim
 * - `'expanded-dual'` (`>= dualTomeMinWidth`): Full 3-column desktop workspace with both Side Tomes docked
 */
export function resolveLayoutMode(width, chatColumnMaxWidth = DEFAULT_CHAT_COLUMN_WIDTH) {
  const w = Number(width) || 0;
  if (w <= COMPACT_MAX_WIDTH) return 'compact';
  if (w < computeDualTomeMinWidth(chatColumnMaxWidth)) return 'medium';
  return 'expanded-dual';
}

/**
 * Pure viewport & visualViewport state calculator shared between runtime store and unit tests.
 */
export function computeViewportSnapshot({
  width = 1280,
  height = 800,
  visualHeight = height,
  visualOffsetTop = 0,
  visualScale = 1,
  isCoarsePointer = false,
  editableFocused = false,
  chatColumnMaxWidth = DEFAULT_CHAT_COLUMN_WIDTH,
} = {}) {
  const safeWidth = Math.max(0, Math.round(Number(width) || 0));
  const safeHeight = Math.max(0, Math.round(Number(height) || 0));
  const rawScale = Number(visualScale);
  const safeScale = Number.isFinite(rawScale) && rawScale > 0 ? rawScale : 1;
  const isPageZoomed = safeScale > 1.05;

  const rawVisualHeight = Number(visualHeight);
  // Normalize zoomed visualViewport height back to layout CSS pixels so accessibility
  // pinch-zoom never shrinks fixed 100dvh shells or falsely triggers `isKeyboardOpen`.
  const normalizedVisualHeight =
    Number.isFinite(rawVisualHeight) && rawVisualHeight > 0
      ? Math.round(isPageZoomed ? rawVisualHeight * safeScale : rawVisualHeight)
      : safeHeight;
  const safeVisualHeight =
    safeHeight > 0 ? Math.min(safeHeight, normalizedVisualHeight) : normalizedVisualHeight;
  const safeOffsetTop = isPageZoomed ? 0 : Math.max(0, Math.round(Number(visualOffsetTop) || 0));

  const layoutMode = resolveLayoutMode(safeWidth, chatColumnMaxWidth);
  const isMobile = layoutMode === 'compact';
  const isTablet = layoutMode === 'medium';

  const rawHeightDelta = Math.max(0, safeHeight - safeVisualHeight - safeOffsetTop);
  const isTouchLike = Boolean(isCoarsePointer) || safeWidth <= TABLET_TOUCH_FALLBACK_MAX_WIDTH;
  const isKeyboardOpen =
    isTouchLike &&
    rawHeightDelta >= KEYBOARD_OPEN_THRESHOLD_PX &&
    (editableFocused || (!isPageZoomed && rawHeightDelta >= 180));
  const keyboardInset = isKeyboardOpen ? rawHeightDelta : 0;

  const effectiveShellHeight = isKeyboardOpen ? safeHeight : safeVisualHeight || safeHeight;
  const isShortViewport =
    effectiveShellHeight > 0 && effectiveShellHeight <= SHORT_VIEWPORT_MAX_HEIGHT;

  return {
    width: safeWidth,
    height: safeHeight,
    visualHeight: safeVisualHeight,
    keyboardInset,
    isKeyboardOpen,
    layoutMode,
    isMobile,
    isTablet,
    isShortViewport,
    isCoarsePointer: Boolean(isCoarsePointer),
  };
}

export function snapshotsEqual(a, b) {
  if (a === b) return true;
  if (!a || !b) return false;
  return (
    a.width === b.width &&
    a.height === b.height &&
    a.visualHeight === b.visualHeight &&
    a.keyboardInset === b.keyboardInset &&
    a.isKeyboardOpen === b.isKeyboardOpen &&
    a.layoutMode === b.layoutMode &&
    a.isMobile === b.isMobile &&
    a.isTablet === b.isTablet &&
    a.isShortViewport === b.isShortViewport &&
    a.isCoarsePointer === b.isCoarsePointer
  );
}
