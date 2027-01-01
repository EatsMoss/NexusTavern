import { PLUGIN_PACKAGE_ZIP_MAX_BYTES, PLUGIN_PACKAGE_UNPACKED_MAX_BYTES, PLUGIN_PACKAGE_FILE_MAX_COUNT } from './resourceLimits.js';

const definitions = {
  PLUGIN_PACKAGE_INVALID: [400, 'Invalid plugin package. Supply a self-contained ZIP with manifest.json and its bundled ESM entry.'],
  PLUGIN_PACKAGE_UNSAFE: [400, 'The package contains unsafe paths, duplicate files or unsupported archive features.'],
  PLUGIN_PACKAGE_LIMIT: [413, 'The plugin package exceeds the supported download or unpacking limits.'],
  PLUGIN_PACKAGE_SOURCE: [400, 'The entry must export activate and contain no external or dynamic imports.'],
  PLUGIN_PACKAGE_UNSUPPORTED: [400, 'This package requires an API or capability not supported by the installed runtime.'],
  PLUGIN_PACKAGE_CONFLICT: [409, 'The installed package changed. Review it again before confirming.'],
  PLUGIN_PACKAGE_IDENTITY: [409, 'Updates must keep the plugin ID and source and increase the version.'],
  PLUGIN_PACKAGE_GRANTS: [400, 'Review the requested permissions and explicitly accept document mode before installation.'],
  PLUGIN_PACKAGE_MIGRATION: [400, 'A complete supported data migration is required. The installed package and data were kept.'],
  PLUGIN_PACKAGE_BUSY: [409, 'Another package operation is running, or a plugin tab has not confirmed cleanup. Close that tab or restart the host before retrying.'],
  PLUGIN_PACKAGE_NOT_FOUND: [404, 'The plugin package or review has expired. Select the package again.'],
  PLUGIN_PACKAGE_STORAGE: [500, 'Plugin data is invalid or could not be saved. The original was not replaced.'],
  PLUGIN_GITHUB_URL: [400, 'Use a public HTTPS GitHub repository, release or release ZIP asset link without credentials.'],
  PLUGIN_GITHUB_DESTINATION: [400, 'The download destination or DNS address is not allowed.'],
  PLUGIN_GITHUB_MISSING: [404, 'No ready plugin ZIP was found in this release. Repository source archives are not installable plugins.'],
  PLUGIN_GITHUB_AMBIGUOUS: [400, 'Select a release asset before downloading.'],
  PLUGIN_GITHUB_RATE_LIMIT: [429, 'GitHub rate limit reached. Try again later.'],
  PLUGIN_GITHUB_UNAVAILABLE: [503, 'GitHub is unavailable or returned an invalid response. The installed version was kept.'],
  PLUGIN_PACKAGE_CANCELLED: [408, 'The package operation was cancelled or timed out.'],
};

export class PluginPackageError extends Error {
  constructor(code) {
    const definition = Object.hasOwn(definitions, code) && definitions[code];
    if (!definition) throw new TypeError('Invalid plugin package diagnostic.');
    super(definition[1]); this.code = code; this.status = definition[0];
  }
  toJSON() { return { ok: false, code: this.code, error: this.message }; }
}

export function pluginPackageDiagnostic(error) {
  return new PluginPackageError(Object.hasOwn(definitions, error?.code) ? error.code : 'PLUGIN_PACKAGE_STORAGE').toJSON();
}

export const PLUGIN_PACKAGE_MAX_BYTES = PLUGIN_PACKAGE_ZIP_MAX_BYTES;
export const PLUGIN_PACKAGE_MAX_UNPACKED_BYTES = PLUGIN_PACKAGE_UNPACKED_MAX_BYTES;
export const PLUGIN_PACKAGE_MAX_FILES = PLUGIN_PACKAGE_FILE_MAX_COUNT;
export const PLUGIN_PACKAGE_RUNTIME_CAPABILITIES = Object.freeze({
  worker: Object.freeze(['text.display', 'messages.send.intercept', 'context.chat.read', 'commands.chat.generation.stop', 'messages.selected.read', 'generation.request', 'generation.automatic',
    'history.read', 'history.write', 'context.card.read', 'context.persona.read', 'context.lore.read', 'events.chat.read', 'storage.read', 'storage.write', 'prompt.contribute', 'tools.execute', 'integrations.external.read', 'integrations.local.read', 'integrations.local.submit', 'connections.endpoint.invoke', 'network.configured']),
  document: Object.freeze(['text.display', 'messages.send.intercept', 'context.chat.read', 'commands.chat.generation.stop', 'storage.read', 'storage.write', 'ui.panel', 'messages.selected.read', 'generation.request',
    'generation.automatic',
    'history.read', 'history.write', 'context.card.read', 'context.persona.read', 'context.lore.read', 'events.chat.read', 'prompt.contribute', 'tools.execute', 'integrations.external.read', 'integrations.local.read', 'integrations.local.submit', 'connections.endpoint.invoke', 'network.configured']),
});

export function assertPluginPackageId(id) {
  if (typeof id !== 'string' || id.length > 128 || !/^[a-z][a-z0-9-]*(?:\.[a-z][a-z0-9-]*)+$/.test(id)
    || id.split('.').some((part) => /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9]|constructor|prototype|__proto__)$/.test(part))) {
    throw new PluginPackageError('PLUGIN_PACKAGE_UNSAFE');
  }
  return id;
}

/** SemVer precedence, including prereleases; build metadata never makes an update newer. */
export function comparePluginVersions(left, right) {
  const parts = (value) => value.split('+')[0].split('-');
  const [a, ...ap] = parts(left); const [b, ...bp] = parts(right);
  const an = a.split('.').map(Number); const bn = b.split('.').map(Number);
  for (let index = 0; index < 3; index += 1) if (an[index] !== bn[index]) return Math.sign(an[index] - bn[index]);
  if (!ap.length || !bp.length) return ap.length === bp.length ? 0 : ap.length ? -1 : 1;
  const ax = ap.join('-').split('.'); const bx = bp.join('-').split('.');
  for (let index = 0; index < Math.max(ax.length, bx.length); index += 1) {
    if (ax[index] === bx[index]) continue;
    if (ax[index] === undefined || bx[index] === undefined) return ax[index] === undefined ? -1 : 1;
    const numericA = /^\d+$/.test(ax[index]); const numericB = /^\d+$/.test(bx[index]);
    if (numericA !== numericB) return numericA ? -1 : 1;
    if (numericA) return ax[index].length !== bx[index].length ? Math.sign(ax[index].length - bx[index].length)
      : ax[index] > bx[index] ? 1 : -1;
    return ax[index] > bx[index] ? 1 : -1;
  }
  return 0;
}
