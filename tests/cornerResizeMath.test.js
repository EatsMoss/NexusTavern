import test from 'node:test';
import assert from 'node:assert/strict';
import {
  MINIMAP_DEFAULT_WIDTH,
  MINIMAP_MIN_WIDTH,
  MINIMAP_MIN_STAGE_HEIGHT,
  computeCornerResizedBox,
  resolveClampedMinimapDimensions,
} from '../src/ui/atoms/CornerResizeHandle/cornerResizeMath.js';

test('cornerResizeMath — M3 CornerResizeHandle & TimelineMinimap geometry', async (t) => {
  await t.test('expands top-left corner when dragged up-left and shrinks when dragged down-right', () => {
    const expanded = computeCornerResizedBox({
      corner: 'top-left',
      startWidth: 204,
      startHeight: 110,
      deltaX: -96,
      deltaY: -60,
      minWidth: 176,
      maxWidth: 520,
      minHeight: 78,
      maxHeight: 380,
    });
    assert.deepEqual(expanded, { width: 300, height: 170 });

    const shrunk = computeCornerResizedBox({
      corner: 'top-left',
      startWidth: 300,
      startHeight: 170,
      deltaX: 200,
      deltaY: 200,
      minWidth: 176,
      maxWidth: 520,
      minHeight: 78,
      maxHeight: 380,
    });
    assert.deepEqual(shrunk, { width: 176, height: 78 });
  });

  await t.test('supports all 4 corner orientations symmetrically', () => {
    assert.deepEqual(
      computeCornerResizedBox({
        corner: 'bottom-right',
        startWidth: 200,
        startHeight: 100,
        deltaX: 50,
        deltaY: 40,
      }),
      { width: 250, height: 140 },
    );
    assert.deepEqual(
      computeCornerResizedBox({
        corner: 'top-right',
        startWidth: 200,
        startHeight: 100,
        deltaX: 50,
        deltaY: -40,
      }),
      { width: 250, height: 140 },
    );
    assert.deepEqual(
      computeCornerResizedBox({
        corner: 'bottom-left',
        startWidth: 200,
        startHeight: 100,
        deltaX: -50,
        deltaY: 40,
      }),
      { width: 250, height: 140 },
    );

    const locked2x3 = computeCornerResizedBox({
      corner: 'bottom-right',
      startWidth: 240,
      startHeight: 360,
      deltaX: 60,
      deltaY: 90,
      minWidth: 120,
      maxWidth: 600,
      minHeight: 180,
      maxHeight: 900,
      aspectRatio: 2 / 3,
    });
    assert.deepEqual(locked2x3, { width: 300, height: 450 });
  });

  await t.test('clamps minimap dimensions within viewport bounds and computes auto stage height', () => {
    const autoDims = resolveClampedMinimapDimensions({
      width: MINIMAP_DEFAULT_WIDTH,
      stageHeight: null,
      worldW: 1600,
      worldH: 900,
      viewportWidth: 1440,
      viewportHeight: 900,
    });
    assert.equal(autoDims.width, MINIMAP_DEFAULT_WIDTH);
    assert.equal(autoDims.stageW, MINIMAP_DEFAULT_WIDTH - 14);
    assert.ok(autoDims.stageH >= MINIMAP_MIN_STAGE_HEIGHT);

    const clampedOnNarrow = resolveClampedMinimapDimensions({
      width: 560,
      stageHeight: 420,
      worldW: 1600,
      worldH: 900,
      viewportWidth: 760,
      viewportHeight: 500,
    });
    assert.ok(clampedOnNarrow.width <= Math.floor(760 * 0.52));
    assert.ok(clampedOnNarrow.width >= MINIMAP_MIN_WIDTH);
    assert.ok(clampedOnNarrow.stageH <= Math.floor(500 * 0.56) - 38);
  });
});
