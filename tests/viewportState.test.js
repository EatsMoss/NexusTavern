import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeDualTomeMinWidth,
  resolveLayoutMode,
  computeViewportSnapshot,
  shouldBlockKeyboardOverscroll,
} from '../src/core/hooks/viewportMath.js';
import {
  computeAdaptiveTomeGeometry,
  resolveModeTransitionPanes,
} from '../src/core/hooks/adaptivePanesMath.js';
import {
  formatMobileChatSubtitle,
  shouldAllowMobileDrawerEdgeSwipe,
  resolveMobileBackAction,
} from '../src/core/hooks/mobileShellMath.js';
import { createBackStackController } from '../src/core/hooks/backNavigationStack.js';

describe('viewportMath — M3 Window Size Classes & visualViewport keyboard detection', () => {
  it('classifies compact, medium, and expanded-dual accurately', () => {
    assert.equal(resolveLayoutMode(360), 'compact');
    assert.equal(resolveLayoutMode(767), 'compact');
    assert.equal(resolveLayoutMode(768), 'medium');
    assert.equal(resolveLayoutMode(1180), 'medium');
    assert.equal(resolveLayoutMode(1536), 'medium');
    assert.equal(resolveLayoutMode(1679), 'medium');
    assert.equal(resolveLayoutMode(1680), 'expanded-dual');
    assert.equal(resolveLayoutMode(1920), 'expanded-dual');
  });

  it('expands dual-tome threshold dynamically when chatColumnMaxWidth is widened', () => {
    // 1100px chat column + 2 * 448px tome clearance = 1996px
    assert.equal(computeDualTomeMinWidth(1100), 1996);
    assert.equal(resolveLayoutMode(1920, 1100), 'medium');
    assert.equal(resolveLayoutMode(2048, 1100), 'expanded-dual');
  });

  it('detects virtual keyboard opening while ignoring minor mobile browser URL bar chrome shifts', () => {
    const urlBarShift = computeViewportSnapshot({
      width: 390,
      height: 844,
      visualHeight: 784, // 60px browser bar delta -> NOT keyboard
      isCoarsePointer: true,
      editableFocused: true,
    });
    assert.equal(urlBarShift.isKeyboardOpen, false);
    assert.equal(urlBarShift.keyboardInset, 0);
    assert.equal(urlBarShift.isMobile, true);

    const keyboardOpen = computeViewportSnapshot({
      width: 390,
      height: 844,
      visualHeight: 510, // 334px soft keyboard
      isCoarsePointer: true,
      editableFocused: true,
    });
    assert.equal(keyboardOpen.isKeyboardOpen, true);
    assert.equal(keyboardOpen.keyboardInset, 334);
    assert.equal(keyboardOpen.visualOffsetTop, 0);
    // Portrait phone with open keyboard should NOT falsely trigger landscape short-viewport mode
    assert.equal(keyboardOpen.isShortViewport, false);

    // iOS Safari visualViewport pan must NOT cancel keyboard detection or expose gap below composer
    const iosShiftedKeyboard = computeViewportSnapshot({
      width: 390,
      height: 844,
      visualHeight: 510,
      visualOffsetTop: 260,
      isCoarsePointer: true,
      editableFocused: true,
    });
    assert.equal(iosShiftedKeyboard.isKeyboardOpen, true);
    assert.equal(iosShiftedKeyboard.keyboardInset, 334);
    assert.equal(iosShiftedKeyboard.visualOffsetTop, 260);
  });

  it('blocks vertical overscroll below composer when keyboard is open while preserving inner & horizontal gestures', () => {
    // Dragging non-scrollable composer / header upward while keyboard is open -> block!
    assert.equal(
      shouldBlockKeyboardOverscroll({
        isKeyboardOpen: true,
        deltaX: 2,
        deltaY: -28,
        hasScrollableAncestor: false,
      }),
      true,
    );

    // Chat stream already at bottom and user tries to drag further down under composer -> block!
    assert.equal(
      shouldBlockKeyboardOverscroll({
        isKeyboardOpen: true,
        deltaX: 0,
        deltaY: -24,
        hasScrollableAncestor: true,
        scrollTop: 1200,
        clientHeight: 400,
        scrollHeight: 1600,
      }),
      true,
    );

    // Normal mid-stream chat scrolling while keyboard is open -> allow!
    assert.equal(
      shouldBlockKeyboardOverscroll({
        isKeyboardOpen: true,
        deltaX: 0,
        deltaY: -24,
        hasScrollableAncestor: true,
        scrollTop: 800,
        clientHeight: 400,
        scrollHeight: 1600,
      }),
      false,
    );

    // Horizontal swipe on message card or edge drawer while keyboard is open -> allow!
    assert.equal(
      shouldBlockKeyboardOverscroll({
        isKeyboardOpen: true,
        deltaX: 36,
        deltaY: -6,
        hasScrollableAncestor: false,
      }),
      false,
    );
  });

  it('flags landscape short viewports cleanly', () => {
    const landscapePhone = computeViewportSnapshot({
      width: 844,
      height: 390,
      visualHeight: 390,
      isCoarsePointer: true,
    });
    assert.equal(landscapePhone.layoutMode, 'medium');
    assert.equal(landscapePhone.isTablet, true);
    assert.equal(landscapePhone.isShortViewport, true);
  });

  it('preserves full shell height and avoids false keyboard state during browser accessibility pinch-zoom', () => {
    const zoomedReading = computeViewportSnapshot({
      width: 390,
      height: 844,
      visualHeight: 562, // 844 / 1.5 browser accessibility zoom
      visualOffsetTop: 120,
      visualScale: 1.5,
      isCoarsePointer: true,
      editableFocused: false,
    });
    assert.equal(zoomedReading.isKeyboardOpen, false);
    assert.equal(zoomedReading.keyboardInset, 0);
    assert.equal(zoomedReading.visualHeight, 843);
    assert.equal(zoomedReading.isShortViewport, false);
  });

  it('transitions panes cleanly between expanded-dual and centered medium drawer mode', () => {
    const desktopPanes = { leftOpen: true, rightOpen: true };

    // Dual -> Medium collapses both side drawers so chat stays centered with zero scrim cover
    const medium = resolveModeTransitionPanes({
      prevMode: 'expanded-dual',
      nextMode: 'medium',
      leftOpen: true,
      rightOpen: true,
      desktopPanes,
    });
    assert.deepEqual(medium, { leftOpen: false, rightOpen: false });

    // Medium -> Dual restores full two-tome desktop state
    const restoredDual = resolveModeTransitionPanes({
      prevMode: 'medium',
      nextMode: 'expanded-dual',
      leftOpen: false,
      rightOpen: false,
      desktopPanes,
    });
    assert.deepEqual(restoredDual, { leftOpen: true, rightOpen: true });
  });

  it('computes centered overlay drawer geometry in medium mode and docked geometry in expanded-dual', () => {
    const dualGeo = computeAdaptiveTomeGeometry({
      layoutMode: 'expanded-dual',
      viewportWidth: 1920,
      chatColumnMaxWidth: 784,
      leftOpen: true,
      rightOpen: true,
      leftWidth: 500,
      rightWidth: 500,
    });
    assert.equal(dualGeo.allowResize, true);
    assert.equal(dualGeo.isOverlayDrawer, false);
    assert.equal(dualGeo.leftTomeInset, 500);
    assert.equal(dualGeo.rightTomeInset, 500);

    const mediumGeo = computeAdaptiveTomeGeometry({
      layoutMode: 'medium',
      viewportWidth: 1366,
      leftOpen: true,
      rightOpen: false,
    });
    assert.equal(mediumGeo.allowResize, false);
    assert.equal(mediumGeo.isOverlayDrawer, true);
    assert.equal(mediumGeo.leftTomeInset, 0);
    assert.equal(mediumGeo.rightTomeInset, 0);
    assert.equal(mediumGeo.effectiveLeftWidth, 460);
  });

  it('formats SillyTavern mobile branch subtitles and resolves drawer edge-swipe eligibility', () => {
    assert.equal(
      formatMobileChatSubtitle({
        activeChatFile: '2026-11-17@14h20m - Branch #3.jsonl',
        hasActiveCharacter: true,
      }),
      'Branch #3 · 2026-11-17@14h20m',
    );
    assert.equal(
      formatMobileChatSubtitle({
        activeChatFile: 'Branch #2 - Lantern Parapet.jsonl',
        hasActiveCharacter: true,
      }),
      'Branch #2 · Lantern Parapet',
    );
    assert.equal(
      shouldAllowMobileDrawerEdgeSwipe({ hasActiveFullScreenEditor: false, mobileTab: 'chat', timelinesOpen: false }),
      true,
    );
    assert.equal(
      shouldAllowMobileDrawerEdgeSwipe({ hasActiveFullScreenEditor: false, mobileTab: 'chat', timelinesOpen: true }),
      false,
    );
    assert.equal(
      shouldAllowMobileDrawerEdgeSwipe({ hasActiveFullScreenEditor: true, mobileTab: 'prompts', timelinesOpen: false }),
      false,
    );
  });

  it('resolves compact Back navigation priority step-by-step with slide-out NavigationDrawer', () => {
    assert.equal(
      resolveMobileBackAction({ mobileDrawerOpen: true, chatBranchesOpen: true, mobileTab: 'characters' }),
      'close-drawer',
    );
    assert.equal(
      resolveMobileBackAction({ chatBranchesOpen: true, mobileTab: 'chat' }),
      'close-chat-branches',
    );
    assert.equal(
      resolveMobileBackAction({ activeWorkspaceSheetKind: 'prompt', mobileTab: 'prompts' }),
      'close-workspace-sheet',
    );
    assert.equal(
      resolveMobileBackAction({ mobileTab: 'chat', timelinesOpen: true }),
      'close-timelines',
    );
    assert.equal(
      resolveMobileBackAction({ mobileTab: 'card', activeSheetTab: 'advanced' }),
      'exit-card-advanced',
    );
    assert.equal(
      resolveMobileBackAction({ mobileTab: 'plugins', activePluginId: 'regex' }),
      'exit-plugin-subscreen',
    );
    assert.equal(resolveMobileBackAction({ mobileTab: 'characters' }), 'return-to-chat');
    assert.equal(resolveMobileBackAction({ mobileTab: 'settings' }), 'return-to-chat');
    assert.equal(resolveMobileBackAction({ mobileTab: 'chat' }), null);
  });

  it('pops mobile overlays in strict LIFO order before reaching root shell', () => {
    const stack = createBackStackController();
    const events = [];
    const unregisterModal = stack.register('modal-1', () => {
      events.push('close-modal');
    });
    const unregisterMenu = stack.register('kebab-1', () => {
      events.push('close-kebab');
    });

    assert.equal(stack.size(), 2);
    assert.equal(stack.popTop(), true);
    assert.deepEqual(events, ['close-kebab']);

    unregisterMenu();
    assert.equal(stack.size(), 1);
    assert.equal(stack.popTop(), true);
    assert.deepEqual(events, ['close-kebab', 'close-modal']);

    unregisterModal();
    assert.equal(stack.size(), 0);
    assert.equal(stack.popTop(), false);
  });
});
