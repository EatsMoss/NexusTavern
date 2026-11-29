/**
 * Pure piecewise-linear geometry for per-card Chat Edge Soft Fade when
 * `Message Backdrop Blur` (`backdrop-filter`) is active simultaneously.
 *
 * Applying `mask-image` to the parent scroll container creates a W3C Backdrop Root
 * (offscreen transparent group buffer) that prevents child cards from blurring
 * `StageBackdrop`. Computing an exact screen-space equivalent `mask-image` directly
 * on the 1-2 boundary cards intersecting the top (24px) or bottom (40px) fade zones
 * preserves 100% true `backdrop-filter` blur AND seamless scroll-edge fading at once.
 */

export const CHAT_EDGE_TOP_FADE_PX = 24;
export const CHAT_EDGE_BOTTOM_FADE_PX = 40;

function evalStreamEdgeAlpha(y, streamTop, streamBottom, effTop, effBot) {
  let alpha = 1;
  if (effTop > 0) {
    if (y <= streamTop) return 0;
    if (y < streamTop + effTop) {
      alpha = Math.min(alpha, (y - streamTop) / effTop);
    }
  }
  if (effBot > 0) {
    if (y >= streamBottom) return 0;
    if (y > streamBottom - effBot) {
      alpha = Math.min(alpha, (streamBottom - y) / effBot);
    }
  }
  return Math.max(0, Math.min(1, alpha));
}

function formatMaskAlphaColor(alpha) {
  if (alpha <= 0.001) return 'transparent';
  if (alpha >= 0.999) return '#000';
  return `rgba(0, 0, 0, ${Number(alpha.toFixed(3))})`;
}

export function computeCardEdgeMaskCss({
  cardTop,
  cardBottom,
  streamTop,
  streamBottom,
  fadeTop = false,
  fadeBottom = false,
  topFadePx = CHAT_EDGE_TOP_FADE_PX,
  bottomFadePx = CHAT_EDGE_BOTTOM_FADE_PX,
}) {
  const cardHeight = cardBottom - cardTop;
  const streamHeight = streamBottom - streamTop;
  if (!(cardHeight > 0.5) || !(streamHeight > 1)) return '';
  if (!fadeTop && !fadeBottom) return '';

  // Completely outside visible stream viewport (already clipped by overflow: hidden)
  if (cardBottom <= streamTop || cardTop >= streamBottom) return '';

  const halfStream = streamHeight * 0.5;
  const effTop = fadeTop ? Math.min(Math.max(0, topFadePx), halfStream) : 0;
  const effBot = fadeBottom ? Math.min(Math.max(0, bottomFadePx), halfStream) : 0;

  const intersectsTop = effTop > 0 && cardTop < streamTop + effTop;
  const intersectsBottom = effBot > 0 && cardBottom > streamBottom - effBot;
  if (!intersectsTop && !intersectsBottom) return '';

  const candidateKnots = [cardTop];
  const streamKnots = [];
  if (effTop > 0) {
    streamKnots.push(streamTop, streamTop + effTop);
  }
  if (effBot > 0) {
    streamKnots.push(streamBottom - effBot, streamBottom);
  }
  streamKnots.sort((a, b) => a - b);

  for (let i = 0; i < streamKnots.length; i += 1) {
    const ky = streamKnots[i];
    if (ky > cardTop + 0.25 && ky < cardBottom - 0.25) {
      if (Math.abs(ky - candidateKnots[candidateKnots.length - 1]) > 0.25) {
        candidateKnots.push(ky);
      }
    }
  }
  candidateKnots.push(cardBottom);

  const stops = candidateKnots.map((y, idx) => {
    const alpha = evalStreamEdgeAlpha(y, streamTop, streamBottom, effTop, effBot);
    const color = formatMaskAlphaColor(alpha);
    if (idx === 0) return `${color} 0px`;
    if (idx === candidateKnots.length - 1) return `${color} 100%`;
    return `${color} ${Number((y - cardTop).toFixed(1))}px`;
  });

  return `linear-gradient(to bottom, ${stops.join(', ')})`;
}
