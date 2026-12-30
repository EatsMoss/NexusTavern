import { createPluginSandbox } from './sandbox.js';
import { createPluginDocumentSandbox } from './documentSandbox.js';
import { embedPluginAssetReferences } from '../../core/plugins/packageAssets.js';
import { createPluginExtensionHost } from '../../core/plugins/extensions.js';
import { createPluginThemeBridge } from './themeBridge.js';
import { openPluginPackageRuntime, closePluginPackageRuntime, accessPluginPackageStorage } from '../../core/api/pluginsApi.js';
import { PluginPackageError, PLUGIN_PACKAGE_RUNTIME_CAPABILITIES } from '../../core/plugins/packageContracts.js';
import { pluginManagerDiagnostic } from '../../core/plugins/managerContracts.js';
import { validatePluginManifest } from '../../core/plugins/manifest.js';
import { createPluginGenerationBridge } from './generationBridge.js';
import { createPluginHistoryBridge } from './historyBridge.js';
import { createPluginZipContributionsBridge } from './zipContributionsBridge.js';
import { createPluginHistoryWritesBridge } from './historyWritesBridge.js';
import { createPluginIntegrationBridge } from './integrationBridge.js';
import { createPluginConnectionBridge } from './connectionBridge.js';
import { createPluginRuntimeSync } from '../../core/plugins/runtimeSync.js';
import { pluginDocumentSurfaces, PLUGIN_DOCUMENT_SURFACES } from '../../core/plugins/surfaceContracts.js';
import { createPluginDocumentSurfaceHost } from '../../core/plugins/documentSurfaces.js';

const packageRuntime = { open: openPluginPackageRuntime, close: closePluginPackageRuntime, storage: accessPluginPackageStorage };

/** App-owned bridge. Downloaded code is only passed as text to an opaque sandbox, never imported by the shell. */
export function createPluginPackageHost({ createHost, chatContext, contributions, runtime = packageRuntime,
  createSandbox = createPluginSandbox, createDocumentSandbox = createPluginDocumentSandbox, messageActions, messageRenderers, uiAttachments, uiButtons, beforeSend }) {
  let theme = null;
  const runtimeSync = createPluginRuntimeSync();
  const bindSync = (context) => {
    const sync = context.bindRuntimeSync(context);
    return { ...context, ...(context.bindBeforeSend ? { chat: context.bindBeforeSend(context) } : {}),
      ...(context.bindUiButtons ? { uiButtons: context.bindUiButtons(context) } : {}),
      ...(context.bindMessageRenderers ? { messageRenderers: context.bindMessageRenderers(context) } : {}),
      ...(context.bindDocumentSurfaces ? { documentSurfaces: context.bindDocumentSurfaces(context) } : {}),
      runtime: sync.runtime, events: { ...context.events, onStorageChanged: sync.onStorageChanged } };
  };
  const sessions = new Map(); const slots = new Map(); const records = new Map(); const tokens = new Map();
  const diagnostics = new Map();
  const documentSurfaces = createPluginDocumentSurfaceHost({ getManifest: (id) => {
    const item = records.get(id);
    return item?.runtime === 'document' && item.handler && !item.blocked ? item.manifest : null;
  } });
  const panels = new Map(); const panelContexts = new Map();
  const slotKey = (id, surface = 'settings') => `${id}:${surface}`;
  // Legacy document UI closure releases execution, but is not an explicit owner disable.
  const documentIntent = new Set(); const slotOperations = new Map();
  const storage = {
    async read(id, key, authorize) { authorize(); const token = tokens.get(id); if (!token) throw new PluginPackageError('PLUGIN_PACKAGE_CONFLICT');
      const result = await runtime.storage(id, { token, operation: 'read', key }); authorize();
      return { revision: result.revision, value: result.value }; },
    async write(id, key, value, revision, authorize) { authorize(); const token = tokens.get(id); if (!token) throw new PluginPackageError('PLUGIN_PACKAGE_CONFLICT');
      const result = await runtime.storage(id, { token, operation: 'write', key, value, revision }); authorize();
      if (token !== tokens.get(id)) throw new PluginPackageError('PLUGIN_PACKAGE_CONFLICT');
      runtimeSync.publishStorage(id, { scope: 'global', key, revision: result.revision });
      return { revision: result.revision, value: result.value }; },
  };
  const themeAdapter = { read() { theme ??= createPluginThemeBridge(); return theme.read(); },
    subscribe(listener) { theme ??= createPluginThemeBridge(); return theme.subscribe(listener); } };
  // Only the trusted host can supply synthetic transports; downloaded code never sees them.
  const transports = runtime.transports ?? {};
  const history = createPluginHistoryBridge({ tokens, chatContext, transport: transports.history,
    sceneTransport: transports.scenes, onStorageChanged: runtimeSync.publishStorage });
  const generation = createPluginGenerationBridge({ tokens, chatContext, history, transport: transports.generation });
  const zipContributions = createPluginZipContributionsBridge({ tokens, chatContext, transport: transports.contributions });
  const historyWrites = createPluginHistoryWritesBridge({ tokens, chatContext, transport: transports.historyWrites });
  const integrations = createPluginIntegrationBridge({ tokens, transport: transports.integrations });
  const connections = createPluginConnectionBridge({ tokens, transport: transports.connections });
  const host = createHost({ chatContext, contributions, zipContributions, historyWrites, integrations, connections, messageActions, messageRenderers, generation, history, uiAttachments, uiButtons, documentSurfaces, runtimeSync, beforeSend, extensionAdapters: { storage, theme: themeAdapter }, createExtensionHost: createPluginExtensionHost });
  const closePanel = (id, surface = 'settings') => {
    const key = slotKey(id, surface); panels.get(key)?.close(); panels.delete(key);
    if (surface === 'chat.overlay') documentSurfaces.clearOverlay(id);
  };
  const openPanel = async (id, element, surface = 'settings') => {
    closePanel(id, surface);
    const entry = panelContexts.get(id);
    const record = records.get(id);
    if (!entry || !element || entry.context.signal.aborted || !record
      || !pluginDocumentSurfaces(record.manifest).includes(surface)
      || surface !== 'settings' && !record.grants.includes('ui.panel')) return;
    const controller = new AbortController(); const disposers = [];
    let closed = false; let session;
    const close = () => {
      if (closed) return;
      closed = true; controller.abort(); session?.close();
      entry.context.signal.removeEventListener('abort', close);
      for (const dispose of disposers.reverse()) { try { Promise.resolve(dispose()).catch(() => {}); } catch { /* Independent cleanup. */ } }
    };
    const context = { ...entry.context, surface, signal: controller.signal, onDispose(dispose) {
      if (closed) throw new PluginPackageError('PLUGIN_PACKAGE_CANCELLED');
      disposers.push(dispose);
    } };
    panels.set(slotKey(id, surface), { close });
    entry.context.signal.addEventListener('abort', close, { once: true });
    try {
      session = await createDocumentSandbox({ context: bindSync(context), ...embedPluginAssetReferences(entry.pack.source, entry.pack.css, entry.pack.assets, entry.pack.manifest.entry.client), container: element,
        acceptDocumentRisks: entry.acceptDocumentRisks, onFault(error) { if (!closed) entry.onFault(error); } });
      if (closed) { session.close(); return; }
      await session.ready;
    } catch (error) { if (closed) return; close(); throw error; }
  };
  const close = async (id) => {
    for (const surface of PLUGIN_DOCUMENT_SURFACES) closePanel(id, surface);
    panelContexts.delete(id);
    sessions.get(id)?.close(); sessions.delete(id);
    const token = tokens.get(id); tokens.delete(id);
    if (token) await runtime.close(id, token);
  };
  const register = (item) => {
    host.register(item.manifest, { async activate(baseContext) {
      const context = bindSync(baseContext);
      const current = records.get(item.id) ?? item;
      const pack = await runtime.open(current, context.signal);
      tokens.set(item.id, pack.token);
      try { context.onDispose(() => close(item.id)); } catch (error) { await close(item.id); throw error; }
      if (pack.manifest.id !== item.id || pack.runtime !== current.runtime || JSON.stringify(pack.grants) !== JSON.stringify(current.grants)) {
        throw new PluginPackageError('PLUGIN_PACKAGE_CONFLICT');
      }
      if (context.signal.aborted) { await close(item.id); throw new PluginPackageError('PLUGIN_PACKAGE_CANCELLED'); }
      const onFault = (error) => { if (context.signal.aborted) return;
        documentIntent.delete(item.id);
        diagnostics.set(item.id, pluginManagerDiagnostic(error)); void host.disable(item.id).catch(() => {}); };
      if (Boolean(current.handler) !== (typeof pack.handlerSource === 'string')) throw new PluginPackageError('PLUGIN_PACKAGE_CONFLICT');
      const session = current.handler
        ? await createSandbox({ context, source: pack.handlerSource, onFault })
        : item.runtime === 'document'
        ? await createDocumentSandbox({ context: { ...context, surface: 'settings' }, ...embedPluginAssetReferences(pack.source, pack.css, pack.assets, pack.manifest.entry.client), container: slots.get(slotKey(item.id)),
          acceptDocumentRisks: current.acceptDocumentRisks === true, onFault })
        : await createSandbox({ context, source: pack.source, onFault });
      if (context.signal.aborted) { session.close(); await close(item.id); throw new PluginPackageError('PLUGIN_PACKAGE_CANCELLED'); }
      sessions.set(item.id, session); await session.ready;
      if (current.handler) {
        panelContexts.set(item.id, { context, pack, acceptDocumentRisks: current.acceptDocumentRisks === true, onFault });
        for (const surface of pluginDocumentSurfaces(current.manifest)) {
          if (surface !== 'settings' && !current.grants.includes('ui.panel')) continue;
          await openPanel(item.id, slots.get(slotKey(item.id, surface)), surface);
        }
      }
    }, deactivate: () => close(item.id) });
    host.setGrants(item.id, item.grants); records.set(item.id, item);
  };
  return Object.freeze({ ...host, get closed() { return host.closed; }, get safeMode() { return host.safeMode; },
    generationTasks: generation,
    integrationTasks: integrations,
    connectionTasks: connections,
    mountMessageIsland(token, pluginId, container) {
      const entry = panelContexts.get(pluginId); const record = records.get(pluginId);
      if (!entry || !record?.handler || record.runtime !== 'document' || record.blocked
        || !record.acceptDocumentRisks || host.safeMode || host.get(pluginId)?.state !== 'active') throw new PluginPackageError('PLUGIN_PACKAGE_CANCELLED');
      return messageRenderers.mountIsland(token, pluginId, async ({ signal, message, rendererId }) => {
        const controller = new AbortController(); const disposers = []; let session; let closed = false;
        const close = () => {
          if (closed) return;
          closed = true; controller.abort(); session?.close();
          signal.removeEventListener('abort', close); entry.context.signal.removeEventListener('abort', close);
          for (const dispose of disposers.reverse()) { try { Promise.resolve(dispose()).catch(() => {}); } catch { /* Independent cleanup. */ } }
        };
        signal.addEventListener('abort', close, { once: true }); entry.context.signal.addEventListener('abort', close, { once: true });
        if (signal.aborted || entry.context.signal.aborted) close();
        const context = { ...entry.context, signal: controller.signal, surface: 'message.island',
          message: { ...message, rendererId }, onDispose(dispose) {
            if (closed) throw new PluginPackageError('PLUGIN_PACKAGE_CANCELLED');
            disposers.push(dispose);
          } };
        try {
          session = await createDocumentSandbox({ context: bindSync(context),
            ...embedPluginAssetReferences(entry.pack.source, entry.pack.css, entry.pack.assets, entry.pack.manifest.entry.client),
            container, acceptDocumentRisks: entry.acceptDocumentRisks, onFault: close });
          if (closed) session.close();
          await session.ready;
          return { close };
        } catch (error) { close(); throw error; }
      });
    },
    historyWrites,
    subscribePackageSurfaces(listener) {
      const offHost = host.subscribe(listener); const offSurfaces = documentSurfaces.subscribe(listener);
      return () => { offHost(); offSurfaces(); };
    },
    closePackageModal: documentSurfaces.close,
    listPackageSurfaces() {
      return [...records.values()].filter((item) => item.runtime === 'document' && item.handler
        && !item.blocked && host.getGrants(item.id).includes('ui.panel') && host.get(item.id)?.state === 'active')
        .flatMap((item) => pluginDocumentSurfaces(item.manifest).map((surface) => ({ pluginId: item.id, name: item.manifest.name, surface, digest: item.digest,
          modalOpen: surface === 'chat.modal' && documentSurfaces.isOpen(item.id),
          ...(surface === 'chat.overlay' ? { overlayInteractive: documentSurfaces.isOverlayInteractive(item.id) } : {}),
          ...(surface === 'chat.modal' ? { modal: documentSurfaces.getModal(item.id) } : {}) })));
    },
    getDiagnostic(id) { return structuredClone(diagnostics.get(id) ?? null); },
    enable(id) { if (records.get(id)?.blocked) return Promise.reject(new PluginPackageError('PLUGIN_PACKAGE_BUSY'));
      diagnostics.delete(id);
      if (records.get(id)?.runtime === 'document') documentIntent.add(id);
      return host.enable(id).catch((error) => { documentIntent.delete(id); throw error; }); },
    disable(id) { documentIntent.delete(id); return host.disable(id); },
    setSafeMode(value) { if (value) documentIntent.clear(); return host.setSafeMode(value); },
    async syncPackages(items) {
      let installed;
      try {
        if (!Array.isArray(items) || new Set(items.map((item) => item.id)).size !== items.length) throw new Error();
        installed = structuredClone(items.filter((item) => item.manifest));
        for (const item of installed) {
          const manifest = validatePluginManifest(item.manifest);
          const requested = [...manifest.permissions.required, ...manifest.permissions.optional];
          if (manifest.id !== item.id || !/^[a-f0-9]{64}$/.test(item.digest)
            || !Object.hasOwn(PLUGIN_PACKAGE_RUNTIME_CAPABILITIES, item.runtime)
            || !Array.isArray(item.grants) || new Set(item.grants).size !== item.grants.length
            || item.grants.some((capability) => !requested.includes(capability)
              || !PLUGIN_PACKAGE_RUNTIME_CAPABILITIES[item.runtime].includes(capability))
            || typeof item.blocked !== 'boolean' || typeof item.acceptDocumentRisks !== 'boolean'
            || item.handler !== undefined && (item.runtime !== 'document' || typeof item.handler !== 'string' || !item.handler.endsWith('.js'))
            || item.runtime === 'document' && !item.acceptDocumentRisks) throw new Error();
        }
      } catch { throw new PluginPackageError('PLUGIN_PACKAGE_INVALID'); }
      for (const [id, previous] of records) {
        const next = installed.find((item) => item.id === id);
        if (!next || next.digest !== previous.digest || JSON.stringify(next.grants) !== JSON.stringify(previous.grants) || next.blocked) {
          documentIntent.delete(id);
          await host.disable(id);
          if (!next || next.digest !== previous.digest) { host.unregister(id); records.delete(id); diagnostics.delete(id); }
          else { host.setGrants(id, next.grants); records.set(id, next); }
        } else records.set(id, next);
      }
      for (const item of installed) if (!records.has(item.id) && !item.blocked) register(item);
    },
    setPackageSlot(id, element, surface = 'settings') {
      if (!PLUGIN_DOCUMENT_SURFACES.includes(surface)) throw new PluginPackageError('PLUGIN_PACKAGE_INVALID');
      const record = records.get(id);
      if (element && record && (!pluginDocumentSurfaces(record.manifest).includes(surface)
        || surface !== 'settings' && (!record.handler || !record.grants.includes('ui.panel')))) return;
      const key = slotKey(id, surface);
      if (slots.get(key) === element || !element && !slots.has(key)) return;
      // Abort the previous session immediately, including startup. Queuing cancellation
      // behind its ready promise would leave an iframe in a detached React slot.
      if (records.get(id)?.handler) closePanel(id, surface);
      if (element) slots.set(key, element); else slots.delete(key);
      if (!host.get(id) || records.get(id)?.runtime !== 'document') return;
      const work = Promise.resolve(slotOperations.get(key)).catch(() => {}).then(async () => {
        if (records.get(id)?.handler) {
          if (slots.get(key) === element || !element && !slots.has(key)) await openPanel(id, element, surface);
        } else if (!element) await host.disable(id);
        else if (slots.get(key) === element && documentIntent.has(id) && !host.safeMode && !records.get(id)?.blocked) await host.enable(id);
      }).catch((error) => { documentIntent.delete(id); diagnostics.set(id, pluginManagerDiagnostic(error)); });
      slotOperations.set(key, work);
      void work.finally(() => { if (slotOperations.get(key) === work) slotOperations.delete(key); });
    },
    async shutdown() { documentIntent.clear(); try { return await host.shutdown(); } finally { theme?.close(); theme = null; slots.clear(); } },
  });
}
