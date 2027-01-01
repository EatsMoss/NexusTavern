import { PluginExtensionError } from './extensionErrors.js';
import { PluginAccessError } from './errors.js';
import { copyPluginStorageValue, validatePluginStorageKey } from './storageContracts.js';
import { validatePluginTheme } from './themeContracts.js';

/** Host-only adapters. Providers must call authorize inside their commit lock, immediately before writing. */
export function createPluginExtensionHost({ access, storage, theme } = {}) {
  if (!access || storage && (typeof storage.read !== 'function' || typeof storage.write !== 'function')
    || theme && (typeof theme.read !== 'function' || typeof theme.subscribe !== 'function')) {
    throw new TypeError('Invalid plugin extension adapters.');
  }
  return Object.freeze({ bind(lifecycle) {
    const binding = access.bind(lifecycle);
    const run = async (capability, work) => {
      const lease = binding.createCapabilityLease(capability);
      try {
        await Promise.resolve(); lease.assertCurrent();
        const task = Promise.resolve().then(() => work(lease.assertCurrent));
        lease.track(task);
        let value;
        try { value = await task; }
        catch (error) {
          if (error instanceof PluginExtensionError || error instanceof PluginAccessError) throw error;
          const known = ['PLUGIN_STORAGE_CONFLICT', 'PLUGIN_STORAGE_INVALID', 'PLUGIN_STORAGE_QUOTA', 'PLUGIN_STORAGE_REQUEST_INVALID'];
          throw new PluginExtensionError(known.includes(error?.code) ? error.code : 'PLUGIN_STORAGE_FAILED');
        }
        lease.assertCurrent(); return value;
      } finally { lease.close(); }
    };
    const unavailable = () => { throw new PluginExtensionError('PLUGIN_EXTENSION_UNAVAILABLE'); };
    return Object.freeze({
      storage: Object.freeze({
        read(...args) {
          if (args.length !== 1) return Promise.reject(new PluginExtensionError('PLUGIN_STORAGE_REQUEST_INVALID'));
          return run('storage.read', async (authorize) => {
            const key = validatePluginStorageKey(args[0]);
            if (!storage) unavailable();
            const result = await storage.read(lifecycle.pluginId, key, authorize);
            if (!result || Object.keys(result).sort().join(',') !== 'revision,value'
              || !Number.isSafeInteger(result.revision) || result.revision < 0) throw new PluginExtensionError('PLUGIN_STORAGE_INVALID');
            return { revision: result.revision, value: copyPluginStorageValue(result.value) };
          });
        },
        write(...args) {
          if (args.length !== 3) return Promise.reject(new PluginExtensionError('PLUGIN_STORAGE_REQUEST_INVALID'));
          return run('storage.write', async (authorize) => {
            const [key, raw, revision] = args;
            validatePluginStorageKey(key);
            const value = copyPluginStorageValue(raw);
            if (!Number.isSafeInteger(revision) || revision < 0) throw new PluginExtensionError('PLUGIN_STORAGE_REQUEST_INVALID');
            if (!storage) unavailable();
            const result = await storage.write(lifecycle.pluginId, key, value, revision, authorize);
            if (!result || Object.keys(result).sort().join(',') !== 'revision,value'
              || !Number.isSafeInteger(result.revision) || result.revision <= revision) throw new PluginExtensionError('PLUGIN_STORAGE_INVALID');
            return { revision: result.revision, value: copyPluginStorageValue(result.value) };
          });
        },
      }),
      ui: Object.freeze({
        getTheme(...args) {
          return run('ui.panel', () => {
            if (args.length || !theme) unavailable();
            return validatePluginTheme(theme.read());
          });
        },
        subscribeTheme(listener) {
          if (typeof listener !== 'function' || !theme) unavailable();
          const lease = binding.createCapabilityLease('ui.panel');
          let unsubscribe;
          let closed = false;
          const close = () => {
            if (closed) return;
            closed = true;
            try { unsubscribe?.(); } finally { lease.close(); lease.signal.removeEventListener('abort', close); }
          };
          try {
            unsubscribe = theme.subscribe(() => {
              if (closed) return;
              try { lease.assertCurrent(); Promise.resolve(listener()).catch(() => close()); } catch { close(); }
            });
            if (typeof unsubscribe !== 'function') throw new PluginExtensionError('PLUGIN_THEME_INVALID');
            lifecycle.onDispose(close);
            lease.signal.addEventListener('abort', close, { once: true });
            if (lease.signal.aborted) close();
            return close;
          } catch (error) { close(); throw error; }
        },
      }),
    });
  } });
}
