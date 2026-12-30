import { PluginExtensionError } from './extensionErrors.js';
import { PLUGIN_BUNDLE_MAX_BYTES } from './resourceLimits.js';

export const PLUGIN_DOCUMENT_MAX_SOURCE_BYTES = PLUGIN_BUNDLE_MAX_BYTES;
export const PLUGIN_DOCUMENT_MAX_CSS_BYTES = PLUGIN_BUNDLE_MAX_BYTES;
export function validatePluginDocumentAssets(source, css = '') {
  for (const [value, maximum] of [[source, PLUGIN_DOCUMENT_MAX_SOURCE_BYTES], [css, PLUGIN_DOCUMENT_MAX_CSS_BYTES]]) {
    if (typeof value !== 'string' || value.length > maximum || new TextEncoder().encode(value).length > maximum) {
      throw new PluginExtensionError('PLUGIN_DOCUMENT_SOURCE_INVALID');
    }
  }
  if (!source.trim()) throw new PluginExtensionError('PLUGIN_DOCUMENT_SOURCE_INVALID');
}
