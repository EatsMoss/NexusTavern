export const EXIT_KEYFRAMES = [
  { opacity: 1, transform: 'translateY(0px)' },
  { opacity: 0, transform: 'translateY(-4px)' },
];

export function resolveExitMotionTokens(style) {
  const raw = style.getPropertyValue('--md-sys-motion-duration-short').trim();
  const value = Number.parseFloat(raw);
  return {
    duration: value > 0 ? value * (raw.endsWith('ms') ? 1 : 1000) : 150,
    easing: style.getPropertyValue('--md-sys-motion-easing-standard').trim() || 'cubic-bezier(0.2, 0, 0, 1)',
    fill: 'forwards',
  };
}

/** Shared M3 exit primitive; the owner commits removal and cancels the animation. */
export function animateExit(element) {
  if (!element || typeof element.animate !== 'function' ||
    window.matchMedia('(prefers-reduced-motion: reduce)').matches) return null;
  return element.animate(EXIT_KEYFRAMES, resolveExitMotionTokens(getComputedStyle(element)));
}