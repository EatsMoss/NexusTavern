import { randomUUID } from 'node:crypto';
import { createPluginHost } from '../../src/core/plugins/host.js';
import { PLUGIN_INTEGRATION_OPERATIONS, PluginIntegrationError } from '../../src/core/plugins/integrationContracts.js';

const fail = (code) => { throw new PluginIntegrationError(code); };
/** Tokens, manifests, grants and approval authority stay in trusted composition. */
export function createPluginZipIntegrations({ packages, runtime, connections, getSafeMode = () => false, now = Date.now }) {
  const sessions = new Map(); const tasks = new Map();
  const authorize = (id, token) => {
    if (getSafeMode()) fail('PLUGIN_INTEGRATION_DENIED');
    try { return packages.authorizeRuntime(id, token); } catch { fail('PLUGIN_INTEGRATION_DENIED'); }
  };
  const close = (id, token) => {
    const session = sessions.get(token); if (!session || session.id !== id) return;
    sessions.delete(token); clearInterval(session.guard); void session.host.shutdown().catch(() => {});
    for (const [key, task] of tasks) if (task.session === session) tasks.delete(key);
    for (const reference of session.references) runtime.revokeConnection(reference);
  };
  const sessionFor = async (id, token) => {
    const grants = authorize(id, token);
    if (sessions.has(token)) { const session = sessions.get(token); await session.ready; return session; }
    if (sessions.size >= 128) fail('PLUGIN_INTEGRATION_LIMIT');
    const manifest = packages.list().find((item) => item.id === id)?.manifest;
    if (!manifest) fail('PLUGIN_INTEGRATION_DENIED');
    const session = { id, token, references: [], signature: JSON.stringify(grants) };
    session.host = createPluginHost({ integrations: runtime, chatContext: { getSelection: () => null, readStatus: () => ({}) } });
    session.host.register(manifest, { activate(context) { session.api = context.integrations; } });
    session.host.setGrants(id, grants); sessions.set(token, session);
    session.guard = setInterval(() => { try {
      if (JSON.stringify(authorize(id, token)) !== session.signature) close(id, token);
    } catch { close(id, token); } }, 100);
    session.guard.unref?.();
    session.ready = session.host.enable(id);
    try { await session.ready; authorize(id, token); return session; }
    catch (error) { close(id, token); throw error; }
  };
  const owned = (id, token, key) => {
    const grants = authorize(id, token); const task = tasks.get(key);
    if (!task || task.session.id !== id || task.session.token !== token) fail('PLUGIN_INTEGRATION_DENIED');
    if (JSON.stringify(grants) !== task.session.signature || !grants.includes(PLUGIN_INTEGRATION_OPERATIONS[task.request.operation].capability)) {
      close(id, token); fail('PLUGIN_INTEGRATION_DENIED');
    }
    return task;
  };
  const snapshot = (task) => ({ id: task.id, status: task.status, result: task.result ?? null, code: task.code ?? null });
  return Object.freeze({
    async review(id, token, request) {
      if (!request || Object.keys(request).sort().join(',') !== 'operation,requestId'
        || !Object.hasOwn(PLUGIN_INTEGRATION_OPERATIONS, request.operation)
        || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(request.requestId)) fail('PLUGIN_INTEGRATION_INVALID');
      if (!authorize(id, token).includes(PLUGIN_INTEGRATION_OPERATIONS[request.operation].capability)) fail('PLUGIN_INTEGRATION_DENIED');
      for (const [key, task] of tasks) if (now() - task.created > 300_000 && !['running', 'approving'].includes(task.status)) tasks.delete(key);
      const duplicate = [...tasks.values()].find((task) => task.session.id === id && task.request.requestId === request.requestId);
      if (duplicate) {
        if (duplicate.session.token !== token || duplicate.request.operation !== request.operation) fail('PLUGIN_INTEGRATION_CONFLICT');
        return { task: snapshot(duplicate), targets: duplicate.targets };
      }
      if (tasks.size >= 128) fail('PLUGIN_INTEGRATION_LIMIT');
      const session = await sessionFor(id, token);
      const targets = await connections.list(request.operation); authorize(id, token);
      if (sessions.get(token) !== session) fail('PLUGIN_INTEGRATION_DENIED');
      const concurrent = [...tasks.values()].find((task) => task.session.id === id && task.request.requestId === request.requestId);
      if (concurrent) {
        if (concurrent.session !== session || concurrent.request.operation !== request.operation) fail('PLUGIN_INTEGRATION_CONFLICT');
        return { task: snapshot(concurrent), targets: concurrent.targets };
      }
      if (tasks.size >= 128) fail('PLUGIN_INTEGRATION_LIMIT');
      if (!targets.length) fail('PLUGIN_INTEGRATION_UNAVAILABLE');
      const task = { id: randomUUID(), session, request: { ...request }, targets, status: 'awaiting-consent', created: now() };
      tasks.set(task.id, task); return { task: snapshot(task), targets };
    },
    async approve(id, token, key, target, prompts) {
      const task = owned(id, token, key);
      if (task.status !== 'awaiting-consent') fail('PLUGIN_INTEGRATION_CONFLICT');
      if (!task.targets.some((item) => item.id === target)) fail('PLUGIN_INTEGRATION_DENIED');
      task.status = 'approving';
      try {
        const reference = await connections.approve({ pluginId: id, version: packages.list().find((item) => item.id === id)?.manifest.version,
          operation: task.request.operation, target, prompts });
        task.session.references.push(reference);
        try { owned(id, token, key); if (task.status !== 'approving') fail('PLUGIN_INTEGRATION_CANCELLED'); }
        catch (error) { runtime.revokeConnection(reference); throw error; }
        const request = { ...task.request, connection: reference }; task.reference = reference;
        if (PLUGIN_INTEGRATION_OPERATIONS[request.operation].sideEffect) runtime.approveSideEffect(task.session.api, request);
        task.status = 'running';
        task.work = task.session.api.execute(request).then((result) => { if (task.status === 'running') { task.result = result; task.status = 'completed'; } },
          (error) => { if (task.status === 'running') { task.code = error instanceof PluginIntegrationError ? error.code : 'PLUGIN_INTEGRATION_UNAVAILABLE'; task.status = 'failed'; } })
          .finally(() => { runtime.revokeConnection(reference); task.session.references = task.session.references.filter((value) => value !== reference); });
        return snapshot(task);
      } catch (error) { task.status = 'failed'; if (task.reference) runtime.revokeConnection(task.reference); throw error; }
    },
    poll(id, token, key) { return snapshot(owned(id, token, key)); },
    cancel(id, token, key) { const task = owned(id, token, key); task.status = 'cancelled';
      if (task.reference) runtime.revokeConnection(task.reference); return snapshot(task); },
    close,
    closePackage(id) { for (const session of sessions.values()) if (session.id === id) close(id, session.token); },
    shutdown() { for (const session of sessions.values()) close(session.id, session.token); },
  });
}