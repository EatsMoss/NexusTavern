import { useState, useEffect, useCallback, useRef } from 'react';
import {
  MOBILE_NAV_TAB_IDS,
  resolveMobileBackAction,
  shouldAllowMobileDrawerEdgeSwipe,
} from '@core/hooks/mobileShellMath.js';
import { useMobileRootBackShield } from '@core/hooks/backNavigationStack.js';

/**
 * Coordinates smartphone (`compact` <= 767px) slide-out `NavigationDrawer`, direct destination
 * screens, quick `Chats & Branches` BottomSheet, and Android/iOS hardware/gesture Back (`popstate`).
 */
export function useMobileNavigation({
  layoutMode,
  viewMode = 'tavern',
  setViewMode,
  activeWorkspaceSheetKind = null,
  requestCloseActiveWorkspaceSheet,
  timelinesOpen = false,
  onCloseTimelines,
  activeSheetScreen = 'definitions',
  setActiveSheetScreen,
  sheetExpanded = false,
  setSheetExpanded,
  runWithWorkspaceUnsavedGuard,
  onRefreshChatBranches,
}) {
  const isCompact = layoutMode === 'compact';
  const [mobileTab, setMobileTabState] = useState('chat');
  const [mobileDrawerOpen, setMobileDrawerOpen] = useState(false);
  const [activePluginId, setActivePluginId] = useState(null);
  const [chatBranchesOpen, setChatBranchesOpen] = useState(false);

  // Close desktop-only dual-pane expanded sheet & mobile overlays when crossing layout boundaries
  useEffect(() => {
    if (isCompact && sheetExpanded) {
      setSheetExpanded(false);
    }
    if (!isCompact) {
      if (chatBranchesOpen) setChatBranchesOpen(false);
      if (mobileDrawerOpen) setMobileDrawerOpen(false);
    }
  }, [isCompact, sheetExpanded, setSheetExpanded, chatBranchesOpen, mobileDrawerOpen]);

  const openMobileDrawer = useCallback(() => {
    setMobileDrawerOpen(true);
  }, []);

  const closeMobileDrawer = useCallback(() => {
    setMobileDrawerOpen(false);
  }, []);

  const toggleMobileDrawer = useCallback(() => {
    setMobileDrawerOpen((prev) => !prev);
  }, []);

  const navigateMobileTab = useCallback(
    (nextTabId) => {
      if (!MOBILE_NAV_TAB_IDS.includes(nextTabId)) return;

      const proceed = () => {
        setMobileDrawerOpen(false);
        setChatBranchesOpen(false);
        if (nextTabId === 'chat' && mobileTab === 'chat' && timelinesOpen) {
          onCloseTimelines?.();
          return;
        }
        if (nextTabId === 'plugins' && mobileTab === 'plugins' && activePluginId) {
          setActivePluginId(null);
          return;
        }
        if (nextTabId === 'card' && mobileTab === 'card' && activeSheetScreen === 'advanced') {
          setActiveSheetScreen?.('definitions');
          return;
        }
        if (nextTabId !== 'plugins') {
          setActivePluginId(null);
        }
        setMobileTabState(nextTabId);
      };

      if (activeWorkspaceSheetKind && activeWorkspaceSheetKind !== 'expandedCharacter') {
        runWithWorkspaceUnsavedGuard(
          () => {
            requestCloseActiveWorkspaceSheet?.({ skipGuard: true });
            proceed();
          },
          { targetKind: activeWorkspaceSheetKind },
        );
        return;
      }

      proceed();
    },
    [
      mobileTab,
      timelinesOpen,
      onCloseTimelines,
      activePluginId,
      activeSheetScreen,
      setActiveSheetScreen,
      activeWorkspaceSheetKind,
      runWithWorkspaceUnsavedGuard,
      requestCloseActiveWorkspaceSheet,
    ],
  );

  const openChatBranchesSheet = useCallback(() => {
    setMobileDrawerOpen(false);
    setChatBranchesOpen(true);
    onRefreshChatBranches?.();
  }, [onRefreshChatBranches]);

  const closeChatBranchesSheet = useCallback(() => {
    setChatBranchesOpen(false);
  }, []);

  const hasActiveFullScreenEditor = Boolean(
    viewMode === 'sandbox' ||
      (activeWorkspaceSheetKind && activeWorkspaceSheetKind !== 'expandedCharacter'),
  );

  const allowDrawerEdgeSwipe = shouldAllowMobileDrawerEdgeSwipe({
    hasActiveFullScreenEditor,
    mobileTab,
    timelinesOpen,
  });

  const pendingBackAction = isCompact
    ? resolveMobileBackAction({
        mobileDrawerOpen,
        chatBranchesOpen,
        viewMode,
        activeWorkspaceSheetKind,
        mobileTab,
        timelinesOpen,
        activeSheetScreen,
        activePluginId,
      })
    : null;

  const backActionRef = useRef(pendingBackAction);
  backActionRef.current = pendingBackAction;

  const handlersRef = useRef({});
  handlersRef.current = {
    closeMobileDrawer,
    closeChatBranchesSheet,
    setViewMode,
    requestCloseActiveWorkspaceSheet,
    onCloseTimelines,
    setActiveSheetScreen,
    setActivePluginId,
    setMobileTabState,
  };

  // Persistent root Back shield on smartphones (`isCompact`):
  // 1. Any open Modal / BottomSheet / Picker / Dropdown / Lightbox / NavigationDrawer intercepts first via LIFO stack.
  // 2. Otherwise, sub-screens/tabs step back toward `Chat`.
  // 3. At the root `Chat` surface, the history sentinel immediately re-arms so Back never exits the page.
  useMobileRootBackShield(isCompact, () => {
    const action = backActionRef.current;
    if (!action) return;

    const h = handlersRef.current;
    switch (action) {
      case 'close-drawer':
        h.closeMobileDrawer?.();
        break;
      case 'close-chat-branches':
        h.closeChatBranchesSheet?.();
        break;
      case 'exit-sandbox':
        h.setViewMode?.('tavern');
        break;
      case 'close-workspace-sheet':
        h.requestCloseActiveWorkspaceSheet?.();
        break;
      case 'close-timelines':
        h.onCloseTimelines?.();
        break;
      case 'exit-card-advanced':
        h.setActiveSheetScreen?.('definitions');
        break;
      case 'exit-plugin-subscreen':
        h.setActivePluginId?.(null);
        break;
      case 'return-to-chat':
        h.setMobileTabState?.('chat');
        break;
      default:
        break;
    }
  });

  return {
    isCompact,
    mobileTab,
    navigateMobileTab,
    mobileDrawerOpen,
    openMobileDrawer,
    closeMobileDrawer,
    toggleMobileDrawer,
    activePluginId,
    setActivePluginId,
    chatBranchesOpen,
    openChatBranchesSheet,
    closeChatBranchesSheet,
    hasActiveFullScreenEditor,
    allowDrawerEdgeSwipe,
  };
}
