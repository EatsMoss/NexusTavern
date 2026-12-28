import { PluginExtensionError } from './extensionErrors.js';

export const PLUGIN_DOCUMENT_MAX_SOURCE_BYTES = 1024 * 1024;
export const PLUGIN_DOCUMENT_MAX_CSS_BYTES = 128 * 1024;
export function validatePluginDocumentAssets(source, css = '') {
  for (const [value, maximum] of [[source, PLUGIN_DOCUMENT_MAX_SOURCE_BYTES], [css, PLUGIN_DOCUMENT_MAX_CSS_BYTES]]) {
    if (typeof value !== 'string' || value.length > maximum || new TextEncoder().encode(value).length > maximum) {
      throw new PluginExtensionError('PLUGIN_DOCUMENT_SOURCE_INVALID');
    }
  }
  if (!source.trim()) throw new PluginExtensionError('PLUGIN_DOCUMENT_SOURCE_INVALID');
}
