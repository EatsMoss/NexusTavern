import { PluginPackageError } from '../../src/core/plugins/packageContracts.js';

/** Owner-controlled approvals, deliberately separate from plugin storage and grants. */
export function validatePluginConsents(value = {}) {
  const fail = () => { throw new PluginPackageError('PLUGIN_PACKAGE_INVALID'); };
  if (!value || Object.getPrototypeOf(value) !== Object.prototype
    || Object.keys(value).some((key) => !['connectors', 'connections', 'generationTarget', 'autoHistoryWrite'].includes(key))) fail();
  const result = { connectors: [], connections: [], generationTarget: null, autoHistoryWrite: false };
  for (const key of ['connectors', 'connections']) {
    const ids = value[key] === undefined ? [] : value[key];
    if (!Array.isArray(ids) || ids.length > 256 || ids.some((id) => typeof id !== 'string' || !id || id.length > 200)
      || new Set(ids).size !== ids.length) fail();
    result[key] = [...ids];
  }
  if (value.generationTarget != null) {
    const target = value.generationTarget;
    if (Object.getPrototypeOf(target) !== Object.prototype || Object.keys(target).sort().join(',') !== 'connectionId,modelId'
      || ['connectionId', 'modelId'].some((key) => typeof target[key] !== 'string' || !target[key] || target[key].length > 200)) fail();
    result.generationTarget = { ...target };
  }
  if (value.autoHistoryWrite !== undefined && typeof value.autoHistoryWrite !== 'boolean') fail();
  result.autoHistoryWrite = value.autoHistoryWrite ?? false;
  return result;
}

export function filterPluginConsents(consents, grants, manifest) {
  const result = validatePluginConsents(consents);
  result.connectors = grants.includes('network.configured')
    ? result.connectors.filter((id) => manifest.connections?.some((item) => item.id === id)) : [];
  if (!grants.includes('connections.endpoint.invoke')) result.connections = [];
  if (!grants.includes('generation.request') || !grants.includes('generation.automatic')) result.generationTarget = null;
  if (!grants.includes('history.write')) result.autoHistoryWrite = false;
  return result;
}