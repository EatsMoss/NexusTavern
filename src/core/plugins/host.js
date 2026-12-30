import { createPluginAccessController } from './access.js';
import { validatePluginAdapter } from './adapter.js';
import { createPluginCommandHost } from './commands.js';
import { createPluginContextHost } from './context.js';
import { PluginAccessError } from './errors.js';
import { createPluginEventHost } from './events.js';
import { createPluginRegistry } from './registry.js';

/**
 * Trusted host composition, never a plugin-facing object or an external module loader.
 * The supplied chatContext is an existing owner's port, not another selection store.
 */
export function createPluginHost({ chatContext, timeoutMs, registryOptions, accessOptions, extensionAdapters, createExtensionHost,
  safeMode = false, contributions, zipContributions, historyWrites, integrations, connections, messageActions, messageRenderers, generation, history, uiAttachments, uiButtons, documentSurfaces, runtimeSync, beforeSend } = {}) {
  if (typeof safeMode !== 'boolean') throw new TypeError('Invalid plugin safe mode.');
  if (contributions && typeof contributions.bind !== 'function') throw new TypeError('Invalid contribution host.');
  if (integrations && typeof integrations.bind !== 'function') throw new TypeError('Invalid integration host.');
  if (!chatContext || typeof chatContext.getSelection !== 'function' || typeof chatContext.readStatus !== 'function') {
    throw new TypeError('Invalid plugin chat context port.');
  }
  const registry = createPluginRegistry(registryOptions);
  const access = createPluginAccessController({ ...accessOptions, registry });
  let contextHost;
  let eventHost;
  let commandHost;
  let extensionHost;
  try {
    contextHost = createPluginContextHost({ access, getSelection: chatContext.getSelection,
      readStatus: chatContext.readStatus, timeoutMs });
    eventHost = createPluginEventHost({ access, subscribe: chatContext.subscribe });
    commandHost = createPluginCommandHost({ access, getSelection: chatContext.getSelection,
      stopGeneration: chatContext.stopGeneration });
    if (extensionAdapters) {
      if (typeof createExtensionHost !== 'function') throw new TypeError('Supply an explicit extension host factory.');
      extensionHost = createExtensionHost({ ...extensionAdapters, access });
    }
  } catch (error) {
    access.dispose();
    throw error;
  }
  let shutdownPromise;

  const assertRequiredGrants = (entry) => {
    const granted = new Set(access.getGrants(entry.id));
    if (entry.manifest.permissions.required.some((capability) => !granted.has(capability))) {
      throw new PluginAccessError('PLUGIN_PERMISSION_DENIED', 'enable');
    }
  };

  return Object.freeze({
    get closed() { return registry.closed; },
    get safeMode() { return safeMode; },
    /**
     * @param {import('./manifest.js').PluginManifest} manifest Validated by the registry; object inputs normalize optional permissions.
     * @param {import('./authorContracts.js').TrustedPluginAdapter} adapter Explicitly supplied trusted host code, never a manifest import.
     */
    register(manifest, adapter) {
      const trusted = validatePluginAdapter(adapter);
      const contexts = new WeakMap();
      return registry.register(manifest, {
        activate(lifecycle) {
          if (safeMode) throw new PluginAccessError('PLUGIN_PERMISSION_DENIED', 'enable');
          // Admission is checked again after enable's microtask, before invoking trusted code.
          assertRequiredGrants(registry.get(lifecycle.pluginId));
          /** @type {import('./authorContracts.js').PluginActivationContext} */
          const context = Object.freeze({ pluginId: lifecycle.pluginId, instanceId: lifecycle.instanceId,
            signal: lifecycle.signal, onDispose: lifecycle.onDispose, context: contextHost.bind(lifecycle),
            events: eventHost.bind(lifecycle), commands: commandHost.bind(lifecycle),
            ...(messageActions ? { messageActions: messageActions.bind(lifecycle, access.bind(lifecycle)) } : {}),
            ...(messageRenderers ? { messageRenderers: messageRenderers.bind(lifecycle, access.bind(lifecycle)),
              bindMessageRenderers: (runtimeLifecycle) => messageRenderers.bind(runtimeLifecycle, access.bind(lifecycle)) } : {}),
            ...(beforeSend ? { chat: beforeSend.bind(lifecycle, access.bind(lifecycle), zipContributions?.bind(lifecycle, access.bind(lifecycle))) } : {}),
            ...(beforeSend ? { bindBeforeSend: (runtimeLifecycle) => beforeSend.bind(runtimeLifecycle, access.bind(lifecycle),
              zipContributions?.bind(runtimeLifecycle, access.bind(lifecycle))) } : {}),
            ...(generation ? { generation: generation.bind(lifecycle, access.bind(lifecycle)) } : {}),
            ...(connections ? connections.bind(lifecycle, access.bind(lifecycle)) : {}),
            ...(history ? { history: history.bind(lifecycle, access.bind(lifecycle)) } : {}),
            ...(zipContributions ? { zipContributions: zipContributions.bind(lifecycle, access.bind(lifecycle)) } : {}),
            ...(historyWrites ? { historyWrites: historyWrites.bind(lifecycle, access.bind(lifecycle)) } : {}),
            ...(contributions ? contributions.bind(lifecycle, access.bind(lifecycle)) : {}),
            ...(integrations ? { integrations: integrations.bind(lifecycle, access.bind(lifecycle),
              registry.get(lifecycle.pluginId).manifest) } : {}),
            ...(extensionHost ? extensionHost.bind(lifecycle) : {}),
            ...(uiAttachments ? { uiAttachments: uiAttachments.bind(lifecycle, access.bind(lifecycle)) } : {}),
            ...(uiButtons ? { bindUiButtons: (runtimeLifecycle) => uiButtons.bind(runtimeLifecycle, access.bind(lifecycle)) } : {}),
            ...(documentSurfaces ? { bindDocumentSurfaces: (runtimeLifecycle) => documentSurfaces.bind(runtimeLifecycle, access.bind(lifecycle)) } : {}),
            ...(runtimeSync ? { bindRuntimeSync: (runtimeLifecycle) => runtimeSync.bind(runtimeLifecycle, access.bind(lifecycle)) } : {}) });
          contexts.set(lifecycle, context);
          return trusted.activate(context);
        },
        deactivate(lifecycle) {
          const context = contexts.get(lifecycle);
          if (context) return trusted.deactivate?.(context);
        },
      });
    },
    get: registry.get,
    list: registry.list,
    subscribe: registry.subscribe,
    enable(id) {
      try {
        if (safeMode) throw new PluginAccessError('PLUGIN_PERMISSION_DENIED', 'enable');
        const entry = registry.get(id);
        if (entry && !registry.closed) assertRequiredGrants(entry);
        return registry.enable(id);
      } catch (error) { return Promise.reject(error); }
    },
    disable: registry.disable,
    unregister: registry.unregister,
    setGrants: access.setGrants,
    getGrants: access.getGrants,
    revoke: access.revoke,
    async setSafeMode(value) {
      if (typeof value !== 'boolean') throw new TypeError('Invalid plugin safe mode.');
      safeMode = value;
      if (!value) return { graceful: true };
      const results = await Promise.allSettled(registry.list().map(({ id }) => registry.disable(id)));
      return { graceful: results.every(({ status }) => status === 'fulfilled') };
    },
    shutdown() {
      if (shutdownPromise) return shutdownPromise;
      // Publish before synchronous abort listeners can re-enter shutdown.
      shutdownPromise = Promise.resolve().then(() => registry.shutdown());
      registry.shutdown();
      access.dispose();
      return shutdownPromise;
    },
  });
}
