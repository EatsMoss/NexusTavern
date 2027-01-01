export { PLUGIN_API_VERSION, isPluginApiCompatible } from '../../src/core/plugins/apiVersion.js';
export { getPluginCapabilityCatalog } from '../../src/core/plugins/capabilities.js';
export { parsePluginManifest, validatePluginManifest } from '../../src/core/plugins/manifest.js';
export { getPluginManifestSchema } from '../../src/core/plugins/manifestSchema.js';
export { PluginContractError, PluginAccessError } from '../../src/core/plugins/errors.js';
export { PluginExtensionError } from '../../src/core/plugins/extensionErrors.js';
export { validatePluginStorageKey, copyPluginStorageValue } from '../../src/core/plugins/storageContracts.js';
export { PLUGIN_THEME_TOKENS, validatePluginTheme } from '../../src/core/plugins/themeContracts.js';
export { PluginIntegrationError, PLUGIN_INTEGRATION_OPERATIONS,
  validatePluginIntegrationRequest } from '../../src/core/plugins/integrationContracts.js';

/** No implicit activation, grants or global API singleton. Each mount receives its own bound context. */
export function definePlugin(activate) {
  if (typeof activate !== 'function') throw new TypeError('Supply a plugin activate function.');
  return activate;
}
