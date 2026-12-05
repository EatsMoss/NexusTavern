export const WORKSPACE_NAV_RAIL_WIDTH = 64;
export const WORKSPACE_PANEL_GAP = 8;

const LEFT_PAGE_IDS = new Set(['characters', 'chats', 'worldinfo', 'media', 'extensions', 'aiconfig', 'usersettings']);
const RIGHT_PAGE_IDS = new Set(['selected', 'advanced']);
const MOVED_PAGE_IDS = new Set(['worldinfo', 'media', 'extensions', 'aiconfig']);

export function resolveWorkspaceWidth(viewportWidth) {
  // Outer margins plus three gutters between the rail and three desktop panels.
  return Math.max(0, Number(viewportWidth) - WORKSPACE_NAV_RAIL_WIDTH - WORKSPACE_PANEL_GAP * 5);
}

export function resolveLeftPageOpen(currentPageId, selectedPageId, isOpen) {
  return currentPageId !== selectedPageId || !isOpen;
}

export function normalizeWorkspacePages(raw) {
  return {
    leftTab: MOVED_PAGE_IDS.has(raw.rightTab)
      ? raw.rightTab
      : LEFT_PAGE_IDS.has(raw.leftTab) ? raw.leftTab : 'chats',
    rightTab: RIGHT_PAGE_IDS.has(raw.rightTab) ? raw.rightTab : 'selected',
  };
}