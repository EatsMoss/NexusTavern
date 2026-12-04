export const WORKSPACE_NAV_RAIL_WIDTH = 80;
export const WORKSPACE_PANEL_GAP = 8;

const LEFT_PAGE_IDS = new Set(['characters', 'chats', 'media', 'extensions', 'usersettings', 'worldinfo']);
const RIGHT_PAGE_IDS = new Set(['selected', 'aiconfig']);
const MOVED_PAGE_IDS = new Set(['media', 'extensions']);

export function resolveWorkspaceWidth(viewportWidth) {
  // Outer margins plus three gutters between the rail and three desktop panels.
  return Math.max(0, Number(viewportWidth) - WORKSPACE_NAV_RAIL_WIDTH - WORKSPACE_PANEL_GAP * 5);
}

export function normalizeWorkspacePages(raw) {
  return {
    leftTab: MOVED_PAGE_IDS.has(raw.rightTab)
      ? raw.rightTab
      : LEFT_PAGE_IDS.has(raw.leftTab) ? raw.leftTab : 'chats',
    rightTab: RIGHT_PAGE_IDS.has(raw.rightTab) ? raw.rightTab : 'selected',
  };
}