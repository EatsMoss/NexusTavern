import { createIsolatedPluginHost } from './isolatedHost.js';
import { createPluginDocumentSandbox, validatePluginDocumentAssets } from './documentSandbox.js';
import { PluginExtensionError } from '../../core/plugins/extensionErrors.js';
import { createPluginExtensionHost } from '../../core/plugins/extensions.js';
import { createPluginRuntimeSync } from '../../core/plugins/runtimeSync.js';

/** Separate opt-in from PL2. Ordinary AppShell and worker-only hosts remain unchanged. */
export function createDocumentPluginHost({ acceptDocumentRisks = false, container, storage, theme, ...options } = {}) {
  if (acceptDocumentRisks !== true) throw new PluginExtensionError('PLUGIN_DOCUMENT_OPT_IN_REQUIRED');
  const assets = new Map();
  const runtimeSync = createPluginRuntimeSync();
  const syncedStorage = storage && { read: (...args) => storage.read(...args), async write(id, key, value, revision, authorize) {
    const result = await storage.write(id, key, value, revision, authorize); authorize();
    runtimeSync.publishStorage(id, { scope: 'global', key, revision: result.revision }); return result;
  } };
  const host = createIsolatedPluginHost({ ...options, documentCapabilities: true,
    hostOptions: { ...options.hostOptions, runtimeSync, extensionAdapters: { storage: syncedStorage, theme }, createExtensionHost: createPluginExtensionHost },
    createSandbox(parameters) {
      const sync = parameters.context.bindRuntimeSync(parameters.context);
      return createPluginDocumentSandbox({ ...parameters, context: { ...parameters.context, runtime: sync.runtime,
        events: { ...parameters.context.events, onStorageChanged: sync.onStorageChanged } }, container, acceptDocumentRisks,
        css: assets.get(parameters.context.pluginId) ?? '' });
    } });
  return Object.freeze({ ...host,
    get closed() { return host.closed; }, get safeMode() { return host.safeMode; },
    register(manifest, source, css = '') {
      validatePluginDocumentAssets(source, css);
      const result = host.register(manifest, source); assets.set(result.id, css); return result;
    },
    unregister(id) { const result = host.unregister(id); assets.delete(id); return result; },
  });
}
