import { useState, useEffect, useCallback, useRef } from 'react';
import {
  MOBILE_NAV_TAB_IDS,
  resolveMobileBackAction,
  shouldAllowMobileDrawerEdgeSwipe,
} from '@core/hooks/mobileShellMath.js';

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
  activeSheetTab = 'description',
  setActiveSheetTab,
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
        if (nextTabId === 'card' && mobileTab === 'card' && activeSheetTab === 'advanced') {
          setActiveSheetTab?.('description');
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
      activeSheetTab,
      setActiveSheetTab,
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
        activeSheetTab,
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
    setActiveSheetTab,
    setActivePluginId,
    setMobileTabState,
  };

  const historyGuardActiveRef = useRef(false);

  // Push a lightweight sentinel history entry while any dismissible mobile layer/tab is active
  // so Android/iOS system Back returns step-by-step instead of exiting the tab prematurely.
  useEffect(() => {
    if (typeof window === 'undefined' || !window.history) return;
    if (pendingBackAction && !historyGuardActiveRef.current) {
      try {
        window.history.pushState({ ...(window.history.state || {}), nexusMobileGuard: true }, '');
        historyGuardActiveRef.current = true;
      } catch {
        // ignore restricted history environments
      }
    }
  }, [pendingBackAction]);

  useEffect(() => {
    if (!isCompact || typeof window === 'undefined') return undefined;

    const handlePopState = () => {
      const action = backActionRef.current;
      historyGuardActiveRef.current = false;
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
          h.setActiveSheetTab?.('description');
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
    };

    window.addEventListener('popstate', handlePopState);
    return () => window.removeEventListener('popstate', handlePopState);
  }, [isCompact]);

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
