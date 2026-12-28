import { createPluginSandbox } from './sandbox.js';
import { createPluginDocumentSandbox } from './documentSandbox.js';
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

const packageRuntime = { open: openPluginPackageRuntime, close: closePluginPackageRuntime, storage: accessPluginPackageStorage };

/** App-owned bridge. Downloaded code is only passed as text to an opaque sandbox, never imported by the shell. */
export function createPluginPackageHost({ createHost, chatContext, contributions, runtime = packageRuntime,
  createSandbox = createPluginSandbox, createDocumentSandbox = createPluginDocumentSandbox, messageActions, uiAttachments }) {
  let theme = null;
  const sessions = new Map(); const slots = new Map(); const records = new Map(); const tokens = new Map();
  const diagnostics = new Map();
  const panels = new Map(); const panelContexts = new Map();
  // Legacy document UI closure releases execution, but is not an explicit owner disable.
  const documentIntent = new Set(); const slotOperations = new Map();
  const storage = {
    async read(id, key, authorize) { authorize(); const token = tokens.get(id); if (!token) throw new PluginPackageError('PLUGIN_PACKAGE_CONFLICT');
      const result = await runtime.storage(id, { token, operation: 'read', key }); authorize();
      return { revision: result.revision, value: result.value }; },
    async write(id, key, value, revision, authorize) { authorize(); const token = tokens.get(id); if (!token) throw new PluginPackageError('PLUGIN_PACKAGE_CONFLICT');
      const result = await runtime.storage(id, { token, operation: 'write', key, value, revision }); authorize();
      return { revision: result.revision, value: result.value }; },
  };
  const themeAdapter = { read() { theme ??= createPluginThemeBridge(); return theme.read(); },
    subscribe(listener) { theme ??= createPluginThemeBridge(); return theme.subscribe(listener); } };
  const history = createPluginHistoryBridge({ tokens, chatContext });
  const generation = createPluginGenerationBridge({ tokens, chatContext, history });
  const zipContributions = createPluginZipContributionsBridge({ tokens, chatContext });
  const historyWrites = createPluginHistoryWritesBridge({ tokens, chatContext });
  const integrations = createPluginIntegrationBridge({ tokens });
  const host = createHost({ chatContext, contributions, zipContributions, historyWrites, integrations, messageActions, generation, history, uiAttachments, extensionAdapters: { storage, theme: themeAdapter }, createExtensionHost: createPluginExtensionHost });
  const closePanel = (id) => { panels.get(id)?.close(); panels.delete(id); };
  const openPanel = async (id, element) => {
    closePanel(id);
    const entry = panelContexts.get(id);
    if (!entry || !element || entry.context.signal.aborted) return;
    const controller = new AbortController(); const disposers = [];
    let closed = false; let session;
    const close = () => {
      if (closed) return;
      closed = true; controller.abort(); session?.close();
      entry.context.signal.removeEventListener('abort', close);
      for (const dispose of disposers.reverse()) { try { Promise.resolve(dispose()).catch(() => {}); } catch { /* Independent cleanup. */ } }
    };
    const context = { ...entry.context, signal: controller.signal, onDispose(dispose) {
      if (closed) throw new PluginPackageError('PLUGIN_PACKAGE_CANCELLED');
      disposers.push(dispose);
    } };
    panels.set(id, { close });
    entry.context.signal.addEventListener('abort', close, { once: true });
    try {
      session = await createDocumentSandbox({ context, source: entry.pack.source, css: entry.pack.css, container: element,
        acceptDocumentRisks: entry.acceptDocumentRisks, onFault(error) { if (!closed) entry.onFault(error); } });
      if (closed) { session.close(); return; }
      await session.ready;
    } catch (error) { close(); throw error; }
  };
  const close = async (id) => {
    closePanel(id); panelContexts.delete(id);
    sessions.get(id)?.close(); sessions.delete(id);
    const token = tokens.get(id); tokens.delete(id);
    if (token) await runtime.close(id, token);
  };
  const register = (item) => {
    host.register(item.manifest, { async activate(context) {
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
        ? await createDocumentSandbox({ context, source: pack.source, css: pack.css, container: slots.get(item.id),
          acceptDocumentRisks: current.acceptDocumentRisks === true, onFault })
        : await createSandbox({ context, source: pack.source, onFault });
      if (context.signal.aborted) { session.close(); await close(item.id); throw new PluginPackageError('PLUGIN_PACKAGE_CANCELLED'); }
      sessions.set(item.id, session); await session.ready;
      if (current.handler) {
        panelContexts.set(item.id, { context, pack, acceptDocumentRisks: current.acceptDocumentRisks === true, onFault });
        await openPanel(item.id, slots.get(item.id));
      }
    }, deactivate: () => close(item.id) });
    host.setGrants(item.id, item.grants); records.set(item.id, item);
  };
  return Object.freeze({ ...host, get closed() { return host.closed; }, get safeMode() { return host.safeMode; },
    generationTasks: generation,
    integrationTasks: integrations,
    historyWrites,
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
    setPackageSlot(id, element) {
      if (element) slots.set(id, element); else slots.delete(id);
      if (!host.get(id) || records.get(id)?.runtime !== 'document') return;
      const work = Promise.resolve(slotOperations.get(id)).catch(() => {}).then(async () => {
        if (records.get(id)?.handler) {
          if (slots.get(id) === element || !element && !slots.has(id)) await openPanel(id, element);
        } else if (!element) await host.disable(id);
        else if (slots.get(id) === element && documentIntent.has(id) && !host.safeMode && !records.get(id)?.blocked) await host.enable(id);
      }).catch((error) => { documentIntent.delete(id); diagnostics.set(id, pluginManagerDiagnostic(error)); });
      slotOperations.set(id, work);
      void work.finally(() => { if (slotOperations.get(id) === work) slotOperations.delete(id); });
    },
    async shutdown() { documentIntent.clear(); try { return await host.shutdown(); } finally { theme?.close(); theme = null; slots.clear(); } },
  });
}
