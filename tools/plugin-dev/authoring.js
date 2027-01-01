// Explicit local dev surface, not a published SDK, external loader, production host or permission grant.
export { PLUGIN_API_VERSION, isPluginApiCompatible } from '../../src/core/plugins/apiVersion.js';
export { getPluginCapabilityCatalog } from '../../src/core/plugins/capabilities.js';
export { PluginAccessError, PluginContractError, PluginRuntimeError } from '../../src/core/plugins/errors.js';
export { parsePluginManifest, validatePluginManifest } from '../../src/core/plugins/manifest.js';
export { getPluginManifestSchema } from '../../src/core/plugins/manifestSchema.js';
export { checkPluginDirectory, getPluginDevCapabilityCatalog } from './check.js';
export { createPluginDevFixture } from './fixture.js';

/** @typedef {import('../../src/core/plugins/manifest.js').PluginManifest} PluginManifest */
/** @typedef {import('../../src/core/plugins/authorContracts.js').PluginSelectedChat} PluginSelectedChat */
/** @typedef {import('../../src/core/plugins/authorContracts.js').PluginSelectedChatSnapshot} PluginSelectedChatSnapshot */
/** @typedef {import('../../src/core/plugins/authorContracts.js').PluginCleanupCallback} PluginCleanupCallback */
/** @typedef {import('../../src/core/plugins/authorContracts.js').PluginSelectedChatListener} PluginSelectedChatListener */
/** @typedef {import('../../src/core/plugins/authorContracts.js').PluginReadContext} PluginReadContext */
/** @typedef {import('../../src/core/plugins/authorContracts.js').PluginReadEvents} PluginReadEvents */
/** @typedef {import('../../src/core/plugins/authorContracts.js').PluginActivationContext} PluginActivationContext */
/** @typedef {import('../../src/core/plugins/authorContracts.js').TrustedPluginAdapter} TrustedPluginAdapter */
