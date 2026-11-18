import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  DOM_DELTA_PIXEL,
  DOM_DELTA_LINE,
  DOM_DELTA_PAGE,
  WHEEL_LINE_HEIGHT_PX,
  WHEEL_PAGE_SIZE_PX,
  normalizeWheelDeltas,
  createWheelGestureTracker,
  classifyWheelGesture,
  computeSmoothWheelZoomFactor,
  computeSmoothWheelZoom,
  resolveHorizontalStripWheelDelta,
  createStreamWheelDetachState,
  shouldDetachStreamOnWheel,
} from '../src/core/hooks/wheelGestureMath.js';

describe('wheelGestureMath — Firefox & Precision Touchpad Wheel Physics', () => {
  it('normalizes deltaX/deltaY across pixel (0), Firefox line (1 -> x20), and page (2) deltaModes', () => {
    const px = normalizeWheelDeltas({ deltaX: -4.5, deltaY: 12.25, deltaMode: DOM_DELTA_PIXEL });
    assert.equal(px.dx, -4.5);
    assert.equal(px.dy, 12.25);

    const line = normalizeWheelDeltas({ deltaX: 0, deltaY: -3, deltaMode: DOM_DELTA_LINE });
    assert.equal(line.dy, -3 * WHEEL_LINE_HEIGHT_PX);
    assert.equal(line.dy, -60);
    assert.equal(line.deltaMode, DOM_DELTA_LINE);

    const page = normalizeWheelDeltas(
      { deltaX: 0, deltaY: 1, deltaMode: DOM_DELTA_PAGE },
      { pageHeightPx: 640 },
    );
    assert.equal(page.dy, 640);
    assert.equal(
      normalizeWheelDeltas({ deltaX: 0, deltaY: 1, deltaMode: DOM_DELTA_PAGE }).dy,
      WHEEL_PAGE_SIZE_PX,
    );
  });

  it('classifies pinch-zoom, trackpad-pan, and mouse-wheel accurately', () => {
    assert.equal(
      classifyWheelGesture({ deltaX: 0, deltaY: -2.4, deltaMode: 0, ctrlKey: true }),
      'pinch-zoom',
    );
    assert.equal(
      classifyWheelGesture({ deltaX: 0, deltaY: 3, deltaMode: 0, metaKey: true }),
      'pinch-zoom',
    );
    assert.equal(
      classifyWheelGesture({ deltaX: 0, deltaY: -100, deltaMode: 0, timeStamp: 100 }),
      'mouse-wheel',
    );
    assert.equal(
      classifyWheelGesture({ deltaX: 0, deltaY: -3, deltaMode: 1, timeStamp: 200 }),
      'mouse-wheel',
    );

    const tracker = createWheelGestureTracker();
    assert.equal(
      classifyWheelGesture({ deltaX: -3, deltaY: 10, deltaMode: 0, timeStamp: 1000 }, tracker),
      'trackpad-pan',
    );
    assert.equal(
      classifyWheelGesture({ deltaX: 0, deltaY: 64, deltaMode: 0, timeStamp: 1016 }, tracker),
      'trackpad-pan',
    );
    assert.equal(
      classifyWheelGesture(
        { deltaX: 0, deltaY: -4, deltaMode: 0, ctrlKey: true, timeStamp: 1032 },
        tracker,
      ),
      'pinch-zoom',
    );
    assert.equal(
      classifyWheelGesture({ deltaX: 0, deltaY: -100, deltaMode: 0, timeStamp: 1300 }, tracker),
      'mouse-wheel',
    );
  });

  it('produces smooth, symmetric exponential zoom without rocket-zoom on 120Hz streams', () => {
    assert.equal(computeSmoothWheelZoomFactor(0), 1);
    assert.equal(computeSmoothWheelZoom(1.25, 0, { minZoom: 0.17, maxZoom: 2 }), 1.25);

    const chromeNotch = computeSmoothWheelZoom(1, -100, {
      minZoom: 0.17,
      maxZoom: 4,
      isPinch: false,
      deltaMode: DOM_DELTA_PIXEL,
    });
    const firefoxNotch = computeSmoothWheelZoom(1, -60, {
      minZoom: 0.17,
      maxZoom: 4,
      isPinch: false,
      deltaMode: DOM_DELTA_LINE,
    });
    assert.ok(chromeNotch > 1.1 && chromeNotch < 1.135);
    assert.ok(firefoxNotch > 1.1 && firefoxNotch < 1.135);
    assert.ok(Math.abs(chromeNotch - firefoxNotch) < 0.01);

    // Clamps cleanly at minZoom and maxZoom
    assert.equal(computeSmoothWheelZoom(3.95, -120, { minZoom: 1, maxZoom: 4 }), 4);
    assert.equal(computeSmoothWheelZoom(1.02, 120, { minZoom: 1, maxZoom: 4 }), 1);

    let cumulativeScale = 1;
    for (let i = 0; i < 60; i += 1) {
      cumulativeScale = computeSmoothWheelZoom(cumulativeScale, -1.5, {
        minZoom: 0.17,
        maxZoom: 4,
      });
    }
    assert.ok(cumulativeScale > 1.08 && cumulativeScale < 1.15);

    let cumulativePinch = 1;
    for (let i = 0; i < 40; i += 1) {
      cumulativePinch = computeSmoothWheelZoom(cumulativePinch, -2.5, {
        minZoom: 0.17,
        maxZoom: 4,
        isPinch: true,
      });
    }
    assert.ok(cumulativePinch > 1.75 && cumulativePinch < 2.1);
  });

  it('lets touchpad vertical scrolling pass through ChipScrollStrip while translating Firefox/Chrome mouse wheel', () => {
    const tracker = createWheelGestureTracker();
    const mid = { scrollLeft: 80, scrollWidth: 420, clientWidth: 200 };

    assert.equal(
      resolveHorizontalStripWheelDelta(
        { deltaX: 0, deltaY: 18, deltaMode: 0, timeStamp: 500 },
        mid,
        tracker,
      ),
      0,
    );
    assert.equal(
      resolveHorizontalStripWheelDelta(
        { deltaX: 24, deltaY: 4, deltaMode: 0, timeStamp: 516 },
        mid,
        tracker,
      ),
      0,
    );
    assert.equal(
      resolveHorizontalStripWheelDelta(
        { deltaX: 0, deltaY: 100, deltaMode: 0, timeStamp: 900 },
        mid,
        tracker,
      ),
      100,
    );
    // Firefox mouse wheel: 3 lines -> 60px instead of 3px!
    assert.equal(
      resolveHorizontalStripWheelDelta(
        { deltaX: 0, deltaY: 3, deltaMode: 1, timeStamp: 950 },
        mid,
        tracker,
      ),
      60,
    );
    assert.equal(
      resolveHorizontalStripWheelDelta(
        { deltaX: 0, deltaY: 20, deltaMode: 0, shiftKey: true, timeStamp: 980 },
        mid,
        tracker,
      ),
      20,
    );
    assert.equal(
      resolveHorizontalStripWheelDelta(
        { deltaX: 0, deltaY: -100, deltaMode: 0, timeStamp: 1200 },
        { scrollLeft: 0, scrollWidth: 420, clientWidth: 200 },
        tracker,
      ),
      0,
    );
    assert.equal(
      resolveHorizontalStripWheelDelta(
        { deltaX: 0, deltaY: 100, deltaMode: 0, timeStamp: 1250 },
        { scrollLeft: 220, scrollWidth: 420, clientWidth: 200 },
        tracker,
      ),
      0,
    );
  });

  it('filters subpixel touchpad noise and post-jump inertia while detaching immediately on real upward scroll', () => {
    const state = createStreamWheelDetachState();

    // Subpixel touchpad tap jitter (-0.8px) and horizontal swipe (-2px Y, 24px X) must NOT detach
    assert.equal(
      shouldDetachStreamOnWheel({ deltaX: 0, deltaY: -0.8, deltaMode: 0, timeStamp: 100 }, state),
      false,
    );
    assert.equal(
      shouldDetachStreamOnWheel({ deltaX: 24, deltaY: -3, deltaMode: 0, timeStamp: 120 }, state),
      false,
    );
    // Pinch-zoom must NOT detach
    assert.equal(
      shouldDetachStreamOnWheel(
        { deltaX: 0, deltaY: -12, deltaMode: 0, ctrlKey: true, timeStamp: 140 },
        state,
      ),
      false,
    );

    // Deliberate two-finger upward scroll (-3.5px + -4px within 16ms >= 6px) detaches cleanly
    state.upwardAccumPx = 0;
    assert.equal(
      shouldDetachStreamOnWheel({ deltaX: 0, deltaY: -3.5, deltaMode: 0, timeStamp: 300 }, state),
      false,
    );
    assert.equal(
      shouldDetachStreamOnWheel({ deltaX: 0, deltaY: -4, deltaMode: 0, timeStamp: 316 }, state),
      true,
    );

    // Residual touchpad inertia within 260ms after clicking "Scroll to latest message" is ignored
    state.manualPinTimeMs = 1000;
    assert.equal(
      shouldDetachStreamOnWheel({ deltaX: 0, deltaY: -14, deltaMode: 0, timeStamp: 1120 }, state),
      false,
    );
    // Physical mouse wheel notch still detaches even during guard window
    assert.equal(
      shouldDetachStreamOnWheel({ deltaX: 0, deltaY: -3, deltaMode: 1, timeStamp: 1150 }, state),
      true,
    );
    // Touchpad scroll after guard window expires (> 260ms) detaches normally
    assert.equal(
      shouldDetachStreamOnWheel({ deltaX: 0, deltaY: -10, deltaMode: 0, timeStamp: 1300 }, state),
      true,
    );
  });
});

