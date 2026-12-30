import { PluginPackageError, PLUGIN_PACKAGE_RUNTIME_CAPABILITIES } from './packageContracts.js';

/** Merge author metadata without silently choosing between conflicting execution declarations. */
export function resolvePluginPackageDescriptor(manifest, legacy) {
  const fail = () => { throw new PluginPackageError('PLUGIN_PACKAGE_INVALID'); };
  const fields = ['runtime', 'dataVersion', 'migrations', 'handler'];
  if (legacy !== undefined && (!legacy || Object.getPrototypeOf(legacy) !== Object.prototype
    || Reflect.ownKeys(legacy).some((key) => !['packageVersion', ...fields].includes(key))
    || legacy.packageVersion !== 1 || !Object.hasOwn(legacy, 'runtime') || !Object.hasOwn(legacy, 'dataVersion'))) fail();
  const descriptor = { packageVersion: 1, runtime: manifest.permissions.required.includes('ui.panel') ? 'document' : 'worker', dataVersion: 1, migrations: [] };
  for (const field of fields) {
    if (legacy && Object.hasOwn(legacy, field)) descriptor[field] = legacy[field];
    if (Object.hasOwn(manifest, field)) {
      if (legacy && Object.hasOwn(legacy, field) && JSON.stringify(legacy[field]) !== JSON.stringify(manifest[field])) fail();
      descriptor[field] = manifest[field];
    }
  }
  if (!Object.hasOwn(PLUGIN_PACKAGE_RUNTIME_CAPABILITIES, descriptor.runtime)
    || !Number.isSafeInteger(descriptor.dataVersion) || descriptor.dataVersion < 1 || descriptor.dataVersion > 1000
    || !Array.isArray(descriptor.migrations) || descriptor.migrations.length > 32) fail();
  if (descriptor.handler !== undefined && (descriptor.runtime !== 'document' || typeof descriptor.handler !== 'string'
    || !/^[a-zA-Z0-9][a-zA-Z0-9._-]*(?:\/[a-zA-Z0-9][a-zA-Z0-9._-]*)*\.m?js$/.test(descriptor.handler)
    || descriptor.handler.split('/').some((part) => part === '.' || part === '..' || part.endsWith('.')
      || /^(?:con|prn|aux|nul|com[1-9]|lpt[1-9])(?:\.|$)/i.test(part))
    || descriptor.handler === manifest.entry.client)) fail();
  if (manifest.surfaces?.length && (descriptor.runtime !== 'document'
    || manifest.surfaces.some((surface) => surface !== 'settings') && !descriptor.handler)) fail();
  return structuredClone(descriptor);
}