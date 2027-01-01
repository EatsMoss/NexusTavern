import { PluginRuntimeError } from './errors.js';

/** Internal validation shared by the registry and host composition; adapters are trusted host code. */
export function validatePluginAdapter(adapter) {
  if (!adapter || typeof adapter !== 'object' || Array.isArray(adapter)) {
    throw new PluginRuntimeError('PLUGIN_ADAPTER_INVALID', 'register');
  }
  const prototype = Object.getPrototypeOf(adapter);
  const keys = Reflect.ownKeys(adapter);
  if (prototype !== Object.prototype && prototype !== null || !keys.includes('activate')
    || keys.some((key) => key !== 'activate' && key !== 'deactivate')) {
    throw new PluginRuntimeError('PLUGIN_ADAPTER_INVALID', 'register');
  }
  const result = {};
  for (const key of keys) {
    const descriptor = Object.getOwnPropertyDescriptor(adapter, key);
    if (!descriptor.enumerable || !Object.hasOwn(descriptor, 'value') || typeof descriptor.value !== 'function') {
      throw new PluginRuntimeError('PLUGIN_ADAPTER_INVALID', 'register');
    }
    result[key] = descriptor.value;
  }
  return result;
}
