/** Build compositor-only M3 motion from positions relative to the chat track. */
export function getMessageStructureKeyframes(previousTop, nextTop, entering = false) {
  if (entering) return [
    { opacity: 0, transform: 'translateY(12px)' },
    { opacity: 1, transform: 'translateY(0px)' },
  ];
  if (!Number.isFinite(previousTop) || !Number.isFinite(nextTop)) return null;
  const offset = previousTop - nextTop;
  if (Math.abs(offset) < 1) return null;
  return [{ transform: `translateY(${offset}px)` }, { transform: 'translateY(0px)' }];
}

export function resolveMessageStructureMotionTokens(style) {
  const duration = style.getPropertyValue('--md-sys-motion-duration-medium').trim();
  const value = Number.parseFloat(duration);
  return {
    duration: Number.isFinite(value) && value > 0 ? value * (duration.endsWith('ms') ? 1 : 1000) : 250,
    easing: style.getPropertyValue('--md-sys-motion-easing-standard').trim() || 'cubic-bezier(0.2, 0, 0, 1)',
  };
}