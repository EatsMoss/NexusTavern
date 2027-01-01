import { PLUGIN_THEME_TOKENS, validatePluginTheme } from '../../core/plugins/themeContracts.js';

/** Reads only supported presentation tokens, never user settings or CSS source. */
export function createPluginThemeBridge(element = document.documentElement) {
  const listeners = new Set();
  const motion = matchMedia('(prefers-reduced-motion: reduce)');
  const notify = () => { for (const listener of listeners) listener(); };
  const observer = new MutationObserver(notify);
  observer.observe(element, { attributes: true, attributeFilter: ['data-theme', 'style', 'class'] });
  motion.addEventListener('change', notify);
  return Object.freeze({
    read() {
      const style = getComputedStyle(element);
      const tokens = {};
      for (const token of PLUGIN_THEME_TOKENS) {
        const value = style.getPropertyValue(token).trim();
        if (value) tokens[token] = value;
      }
      return validatePluginTheme({ mode: element.dataset.theme === 'light' ? 'light' : 'dark',
        reducedMotion: motion.matches, tokens });
    },
    subscribe(listener) { listeners.add(listener); return () => listeners.delete(listener); },
    close() { observer.disconnect(); motion.removeEventListener('change', notify); listeners.clear(); },
  });
}
