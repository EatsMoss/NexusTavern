function roundMetric(value) {
  return Math.round(Number(value) * 1000) / 1000;
}

/**
 * Computes a distortion-free FLIP transform that lands `sourceRect` (`object-position: center 20%`)
 * onto `targetRect` (`object-position: center 20%`) using `transform-origin: center center`.
 *
 * - When source and target share the same aspect ratio (desktop `2:3 -> 2:3`), `clipPath` stays
 *   an uncropped `inset(0px 0px 0px 0px round <scaledRadius>px)`.
 * - When target has a different aspect ratio (mobile `2:3 -> 1:1`), uniform cover scaling is
 *   paired with an exact `20% / 80%` vertical/horizontal `clip-path` inset so the portrait
 *   never stretches or shifts its focal point on arrival.
 * - Circular header avatars use half the target's shorter side as the landing radius.
 */
export function computePortraitFlightTransform(
  sourceRect,
  targetRect,
  {
    sourceRadiusPx = Math.min(sourceRect?.width, sourceRect?.height) * 0.15,
    targetIsCircular = false,
    targetRadiusPx = Math.min(targetRect?.width, targetRect?.height) * (targetIsCircular ? 0.5 : 0.15),
    focalX = 0.5,
    focalY = 0.2,
  } = {},
) {
  if (
    !sourceRect ||
    !targetRect ||
    !(sourceRect.width > 0) ||
    !(sourceRect.height > 0) ||
    !(targetRect.width > 0) ||
    !(targetRect.height > 0)
  ) {
    return null;
  }

  const sw = sourceRect.width;
  const sh = sourceRect.height;
  const tw = targetRect.width;
  const th = targetRect.height;

  const scaleX = tw / sw;
  const scaleY = th / sh;
  const scale = Math.max(scaleX, scaleY);

  const visibleUnscaledW = Math.min(sw, tw / scale);
  const visibleUnscaledH = Math.min(sh, th / scale);

  const cropW = Math.max(0, sw - visibleUnscaledW);
  const cropH = Math.max(0, sh - visibleUnscaledH);

  const insetLeft = cropW * focalX;
  const insetRight = cropW * (1 - focalX);
  const insetTop = cropH * focalY;
  const insetBottom = cropH * (1 - focalY);

  // Visible window center offset relative to the uncropped element center `(sw/2, sh/2)`
  const visibleOffsetX = (insetLeft - insetRight) / 2;
  const visibleOffsetY = (insetTop - insetBottom) / 2;

  const sourceCenterX = sourceRect.left + sw / 2;
  const sourceCenterY = sourceRect.top + sh / 2;
  const targetCenterX = targetRect.left + tw / 2;
  const targetCenterY = targetRect.top + th / 2;

  const dx = roundMetric(targetCenterX - sourceCenterX - visibleOffsetX * scale);
  const dy = roundMetric(targetCenterY - sourceCenterY - visibleOffsetY * scale);
  const cleanScale = roundMetric(scale);

  const startRadius = roundMetric(Math.max(0, sourceRadiusPx));
  const endUnscaledRadius = roundMetric(Math.max(0, targetRadiusPx / scale));
  const needsAspectCrop = insetTop > 0.25 || insetBottom > 0.25 || insetLeft > 0.25 || insetRight > 0.25;

  const fromClipPath = needsAspectCrop ? `inset(0px 0px 0px 0px round ${startRadius}px)` : 'none';
  const toClipPath = needsAspectCrop
    ? `inset(${roundMetric(insetTop)}px ${roundMetric(insetRight)}px ${roundMetric(insetBottom)}px ${roundMetric(insetLeft)}px round ${endUnscaledRadius}px)`
    : 'none';

  return {
    dx,
    dy,
    scale: cleanScale,
    needsAspectCrop,
    fromBorderRadius: `${startRadius}px`,
    toBorderRadius: `${endUnscaledRadius}px`,
    insetTop: roundMetric(insetTop),
    insetRight: roundMetric(insetRight),
    insetBottom: roundMetric(insetBottom),
    insetLeft: roundMetric(insetLeft),
    fromTransform: 'translate3d(0px, 0px, 0px) scale(1)',
    toTransform: `translate3d(${dx}px, ${dy}px, 0px) scale(${cleanScale})`,
    fromClipPath,
    toClipPath,
  };
}
