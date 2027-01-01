import { PluginContractError } from './errors.js';

/** Experimental contract version; independent of the application release version. */
export const PLUGIN_API_VERSION = Object.freeze({ major: 1, minor: 0 });

function isVersionRecord(value, minorKey) {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false;
  const prototype = Object.getPrototypeOf(value);
  if (prototype !== null && prototype !== Object.prototype) return false;
  const keys = Reflect.ownKeys(value);
  if (keys.length !== 2 || !keys.includes('major') || !keys.includes(minorKey)) return false;
  return keys.every((key) => {
    const descriptor = Object.getOwnPropertyDescriptor(value, key);
    return descriptor.enumerable && Object.hasOwn(descriptor, 'value')
      && Number.isSafeInteger(descriptor.value) && descriptor.value >= (key === 'major' ? 1 : 0);
  });
}

/**
 * @param {{ major: number, minMinor: number }} requirement
 * @param {{ major: number, minor: number }} hostApi
 * @returns {boolean} False includes malformed versions; no coercion or range guessing.
 */
export function isPluginApiCompatible(requirement, hostApi = PLUGIN_API_VERSION) {
  return isVersionRecord(requirement, 'minMinor') && isVersionRecord(hostApi, 'minor')
    && requirement.major === hostApi.major && requirement.minMinor <= hostApi.minor;
}

export function assertPluginApiCompatible(requirement, hostApi = PLUGIN_API_VERSION) {
  if (!isVersionRecord(requirement, 'minMinor')) {
    throw new PluginContractError('PLUGIN_MANIFEST_INVALID', 'api');
  }
  if (!isVersionRecord(hostApi, 'minor')) throw new PluginContractError('PLUGIN_MANIFEST_INVALID', 'hostApi');
  if (!isPluginApiCompatible(requirement, hostApi)) {
    throw new PluginContractError('PLUGIN_API_INCOMPATIBLE', 'api');
  }
}
