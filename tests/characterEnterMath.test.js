import test, { describe } from 'node:test';
import assert from 'node:assert/strict';
import {
  computePortraitFlightTransform,
} from '../src/ui/organisms/CharacterEnterStage/characterEnterMath.js';

describe('characterEnterMath — distortion-free FLIP geometry', () => {
  test('computes uncropped uniform 2:3 -> 2:3 FLIP transform on desktop', () => {
    const sourceRect = { left: 500, top: 240, width: 132, height: 198 };
    const targetRect = { left: 260, top: 520, width: 80, height: 120 };

    const flight = computePortraitFlightTransform(sourceRect, targetRect, {
      sourceRadiusPx: 12,
      targetRadiusPx: 7,
    });

    assert.ok(flight);
    assert.equal(flight.insetTop, 0);
    assert.equal(flight.insetBottom, 0);
    assert.equal(flight.insetLeft, 0);
    assert.equal(flight.insetRight, 0);
    assert.ok(Math.abs(flight.scale - 80 / 132) < 0.002);

    // Source center (566, 339) -> Target center (300, 580) => dx = -266, dy = +241
    assert.equal(flight.dx, -266);
    assert.equal(flight.dy, 241);
  });

  test('computes focal-aligned 2:3 -> 1:1 square FLIP transform on mobile without stretching', () => {
    const sourceRect = { left: 140, top: 200, width: 112, height: 168 };
    const targetRect = { left: 20, top: 480, width: 36, height: 36 };

    const flight = computePortraitFlightTransform(sourceRect, targetRect, {
      sourceRadiusPx: 12,
      targetRadiusPx: 9,
      focalX: 0.5,
      focalY: 0.2,
    });

    assert.ok(flight);
    // Uniform cover scale matches width ratio (36 / 112 = 0.3214) rather than squashing Y
    assert.ok(Math.abs(flight.scale - 36 / 112) < 0.002);
    assert.equal(flight.insetLeft, 0);
    assert.equal(flight.insetRight, 0);
    // Unscaled visible height is 112px out of 168px => 56px cropped (20% top = 11.2, 80% bottom = 44.8)
    assert.ok(Math.abs(flight.insetTop - 11.2) < 0.01);
    assert.ok(Math.abs(flight.insetBottom - 44.8) < 0.01);

    // Verify visible cropped box center lands exactly on target center (38, 498)
    const visibleOffsetY = (flight.insetTop - flight.insetBottom) / 2;
    const landedVisibleCenterY =
      sourceRect.top + sourceRect.height / 2 + flight.dy + visibleOffsetY * flight.scale;
    assert.ok(Math.abs(landedVisibleCenterY - (targetRect.top + targetRect.height / 2)) < 0.05);
  });

  test('lands full portraits in circular header avatars without stretching or changing the focal point', () => {
    for (const sourceRect of [
      { left: 500, top: 240, width: 132, height: 198 },
      { left: 140, top: 200, width: 112, height: 168 },
    ]) {
      const targetRect = { left: 20, top: 480, width: 36, height: 36 };
      const flight = computePortraitFlightTransform(sourceRect, targetRect, { targetIsCircular: true });
      const scale = Math.max(targetRect.width / sourceRect.width, targetRect.height / sourceRect.height);
      assert.ok(flight.needsAspectCrop);
      assert.ok(Math.abs(parseFloat(flight.toBorderRadius) * scale - 18) < 0.001);
      assert.ok(Math.abs((sourceRect.height - flight.insetTop - flight.insetBottom) * scale - 36) < 0.001);
      assert.match(flight.toClipPath, new RegExp(`round ${parseFloat(flight.toBorderRadius)}px\\)`));
      const visibleOffsetY = (flight.insetTop - flight.insetBottom) / 2;
      const landedY = sourceRect.top + sourceRect.height / 2 + flight.dy + visibleOffsetY * scale;
      assert.ok(Math.abs(landedY - (targetRect.top + 18)) < 0.001);
      const square = computePortraitFlightTransform(sourceRect, targetRect);
      assert.ok(Math.abs(parseFloat(square.toBorderRadius) * scale - 5.4) < 0.001);
      for (const key of ['dx', 'dy', 'scale', 'insetTop', 'insetBottom', 'insetLeft', 'insetRight']) {
        assert.equal(flight[key], square[key], `Circular corners do not change ${key}`);
      }
    }
  });

  test('explicit landing radii still take precedence over circular defaults', () => {
    const flight = computePortraitFlightTransform(
      { left: 0, top: 0, width: 132, height: 198 },
      { left: 20, top: 480, width: 36, height: 36 },
      { targetIsCircular: true, targetRadiusPx: 9 },
    );
    assert.equal(flight.toBorderRadius, '33px');
    assert.equal(computePortraitFlightTransform(null, null, { targetIsCircular: true }), null);
  });

  test('keeps pinTop priority notifications anchored above standard notifications without overlapping', async () => {
    const { orderAndTrimToasts, enqueueToastItem } = await import(
      '../src/ui/molecules/Toast/toastUtils.js'
    );

    let queue = [];
    queue = enqueueToastItem(queue, {
      id: 'enter-1',
      dedupeKey: 'priority-notification',
      pinTop: true,
      badge: 'Chat #2',
      title: 'Branch #3',
      message: 'Elowen Vane',
    });

    // Subsequent standard notifications must appear BELOW the pinned toast
    queue = enqueueToastItem(queue, {
      id: 'err-1',
      dedupeKey: 'err-1',
      pinTop: false,
      title: 'Saved',
      message: 'Preset updated',
    });
    queue = enqueueToastItem(queue, {
      id: 'err-2',
      dedupeKey: 'err-2',
      pinTop: false,
      title: 'Connection',
      message: 'Synced models',
    });

    assert.deepEqual(
      queue.map((t) => t.id),
      ['enter-1', 'err-2', 'err-1'],
    );

    // Updating the pinned toast resets its cycle without bumping count when resetCount=true
    queue = enqueueToastItem(queue, {
      id: 'enter-1',
      dedupeKey: 'priority-notification',
      pinTop: true,
      resetCount: true,
      badge: 'Chat #2',
      title: 'Branch #4',
      message: 'Elowen Vane',
    });
    assert.equal(queue[0].id, 'enter-1');
    assert.equal(queue[0].title, 'Branch #4');
    assert.equal(queue[0].count, 1);
    assert.equal(queue[0].resetToken, 1);

    const trimmed = orderAndTrimToasts(queue, 3);
    assert.equal(trimmed.length, 3);
    assert.equal(trimmed[0].pinTop, true);
  });
});
