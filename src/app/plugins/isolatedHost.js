import { createPluginHost } from '../../core/plugins/host.js';
import { validatePluginManifest } from '../../core/plugins/manifest.js';
import { PluginRpcError } from '../../core/plugins/rpcErrors.js';
import { createPluginSandbox, validatePluginSandboxSource } from './sandbox.js';

const available = new Set(['context.chat.read', 'commands.chat.generation.stop']);

/** Explicit experimental composition, not AppShell's ordinary host or an installer/admin endpoint. */
export function createIsolatedPluginHost({ chatContext, safeMode = false, sandboxOptions, hostOptions,
  createSandbox = createPluginSandbox, documentCapabilities = false } = {}) {
  if (typeof safeMode !== 'boolean' || typeof createSandbox !== 'function') throw new TypeError('Invalid isolated plugin host options.');
  const host = createPluginHost({ ...hostOptions, chatContext,
    registryOptions: { maxPlugins: 16, ...hostOptions?.registryOptions } });
  const sessions = new Map();
  const diagnostics = new Map();
  const contexts = new Map();
  const stopSession = (id) => { sessions.get(id)?.close(); sessions.delete(id); };
  return Object.freeze({
    get closed() { return host.closed; },
    get safeMode() { return safeMode; },
    register(raw, source) {
      const manifest = validatePluginManifest(raw);
      if (!documentCapabilities) validatePluginSandboxSource(source);
      const supported = documentCapabilities ? new Set([...available, 'ui.panel', 'storage.read', 'storage.write',
        ...(hostOptions?.messageRenderers ? ['text.display'] : [])]) : available;
      if (manifest.permissions.required.some((capability) => !supported.has(capability))) {
        throw new PluginRpcError('PLUGIN_RPC_METHOD_INVALID');
      }
      return host.register(manifest, { async activate(context) {
        if (safeMode) throw new PluginRpcError('PLUGIN_SAFE_MODE');
        contexts.set(manifest.id, context);
        const session = await Promise.resolve().then(() => createSandbox({ ...sandboxOptions, context, source, onFault(error) {
          if (contexts.get(manifest.id) !== context || context.signal.aborted) return;
          diagnostics.set(manifest.id, new PluginRpcError(error.code).toJSON());
          stopSession(manifest.id);
          void host.disable(manifest.id).catch(() => {});
        } })).catch((error) => {
          if (error instanceof PluginRpcError && !context.signal.aborted) diagnostics.set(manifest.id, error.toJSON());
          throw error;
        });
        if (context.signal.aborted || safeMode) { session.close(); throw new PluginRpcError('PLUGIN_RPC_CLOSED'); }
        sessions.set(manifest.id, session);
        await session.ready;
      }, deactivate() { stopSession(manifest.id); contexts.delete(manifest.id); } });
    },
    get: host.get, list: host.list, subscribe: host.subscribe, getGrants: host.getGrants,
    getDiagnostic(id) { return structuredClone(diagnostics.get(id) ?? null); },
    setGrants(id, grants) {
      const result = host.setGrants(id, grants);
      // PL2 isolated code cannot keep executing after a grant revision, even if optional grants changed.
      stopSession(id); void host.disable(id).catch(() => {});
      return result;
    },
    revoke(id) { host.revoke(id); stopSession(id); return host.disable(id); },
    enable(id) {
      if (safeMode) return Promise.reject(new PluginRpcError('PLUGIN_SAFE_MODE'));
      diagnostics.delete(id);
      return host.enable(id);
    },
    disable(id) { stopSession(id); return host.disable(id); },
    unregister(id) { const result = host.unregister(id); diagnostics.delete(id); contexts.delete(id); return result; },
    setSafeMode(value) {
      if (typeof value !== 'boolean') throw new TypeError('Invalid plugin safe mode.');
      safeMode = value;
      if (!value) return Promise.resolve();
      for (const id of sessions.keys()) stopSession(id);
      return Promise.allSettled(host.list().map(({ id }) => host.disable(id))).then((results) => ({
        graceful: results.every(({ status }) => status === 'fulfilled'),
      }));
    },
    shutdown() {
      for (const id of sessions.keys()) stopSession(id);
      return host.shutdown();
    },
  });
}
