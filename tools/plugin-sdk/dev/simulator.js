import { copyPluginStorageValue, validatePluginStorageKey } from '../../../src/core/plugins/storageContracts.js';
import { canonicalPromptContribution, contributionId } from '../../../src/core/plugins/contributionContracts.js';
import { validateToolSchema, validateToolArguments } from '../../../src/core/tools/schema.js';
import { estimateTextTokens } from '../../../src/core/presets/tokenEstimator.js';

/** Trusted synthetic transports. Never evaluates plugin code or performs network requests. */
export function createPluginDevSimulator({ chatContext, storage, onChange = () => {} }) {
  const sessions = new Map(); const scenes = new Map(); const tasks = new Map();
  const registrations = new Map(); const calls = new Map(); const once = new Map();
  const consents = new Map();
  const consent = (pluginId) => {
    if (!consents.has(pluginId)) consents.set(pluginId, { connectors: [], connections: [], generationTarget: null, autoHistoryWrite: false });
    return consents.get(pluginId);
  };
  let serial = 0;
  const id = () => `synthetic-${++serial}`;
  const fail = (code) => { throw Object.assign(new Error(code), { code }); };
  const authorize = (pluginId, token, signal) => {
    signal?.throwIfAborted();
    const session = sessions.get(token);
    if (!session || session.id !== pluginId) fail('PLUGIN_PERMISSION_DENIED');
    return session;
  };
  const revision = () => String(chatContext.readMessage('synthetic-owner')?.revision ?? 1).padStart(64, '0');
  const history = () => {
    const message = chatContext.readMessage('synthetic-owner');
    return message ? [{ ...message, index: 0, revision: revision(), variantIds: [message.variantId] }] : [];
  };
  const pending = (token, kind, data, signal) => new Promise((resolve, reject) => {
    if (calls.size >= 64) { reject(Object.assign(new Error('Synthetic call limit'), { code: 'PLUGIN_CONTRIBUTION_LIMIT' })); return; }
    const key = id();
    const finish = (error, value) => {
      if (!calls.delete(key)) return;
      clearTimeout(timer); signal?.removeEventListener('abort', abort);
      if (error) reject(error); else resolve(value);
    };
    const abort = () => finish(Object.assign(new Error('Synthetic call cancelled'), { code: 'PLUGIN_CONTRIBUTION_CANCELLED' }));
    const timer = setTimeout(abort, 5000);
    calls.set(key, { token, kind, ...data, finish });
    signal?.addEventListener('abort', abort, { once: true });
    if (signal?.aborted) abort();
  });
  const scene = (pluginId, target) => {
    const key = JSON.stringify([pluginId, target]);
    if (!scenes.has(key)) scenes.set(key, { revision: 0, values: {} });
    return scenes.get(key);
  };
  const contributions = async (pluginId, { token, operation, request }, signal) => {
    authorize(pluginId, token, signal);
    const key = `${token}:${request.id}`;
    if (['prompt', 'promptDynamic', 'tool'].includes(operation)) {
      contributionId(request.id);
      if (registrations.has(key)) fail('PLUGIN_CONTRIBUTION_INVALID');
      if (registrations.size >= 64) fail('PLUGIN_CONTRIBUTION_LIMIT');
      if (operation === 'prompt') canonicalPromptContribution(request.value, pluginId, request.id, request.priority ?? 0, estimateTextTokens);
      if (operation === 'tool') { validateToolSchema(request.definition?.parameters); validateToolSchema(request.resultSchema); }
      registrations.set(key, { ...structuredClone(request), pluginId, token, kind: operation }); onChange();
    } else if (operation === 'remove') { registrations.delete(key); onChange(); }
    else if (operation === 'promptOnce') {
      if (once.size >= 32) fail('PLUGIN_CONTRIBUTION_LIMIT');
      request.values.forEach((value, index) => canonicalPromptContribution(value, pluginId, `send-${index}`, 0, estimateTextTokens));
      const key = id(); once.set(key, { token, values: structuredClone(request.values) }); return { value: key };
    }
    else if (operation === 'discardPromptOnce') { request.ids.forEach((key) => once.delete(key)); }
    else if (operation === 'next' || operation === 'nextPrompt') {
      const kind = operation === 'next' ? 'tool' : 'promptDynamic';
      return { value: [...calls].filter(([, call]) => call.token === token && call.kind === kind && !call.delivered)
        .map(([id, call]) => { call.delivered = true; return { id, ...(kind === 'tool'
          ? { toolId: call.registration.id, arguments: call.arguments }
          : { promptId: call.registration.id, context: call.context }) }; }) };
    } else if (['result', 'resultPrompt', 'failPrompt'].includes(operation)) {
      const call = calls.get(request.id);
      if (!call || call.token !== token) fail('PLUGIN_PERMISSION_DENIED');
      if (operation === 'failPrompt') call.finish(null, null);
      else {
        const value = operation === 'result' ? validateToolArguments(call.registration.resultSchema, request.value) : request.value;
        if (operation === 'resultPrompt' && value !== null) canonicalPromptContribution(value, pluginId, call.registration.id, call.registration.priority ?? 0, estimateTextTokens);
        call.finish(null, copyPluginStorageValue(value));
      }
    } else if (operation !== 'heartbeat') fail('PLUGIN_CONTRIBUTION_INVALID');
    return { value: null };
  };
  const taskTransport = async (pluginId, operation, request, signal, kind = 'generation') => {
    authorize(pluginId, request.token, signal);
    if (operation === 'targets') return { targets: [{ connectionId: 'synthetic', modelId: 'synthetic', label: 'Synthetic model', protocol: 'openai' }] };
    if (operation === 'review') {
      if (tasks.size >= 64) fail('PLUGIN_DEV_TASK_LIMIT');
      const saved = consent(pluginId); const targetId = request.request.connectorId ?? request.request.connectionId;
      const automatic = kind === 'generation' ? request.automatic === true && saved.generationTarget
        : saved[kind === 'http' ? 'connectors' : 'connections'].includes(targetId);
      if (kind === 'generation' && request.automatic === true && !automatic) fail('PLUGIN_GENERATION_DENIED');
      const key = id(); const task = { id: key, token: request.token, status: automatic ? 'completed' : 'awaiting-consent', request: request.request };
      tasks.set(key, task); onChange();
      return { task: { id: key, status: task.status }, targets: [{ connectionId: 'synthetic', modelId: 'synthetic', label: 'Synthetic model' }],
        selected: null, destination: 'Synthetic endpoint (no network)' };
    }
    const task = tasks.get(request.id);
    if (!task || task.token !== request.token) fail('PLUGIN_PERMISSION_DENIED');
    if (operation === 'approve') {
      if (request.allowAutomatic) consent(pluginId).generationTarget = request.target;
      if (request.alwaysAllow && kind !== 'generation') {
        const key = kind === 'http' ? 'connectors' : 'connections';
        consent(pluginId)[key] = [...new Set([...consent(pluginId)[key], task.request.connectorId ?? task.request.connectionId])];
      }
      task.status = 'completed';
    }
    if (operation === 'cancel') task.status = 'cancelled';
    if (!['approve', 'cancel', 'poll'].includes(operation)) fail('PLUGIN_DEV_REQUEST_INVALID');
    const text = 'Synthetic response'; const completed = task.status === 'completed';
    return { task: { id: task.id, status: task.status, result: completed ? { available: true } : null,
      response: completed ? { status: 200, contentType: 'application/json', responseType: 'json' } : null,
      chunks: completed && !request.offset ? [kind === 'generation' ? { index: 0, text } : '{"synthetic":true}'] : [], nextOffset: completed ? 1 : 0,
      totalChunks: completed ? 1 : 0, finishReason: completed ? 'stop' : null, tokenUsage: null } };
  };
  return {
    async open(item, signal) {
      signal.throwIfAborted(); const token = id(); sessions.set(token, item);
      return { ...item.pack, runtime: item.runtime, grants: item.grants, token };
    },
    async close(pluginId, token) {
      if (sessions.get(token)?.id !== pluginId) return;
      sessions.delete(token);
      for (const [key, entry] of registrations) if (entry.token === token) registrations.delete(key);
      for (const [key, entry] of once) if (entry.token === token) once.delete(key);
      for (const call of [...calls.values()]) if (call.token === token) call.finish(Object.assign(new Error('Runtime closed'), { code: 'PLUGIN_CONTRIBUTION_CANCELLED' }));
      for (const [key, task] of tasks) if (task.token === token) tasks.delete(key);
      onChange();
    },
    async storage(pluginId, request) { authorize(pluginId, request.token); return storage(pluginId, request); },
    transports: {
      contributions,
      async history(pluginId, { token, operation, request }, signal) {
        authorize(pluginId, token, signal);
        if (request.revision && request.revision !== revision()) fail('PLUGIN_HISTORY_STALE');
        const messages = history();
        if (operation === 'page') return { revision: revision(), messages: request.before === 0 ? [] : messages, before: null, total: messages.length };
        if (operation === 'context') return { revision: revision(), contextRevision: revision(), messages: (request.last ? messages.slice(-request.last) : []).map((m) => ({ role: m.role, content: m.text })) };
        if (operation === 'card') return { revision: revision(), card: { name: 'Fixture', description: 'Synthetic character' } };
        if (operation === 'persona') return { revision: revision(), persona: { name: 'User', description: 'Synthetic persona' } };
        if (operation === 'lore') return { revision: revision(), entries: [], tokens: 0 };
        if (operation === 'events') return { revision: revision(), epoch: 'synthetic', events: [], gap: false };
        if (operation === 'messageEvents') {
          const cursor = Number(revision());
          return { cursor, epoch: null, messages: request.after === undefined || request.after === cursor ? []
            : messages.map((message) => ({ ...message, ...chatContext.getSelection(), sourcePluginId: null })) };
        }
        if (operation === 'claimEvent') return { claimed: false, status: 'unavailable' };
        fail('PLUGIN_HISTORY_INVALID');
      },
      async scenes(pluginId, { token, target, request }, signal) {
        authorize(pluginId, token, signal); const current = scene(pluginId, target);
        if (request.key !== undefined) validatePluginStorageKey(request.key);
        if (request.operation === 'read') return { revision: current.revision, value: current.values[request.key] ?? null };
        if (request.operation === 'export-page') return { revision: current.revision, values: structuredClone(current.values), before: null };
        if (request.revision !== current.revision) fail('PLUGIN_STORAGE_CONFLICT');
        if (request.operation === 'write') current.values[request.key] = copyPluginStorageValue(request.value);
        else if (request.operation === 'delete') delete current.values[request.key];
        else if (request.operation === 'delete-scene') current.values = {};
        else if (request.operation === 'restore-scene') {
          Object.keys(request.value).forEach(validatePluginStorageKey); current.values = copyPluginStorageValue(request.value);
        } else if (request.operation === 'migrate-scene') {
          for (const operation of request.value) { validatePluginStorageKey(operation.from); validatePluginStorageKey(operation.to); }
          for (const operation of request.value) if (Object.hasOwn(current.values, operation.from)) {
            current.values[operation.to] = current.values[operation.from]; delete current.values[operation.from];
          }
        } else fail('PLUGIN_STORAGE_REQUEST_INVALID');
        current.revision += 1; return { revision: current.revision, value: current.values[request.key] ?? null };
      },
      generation: taskTransport, integrations: taskTransport,
      connections: async (pluginId, kind, operation, request, signal) => {
        authorize(pluginId, request.token, signal);
        return operation === 'targets' ? Promise.resolve({ targets: [{ connectionId: 'synthetic', connectorId: 'synthetic', label: 'Synthetic endpoint' }] })
          : taskTransport(pluginId, operation, request, signal, kind);
      },
      async historyWrites(pluginId, operation, request, signal) {
        authorize(pluginId, request.token, signal);
        if (operation === 'review') {
          const message = history()[0];
          if (!message || request.request.revision !== revision() || request.request.messageId !== message.id) fail('PLUGIN_HISTORY_STALE');
          const key = id(); tasks.set(key, { token: request.token, before: message.text, after: request.request.text });
          return { id: key, before: message.text, after: request.request.text, autoHistoryWrite: consent(pluginId).autoHistoryWrite };
        }
        const task = tasks.get(request.id);
        if (!task || task.token !== request.token) fail('PLUGIN_PERMISSION_DENIED');
        if (request.alwaysAllow) consent(pluginId).autoHistoryWrite = true;
        chatContext.editMessage(operation === 'undo' ? task.before : task.after);
        return { revision: revision(), undoId: request.id };
      },
    },
    listTools: () => [...registrations.values()].filter((entry) => entry.kind === 'tool').map(({ id, pluginId }) => ({ id, pluginId })),
    async invokeTool(pluginId, toolId, args, signal) {
      const signature = JSON.stringify(chatContext.getSelection());
      const registration = [...registrations.values()].find((entry) => entry.pluginId === pluginId && entry.id === toolId && entry.kind === 'tool');
      if (!registration) fail('PLUGIN_CONTRIBUTION_INVALID');
      const value = await pending(registration.token, 'tool', { registration, arguments: validateToolArguments(registration.definition.parameters, args) }, signal);
      if (!registrations.has(`${registration.token}:${toolId}`) || signature !== JSON.stringify(chatContext.getSelection())) fail('PLUGIN_CONTRIBUTION_CANCELLED');
      return value;
    },
    async compilePrompt(signal) {
      const selection = chatContext.getSelection(); const signature = JSON.stringify(selection); const values = [];
      const conflicts = new Set(); let tokens = 0;
      for (const registration of [...registrations.values()].sort((a, b) => (b.priority ?? 0) - (a.priority ?? 0)
        || `${a.pluginId}:${a.id}`.localeCompare(`${b.pluginId}:${b.id}`))) {
        if (registration.target.cardId !== selection.cardId || registration.target.chatFile !== selection.chatFile || registration.kind === 'tool') continue;
        const value = registration.kind === 'prompt' ? registration.value : await pending(registration.token, 'promptDynamic', {
          registration, context: { target: { cardId: selection.cardId, chatFile: selection.chatFile }, model: { modelId: 'synthetic', protocol: 'openai' },
            mode: 'normal', contextTokens: 0, isUser: false, isStreaming: false, depth: 0,
            history: { revision: revision(), messages: history().map((m) => ({ role: m.role, content: m.text })) } },
        }, signal);
        if (!registrations.has(`${registration.token}:${registration.id}`)) fail('PLUGIN_CONTRIBUTION_CANCELLED');
        if (value) {
          const item = canonicalPromptContribution(value, registration.pluginId, registration.id, registration.priority ?? 0, estimateTextTokens);
          if (item.models && !item.models.includes('synthetic') || item.modes && !item.modes.includes('normal')
            || item.conflictKey && conflicts.has(item.conflictKey)) continue;
          tokens += item.tokens;
          if (tokens > 4096) fail('PLUGIN_CONTRIBUTION_BUDGET');
          if (item.conflictKey) conflicts.add(item.conflictKey);
          values.push(value);
        }
      }
      signal?.throwIfAborted();
      if (signature !== JSON.stringify(chatContext.getSelection())) fail('PLUGIN_HISTORY_STALE');
      for (const entry of once.values()) values.push(...entry.values);
      return values;
    },
  };
}