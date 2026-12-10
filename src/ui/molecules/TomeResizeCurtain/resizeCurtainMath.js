export function clampResizeSize(value, minSize, maxSize) {
  return Math.max(minSize, Math.min(Math.max(minSize, maxSize), Math.round(value)));
}

export function resolveResizeSize({ startSize, startX, startY, clientX, clientY, orientation = 'vertical', side = 'left', minSize, maxSize, symmetric = false }) {
  const delta = orientation === 'horizontal' ? clientY - startY : clientX - startX;
  return clampResizeSize(startSize + delta * (side === 'left' ? 1 : -1) * (symmetric ? 2 : 1), minSize, maxSize);
}