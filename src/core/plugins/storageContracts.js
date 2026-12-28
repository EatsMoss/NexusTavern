import { PluginExtensionError } from './extensionErrors.js';

export const PLUGIN_STORAGE_MAX_VALUE_BYTES = 8 * 1024;
export const PLUGIN_STORAGE_MAX_NAMESPACE_BYTES = 64 * 1024;
export const PLUGIN_STORAGE_MAX_KEYS = 32;

export function validatePluginStorageKey(key) {
  if (typeof key !== 'string' || !/^[a-z][a-z0-9.-]{0,63}$/.test(key)
    || ['constructor', 'prototype', '__proto__'].includes(key)) {
    throw new PluginExtensionError('PLUGIN_STORAGE_REQUEST_INVALID');
  }
  return key;
}

export function copyPluginStorageValue(value) {
  let count = 0;
  const visit = (current, depth) => {
    if (++count > 4096 || depth > 12) throw new PluginExtensionError('PLUGIN_STORAGE_REQUEST_INVALID');
    if (current === null || typeof current === 'boolean' || typeof current === 'string') return;
    if (typeof current === 'number' && Number.isFinite(current)) return;
    if (!current || typeof current !== 'object') throw new PluginExtensionError('PLUGIN_STORAGE_REQUEST_INVALID');
    const array = Array.isArray(current);
    if (Object.getPrototypeOf(current) !== (array ? Array.prototype : Object.prototype)
      && !(Object.getPrototypeOf(current) === null && !array)) throw new PluginExtensionError('PLUGIN_STORAGE_REQUEST_INVALID');
    for (const key of Reflect.ownKeys(current)) {
      if (array && key === 'length') continue;
      const descriptor = Object.getOwnPropertyDescriptor(current, key);
      if (typeof key !== 'string' || ['__proto__', 'constructor', 'prototype'].includes(key)
        || !descriptor.enumerable || !Object.hasOwn(descriptor, 'value')) throw new PluginExtensionError('PLUGIN_STORAGE_REQUEST_INVALID');
      visit(descriptor.value, depth + 1);
    }
    if (array && (Object.keys(current).length !== current.length
      || Array.from({ length: current.length }, (_, index) => String(index)).some((key) => !Object.hasOwn(current, key)))) {
      throw new PluginExtensionError('PLUGIN_STORAGE_REQUEST_INVALID');
    }
  };
  visit(value, 0);
  const json = JSON.stringify(value);
  if (new TextEncoder().encode(json).length > PLUGIN_STORAGE_MAX_VALUE_BYTES) throw new PluginExtensionError('PLUGIN_STORAGE_QUOTA');
  return JSON.parse(json);
}

export function validatePluginStorageRecord(raw) {
  try {
    if (!raw || Object.keys(raw).sort().join(',') !== 'revision,schemaVersion,values'
      || raw.schemaVersion !== 1 || !Number.isSafeInteger(raw.revision) || raw.revision < 0
      || !raw.values || Array.isArray(raw.values) || Object.getPrototypeOf(raw.values) !== Object.prototype
      || Object.keys(raw.values).length > PLUGIN_STORAGE_MAX_KEYS) throw new Error();
    for (const [key, value] of Object.entries(raw.values)) { validatePluginStorageKey(key); copyPluginStorageValue(value); }
    if (new TextEncoder().encode(JSON.stringify(raw)).length > PLUGIN_STORAGE_MAX_NAMESPACE_BYTES) throw new Error();
    return structuredClone(raw);
  } catch { throw new PluginExtensionError('PLUGIN_STORAGE_INVALID'); }
}

export function updatePluginStorageRecord(record, key, value, expectedRevision) {
  validatePluginStorageKey(key);
  if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 0) throw new PluginExtensionError('PLUGIN_STORAGE_REQUEST_INVALID');
  const copy = copyPluginStorageValue(value);
  if (record.revision !== expectedRevision) throw new PluginExtensionError('PLUGIN_STORAGE_CONFLICT');
  if (record.revision >= Number.MAX_SAFE_INTEGER) throw new PluginExtensionError('PLUGIN_STORAGE_QUOTA');
  const next = { schemaVersion: 1, revision: record.revision + 1, values: { ...record.values, [key]: copy } };
  if (Object.keys(next.values).length > PLUGIN_STORAGE_MAX_KEYS
    || new TextEncoder().encode(JSON.stringify(next)).length > PLUGIN_STORAGE_MAX_NAMESPACE_BYTES) {
    throw new PluginExtensionError('PLUGIN_STORAGE_QUOTA');
  }
  return next;
}
