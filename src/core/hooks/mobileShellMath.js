export const MOBILE_NAV_TAB_IDS = Object.freeze([
  'chat',
  'characters',
  'chats',
  'card',
  'prompts',
  'worldinfo',
  'media',
  'plugins',
  'settings',
]);

/**
 * Formats a concise, human-readable active branch/chat subtitle for `MobileTopAppBar`.
 * Normalizes both SillyTavern branch filename conventions:
 * - `<base> - Branch #<N>.jsonl`
 * - `Branch #<N> - <base>.jsonl`
 */
export function formatMobileChatSubtitle({
  activeChatFile = '',
  hasActiveCharacter = false,
  isSwitchingCharacter = false,
} = {}) {
  if (!hasActiveCharacter) {
    return 'Open menu to pick a character';
  }
  if (isSwitchingCharacter) {
    return 'Loading chat...';
  }
  const stem = String(activeChatFile || '')
    .replace(/\.jsonl$/i, '')
    .trim();
  if (!stem) {
    return 'Greeting preview · Tap to view chats';
  }

  const suffixMatch = stem.match(/^(.+?)\s*-\s*Branch\s*#(\d+)$/i);
  if (suffixMatch) {
    return `Branch #${suffixMatch[2]} · ${suffixMatch[1].trim()}`;
  }

  const prefixMatch = stem.match(/^Branch\s*#(\d+)\s*-\s*(.+)$/i);
  if (prefixMatch) {
    return `Branch #${prefixMatch[1]} · ${prefixMatch[2].trim()}`;
  }

  return stem;
}

/**
 * Determines when edge-swipe opening of the mobile `NavigationDrawer` should be active.
 */
export function shouldAllowMobileDrawerEdgeSwipe({
  hasActiveFullScreenEditor = false,
  mobileTab = 'chat',
  timelinesOpen = false,
} = {}) {
  if (hasActiveFullScreenEditor) return false;
  if (mobileTab === 'chat' && timelinesOpen) return false;
  return true;
}

/**
 * Resolves the highest-priority dismissal / navigation step when the user triggers
 * the mobile OS Back button / gesture (`popstate`) in `compact` mode.
 *
 * Returns `null` when already at the root `Chat` surface with nothing open.
 */
export function resolveMobileBackAction({
  mobileDrawerOpen = false,
  chatBranchesOpen = false,
  viewMode = 'tavern',
  activeWorkspaceSheetKind = null,
  mobileTab = 'chat',
  timelinesOpen = false,
  activeSheetScreen = 'definitions',
  activePluginId = null,
} = {}) {
  if (mobileDrawerOpen) {
    return 'close-drawer';
  }
  if (chatBranchesOpen) {
    return 'close-chat-branches';
  }
  if (viewMode === 'sandbox') {
    return 'exit-sandbox';
  }
  if (activeWorkspaceSheetKind && activeWorkspaceSheetKind !== 'expandedCharacter') {
    return 'close-workspace-sheet';
  }
  if (mobileTab === 'chat' && timelinesOpen) {
    return 'close-timelines';
  }
  if (mobileTab === 'card' && activeSheetScreen === 'advanced') {
    return 'exit-card-advanced';
  }
  if (mobileTab === 'plugins' && activePluginId) {
    return 'exit-plugin-subscreen';
  }
  if (mobileTab !== 'chat') {
    return 'return-to-chat';
  }
  return null;
}
