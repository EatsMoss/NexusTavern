export function resolveAmbientSurfaceCrop(sourceRect, targetRect, sourceWidth, sourceHeight) {
  if (sourceRect.width <= 0 || sourceRect.height <= 0 || targetRect.width <= 0 || targetRect.height <= 0) return null;
  const left = Math.max(sourceRect.left, targetRect.left);
  const top = Math.max(sourceRect.top, targetRect.top);
  const right = Math.min(sourceRect.left + sourceRect.width, targetRect.left + targetRect.width);
  const bottom = Math.min(sourceRect.top + sourceRect.height, targetRect.top + targetRect.height);
  if (right <= left || bottom <= top) return null;
  return {
    sx: (left - sourceRect.left) / sourceRect.width * sourceWidth,
    sy: (top - sourceRect.top) / sourceRect.height * sourceHeight,
    sw: (right - left) / sourceRect.width * sourceWidth,
    sh: (bottom - top) / sourceRect.height * sourceHeight,
    dx: (left - targetRect.left) / targetRect.width,
    dy: (top - targetRect.top) / targetRect.height,
    dw: (right - left) / targetRect.width,
    dh: (bottom - top) / targetRect.height,
  };
}