import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  computeUpwardScrollVelocity,
  computePrependRunwayPx,
  resolveAdaptiveOlderBatchLimit,
  computeAnchoredPrependScrollTop,
  MIN_PREPEND_RUNWAY_PX,
} from '../src/core/chats/chatScrollPaginationMath.js';

describe('chatScrollPaginationMath — seamless upward pagination & live DOM anchoring', () => {
  it('tracks upward velocity in px/ms and decays immediately on downward or idle frames', () => {
    const vUp = computeUpwardScrollVelocity({
      prevScrollTop: 2400,
      currentScrollTop: 2080,
      prevTimestampMs: 100,
      currentTimestampMs: 116,
      prevVelocityPxPerMs: 0,
    });
    assert.equal(vUp > 1.5, true);

    const vDown = computeUpwardScrollVelocity({
      prevScrollTop: 2080,
      currentScrollTop: 2200,
      prevTimestampMs: 116,
      currentTimestampMs: 132,
      prevVelocityPxPerMs: vUp,
    });
    assert.equal(vDown < vUp * 0.5, true);
  });

  it('expands top runway ahead of viewport height and middle-click autoscroll velocity', () => {
    const idleRunway = computePrependRunwayPx({
      clientHeight: 800,
      upwardVelocityPxPerMs: 0,
    });
    assert.equal(idleRunway >= MIN_PREPEND_RUNWAY_PX, true);
    assert.equal(idleRunway, Math.round(800 * 1.85));

    const fastRunway = computePrependRunwayPx({
      clientHeight: 800,
      upwardVelocityPxPerMs: 3.0,
    });
    assert.equal(fastRunway > idleRunway + 1000, true);
  });

  it('scales older batch size adaptively during high-speed upward autoscroll', () => {
    assert.equal(
      resolveAdaptiveOlderBatchLimit({ baseLimit: 20, upwardVelocityPxPerMs: 0.2 }),
      20,
    );
    assert.equal(
      resolveAdaptiveOlderBatchLimit({ baseLimit: 20, upwardVelocityPxPerMs: 1.2 }),
      40,
    );
    assert.equal(
      resolveAdaptiveOlderBatchLimit({ baseLimit: 20, upwardVelocityPxPerMs: 3.0 }),
      60,
    );
  });

  it('preserves live user scroll progress during prepend via anchor offsetTop delta without snapping backward', () => {
    // User started loading at scrollTop=900, scrolled up continuously to liveScrollTop=140
    // by the moment React committed 4200px of older messages above the anchor card.
    const nextScrollTop = computeAnchoredPrependScrollTop({
      liveScrollTop: 140,
      anchorPrevOffsetTop: 52,
      anchorNextOffsetTop: 4252,
      prevScrollHeight: 6000,
      nextScrollHeight: 10200,
    });
    // Must land at 140 + 4200 = 4340 (never 900 + 4200 = 5100!)
    assert.equal(nextScrollTop, 4340);
  });

  it('falls back cleanly to liveScrollTop + scrollHeight delta when no anchor element exists', () => {
    const nextScrollTop = computeAnchoredPrependScrollTop({
      liveScrollTop: 80,
      anchorPrevOffsetTop: null,
      anchorNextOffsetTop: null,
      prevScrollHeight: 3000,
      nextScrollHeight: 5500,
    });
    assert.equal(nextScrollTop, 2580);
  });
});
