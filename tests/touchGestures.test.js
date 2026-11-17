import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  TOUCH_LONG_PRESS_MS,
  TOUCH_SCROLL_CANCEL_SLOP_PX,
  isTouchLikePointer,
  resolvePointerDragMode,
  shouldCancelLongPressOnMove,
  computePinchAnchor,
  computePinchCameraUpdate,
} from '../src/core/hooks/touchGestureMath.js';

describe('touchGestureMath — Touch vs Mouse Drag & Pinch-to-Zoom Physics', () => {
  it('classifies mouse threshold vs touch handle vs touch 240ms long-press accurately', () => {
    assert.equal(TOUCH_LONG_PRESS_MS, 240);
    assert.equal(isTouchLikePointer('mouse'), false);
    assert.equal(isTouchLikePointer('touch'), true);
    assert.equal(isTouchLikePointer('pen'), true);

    assert.equal(resolvePointerDragMode({ pointerType: 'mouse', onHandle: false }), 'threshold');
    assert.equal(resolvePointerDragMode({ pointerType: 'mouse', onHandle: true }), 'threshold');
    assert.equal(resolvePointerDragMode({ pointerType: 'touch', onHandle: true }), 'handle');
    assert.equal(resolvePointerDragMode({ pointerType: 'touch', onHandle: false }), 'long-press');
    assert.equal(resolvePointerDragMode({ pointerType: 'pen', onHandle: false }), 'long-press');
  });

  it('cancels long-press cleanly when finger scrolls beyond slop before 240ms', () => {
    assert.equal(shouldCancelLongPressOnMove(2, 4), false);
    assert.equal(shouldCancelLongPressOnMove(0, TOUCH_SCROLL_CANCEL_SLOP_PX), false);
    assert.equal(shouldCancelLongPressOnMove(0, TOUCH_SCROLL_CANCEL_SLOP_PX + 1), true);
    assert.equal(shouldCancelLongPressOnMove(8, 8), true);
  });

  it('keeps the world point pinned under the live two-finger midpoint during pinch-zoom + pan', () => {
    const initialCamera = { x: 60, y: -40, zoom: 0.8 };
    const p1Start = { x: 110, y: 200 };
    const p2Start = { x: 210, y: 200 }; // midpoint = (160, 200), dist = 100
    const vpLeft = 10;
    const vpTop = 50; // local midpoint = (150, 150)

    const anchor = computePinchAnchor(p1Start, p2Start, vpLeft, vpTop, initialCamera);
    // worldX = (150 - 60) / 0.8 = 112.5, worldY = (150 - (-40)) / 0.8 = 237.5
    assert.equal(anchor.worldX, 112.5);
    assert.equal(anchor.worldY, 237.5);
    assert.equal(anchor.startDist, 100);

    // Spread fingers 1.5x wider (dist = 150 => zoom = 1.2) AND shift midpoint +30px X, -20px Y
    const p1Next = { x: 115, y: 180 };
    const p2Next = { x: 265, y: 180 }; // global midpoint = (190, 180) -> local = (180, 130)
    const updated = computePinchCameraUpdate(p1Next, p2Next, vpLeft, vpTop, anchor, 0.17, 2.0);

    assert.equal(updated.zoom, 1.2);
    // Verify world anchor projects to the new local finger midpoint (180, 130)
    const projectedX = anchor.worldX * updated.zoom + updated.x;
    const projectedY = anchor.worldY * updated.zoom + updated.y;
    assert.ok(Math.abs(projectedX - 180) < 0.01);
    assert.ok(Math.abs(projectedY - 130) < 0.01);
  });

  it('clamps pinch zoom within minZoom and maxZoom bounds', () => {
    const anchor = computePinchAnchor(
      { x: 100, y: 100 },
      { x: 200, y: 100 },
      0,
      0,
      { x: 0, y: 0, zoom: 1.5 },
    );

    const zoomedInMax = computePinchCameraUpdate(
      { x: 0, y: 100 },
      { x: 400, y: 100 },
      0,
      0,
      anchor,
      0.17,
      2.0,
    );
    assert.equal(zoomedInMax.zoom, 2.0);

    const zoomedOutMin = computePinchCameraUpdate(
      { x: 145, y: 100 },
      { x: 155, y: 100 },
      0,
      0,
      anchor,
      0.17,
      2.0,
    );
    assert.equal(zoomedOutMin.zoom, 0.18);
  });
});
