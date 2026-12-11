export function isStreamTabHidden() {
  return typeof document !== 'undefined' && document.visibilityState === 'hidden';
}

export function subscribeStreamVisibility(flush) {
  if (typeof document === 'undefined') return () => {};
  document.addEventListener('visibilitychange', flush);
  return () => document.removeEventListener('visibilitychange', flush);
}