import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_PORTRAIT_ASPECT_RATIO,
  resolvePortraitAspectFromNatural,
  resolveFloatingPortraitBounds,
  computeProportionalPortraitSize,
  clampFloatingPortraitPosition,
  applyAnchoredCornerResize,
  computeInitialFloatingPlacement,
} from '../src/ui/molecules/FloatingPortraitCard/floatingPortraitMath.js';

test('floatingPortraitMath — M3 FloatingPortraitCard proportional sizing, drag clamping & anchored corner resize', async (t) => {
  await t.test('resolves natural image aspect ratios and safe bounds within viewport', () => {
    assert.equal(resolvePortraitAspectFromNatural(1024, 1536), 2 / 3);
    assert.equal(resolvePortraitAspectFromNatural(0, 0), DEFAULT_PORTRAIT_ASPECT_RATIO);

    const bounds = resolveFloatingPortraitBounds({
      aspectRatio: 2 / 3,
      viewportWidth: 1440,
      viewportHeight: 900,
    });
    assert.equal(bounds.aspectRatio, 2 / 3);
    assert.ok(bounds.maxHeight <= 900 - 32 + 1);
    assert.deepEqual(computeProportionalPortraitSize(280, bounds), {
      width: 280,
      height: 420,
    });
  });

  await t.test('anchors opposite corner cleanly during bottom-right and bottom-left proportional resize', () => {
    const origin = { x: 200, y: 120, width: 240, height: 360 };

    const rightExpanded = applyAnchoredCornerResize({
      corner: 'bottom-right',
      origin,
      nextSize: { width: 300, height: 450 },
      viewportWidth: 1440,
      viewportHeight: 900,
    });
    assert.deepEqual(rightExpanded, { x: 200, y: 120, width: 300, height: 450 });

    const leftExpanded = applyAnchoredCornerResize({
      corner: 'bottom-left',
      origin,
      nextSize: { width: 300, height: 450 },
      viewportWidth: 1440,
      viewportHeight: 900,
    });
    // Right edge (200 + 240 = 440) remains stationary -> x shifts to 140
    assert.deepEqual(leftExpanded, { x: 140, y: 120, width: 300, height: 450 });
  });

  await t.test('keeps top close button reachable when dragged far toward screen edges', () => {
    const clamped = clampFloatingPortraitPosition({
      x: 5000,
      y: -300,
      width: 280,
      height: 420,
      viewportWidth: 1280,
      viewportHeight: 800,
    });
    assert.ok(clamped.x <= 1280 - 64);
    assert.equal(clamped.y, 8);
  });

  await t.test('places initial floating card adjacent to clicked chat portrait without overflowing viewport', () => {
    const pos = computeInitialFloatingPlacement({
      anchorRect: { left: 420, right: 500, top: 180 },
      width: 280,
      height: 420,
      viewportWidth: 1440,
      viewportHeight: 900,
    });
    assert.equal(pos.x, 126);
    assert.equal(pos.y, 172);
  });
});
