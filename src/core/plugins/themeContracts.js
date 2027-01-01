import { PluginExtensionError } from './extensionErrors.js';

export const PLUGIN_THEME_TOKENS = Object.freeze([
  '--md-sys-color-background', '--md-sys-color-on-background', '--md-sys-color-surface',
  '--md-sys-color-surface-container', '--md-sys-color-surface-container-high',
  '--md-sys-color-on-surface', '--md-sys-color-on-surface-variant', '--md-sys-color-primary',
  '--md-sys-color-on-primary', '--md-sys-color-outline', '--md-sys-color-outline-variant',
  '--md-sys-color-error',
]);

export function validatePluginTheme(raw) {
  if (!raw || Object.keys(raw).sort().join(',') !== 'mode,reducedMotion,tokens'
    || !['light', 'dark'].includes(raw.mode) || typeof raw.reducedMotion !== 'boolean'
    || !raw.tokens || Array.isArray(raw.tokens) || Object.keys(raw.tokens).length > PLUGIN_THEME_TOKENS.length) {
    throw new PluginExtensionError('PLUGIN_THEME_INVALID');
  }
  const tokens = {};
  for (const [key, value] of Object.entries(raw.tokens)) {
    if (!PLUGIN_THEME_TOKENS.includes(key) || typeof value !== 'string' || value.length > 96
      || !/^(?:#(?:[a-f\d]{3}|[a-f\d]{4}|[a-f\d]{6}|[a-f\d]{8})|rgba?\([\d.,% /]+\))$/i.test(value)) throw new PluginExtensionError('PLUGIN_THEME_INVALID');
    tokens[key] = value;
  }
  return { mode: raw.mode, reducedMotion: raw.reducedMotion, tokens };
}
