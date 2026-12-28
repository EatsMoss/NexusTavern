import { createIsolatedPluginHost } from './isolatedHost.js';
import { createPluginDocumentSandbox, validatePluginDocumentAssets } from './documentSandbox.js';
import { PluginExtensionError } from '../../core/plugins/extensionErrors.js';
import { createPluginExtensionHost } from '../../core/plugins/extensions.js';

/** Separate opt-in from PL2. Ordinary AppShell and worker-only hosts remain unchanged. */
export function createDocumentPluginHost({ acceptDocumentRisks = false, container, storage, theme, ...options } = {}) {
  if (acceptDocumentRisks !== true) throw new PluginExtensionError('PLUGIN_DOCUMENT_OPT_IN_REQUIRED');
  const assets = new Map();
  const host = createIsolatedPluginHost({ ...options, documentCapabilities: true,
    hostOptions: { ...options.hostOptions, extensionAdapters: { storage, theme }, createExtensionHost: createPluginExtensionHost },
    createSandbox(parameters) {
      return createPluginDocumentSandbox({ ...parameters, container, acceptDocumentRisks,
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
