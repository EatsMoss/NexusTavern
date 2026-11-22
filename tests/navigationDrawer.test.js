import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  canStartEdgeDrawerSwipe,
  classifyDrawerSwipeAxis,
  computeDrawerDragTranslateX,
  computeDrawerOpenProgress,
  shouldCommitDrawerOpen,
  shouldCommitDrawerClose,
} from '../src/ui/organisms/NavigationDrawer/navigationDrawerMath.js';

describe('navigationDrawerMath — M3 Messenger Drawer Edge-Swipe & Dismiss Physics', () => {
  it('accepts left-edge swipe starts only inside edge zone without zoom or blocking modals', () => {
    assert.equal(canStartEdgeDrawerSwipe({ clientX: 12 }), true);
    assert.equal(canStartEdgeDrawerSwipe({ clientX: 22 }), true);
    assert.equal(canStartEdgeDrawerSwipe({ clientX: 48 }), false);
    assert.equal(canStartEdgeDrawerSwipe({ clientX: 10, touchCount: 2 }), false);
    assert.equal(canStartEdgeDrawerSwipe({ clientX: 10, isZoomed: true }), false);
    assert.equal(canStartEdgeDrawerSwipe({ clientX: 10, hasBlockingOverlay: true }), false);
  });

  it('classifies horizontal vs vertical swipe axis cleanly so drawer scrolling stays unobstructed', () => {
    assert.equal(classifyDrawerSwipeAxis(3, 4), 'pending');
    assert.equal(classifyDrawerSwipeAxis(-24, 6), 'horizontal');
    assert.equal(classifyDrawerSwipeAxis(28, -5), 'horizontal');
    assert.equal(classifyDrawerSwipeAxis(-8, 22), 'vertical');
  });

  it('computes clamped translate offsets and scrim progress for opening and closing drags', () => {
    assert.equal(
      computeDrawerDragTranslateX({ mode: 'opening', deltaX: 0, drawerWidth: 300 }),
      -300,
    );
    assert.equal(
      computeDrawerDragTranslateX({ mode: 'opening', deltaX: 150, drawerWidth: 300 }),
      -150,
    );
    assert.equal(
      computeDrawerDragTranslateX({ mode: 'opening', deltaX: 380, drawerWidth: 300 }),
      0,
    );
    assert.equal(
      computeDrawerDragTranslateX({ mode: 'closing', deltaX: -120, drawerWidth: 300 }),
      -120,
    );
    assert.equal(
      computeDrawerDragTranslateX({ mode: 'closing', deltaX: 40, drawerWidth: 300 }),
      0,
    );

    assert.equal(computeDrawerOpenProgress(-300, 300), 0);
    assert.equal(computeDrawerOpenProgress(-150, 300), 0.5);
    assert.equal(computeDrawerOpenProgress(0, 300), 1);
  });

  it('commits open and close gestures by distance ratio or fast flick velocity', () => {
    // Open threshold: 28% of 300px = 84px, or fast right flick
    assert.equal(shouldCommitDrawerOpen({ deltaX: 90, velocityX: 0.1, drawerWidth: 300 }), true);
    assert.equal(shouldCommitDrawerOpen({ deltaX: 36, velocityX: 0.65, drawerWidth: 300 }), true);
    assert.equal(shouldCommitDrawerOpen({ deltaX: 40, velocityX: 0.1, drawerWidth: 300 }), false);

    // Close threshold: 30% of 300px = 90px, or fast left flick
    assert.equal(
      shouldCommitDrawerClose({ deltaX: -100, velocityX: -0.1, drawerWidth: 300 }),
      true,
    );
    assert.equal(
      shouldCommitDrawerClose({ deltaX: -34, velocityX: -0.6, drawerWidth: 300 }),
      true,
    );
    assert.equal(
      shouldCommitDrawerClose({ deltaX: -40, velocityX: -0.1, drawerWidth: 300 }),
      false,
    );
  });
});
