import { PluginAccessError, PluginRuntimeError } from './errors.js';
import { PluginRpcError } from './rpcErrors.js';

const definitions = {
  PLUGIN_MANAGER_FAILED: [500, 'Plugin management failed. Check the current state before retrying.'],
  PLUGIN_MANAGER_OWNER_ONLY: [403, 'External plugin management is restricted to the host PC.'],
  PLUGIN_MANAGER_DISCONNECTED: [503, 'Plugin management is disconnected. Reconnect before enabling plugins.'],
  PLUGIN_MANAGER_STALE: [409, 'The plugin registration changed. Review the current version and permissions.'],
  PLUGIN_MANAGER_BUSY: [409, 'A plugin management operation is already running.'],
  PLUGIN_POLICY_INVALID: [400, 'Invalid plugin execution policy.'],
  PLUGIN_POLICY_CONFLICT: [409, 'Plugin policy changed in another client. Refresh before trying again.'],
};
export class PluginManagerError extends Error {
  constructor(code) {
    const definition = Object.hasOwn(definitions, code) && definitions[code];
    if (!definition) throw new TypeError('Invalid plugin manager diagnostic.');
    super(definition[1]); this.code = code; this.status = definition[0];
  }
  toJSON() { return { ok: false, code: this.code, error: this.message }; }
}

/** Reconstruct allowlisted diagnostics; never copy exception text, stack or arbitrary fields. */
export function pluginManagerDiagnostic(error) {
  const code = error?.code;
  for (const create of [() => new PluginManagerError(code), () => new PluginRuntimeError(code, 'enable'),
    () => new PluginAccessError(code, 'enable'), () => new PluginRpcError(code)]) {
    try { return create().toJSON(); } catch { /* Try the next fixed catalog. */ }
  }
  return new PluginManagerError('PLUGIN_MANAGER_FAILED').toJSON();
}

export function validatePluginPolicy(raw) {
  if (!raw || Object.getPrototypeOf(raw) !== Object.prototype || Object.keys(raw).length !== 3
    || raw.version !== 1 || typeof raw.safeMode !== 'boolean'
    || !Number.isSafeInteger(raw.revision) || raw.revision < 0 || raw.revision >= Number.MAX_SAFE_INTEGER) {
    throw new PluginManagerError('PLUGIN_POLICY_INVALID');
  }
  return { version: 1, safeMode: raw.safeMode, revision: raw.revision };
}
