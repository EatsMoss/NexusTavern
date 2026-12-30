import { randomUUID, createHash } from 'node:crypto';
import { pluginContributions } from './pluginContributions.js';
import { contributionError, canonicalPromptContribution } from '../../src/core/plugins/contributionContracts.js';
import { estimateTokens } from './macroResolver.js';
import { validateToolSchema, validateToolArguments } from '../../src/core/tools/schema.js';
import { resolveChatFilePath, readParsedJsonlChat } from './chatJsonlCodec.js';
import { pluginHistoryRevision } from './pluginHistory.js';
import { pluginPromptInjections } from './pluginPromptInjections.js';

/** Server-owned compiler/tool adapters. Downloaded JavaScript never runs on the server. */
export function createPluginZipContributions({ authorizeRuntime, contributions = pluginContributions,
  resolve = resolveChatFilePath, read = readParsedJsonlChat, claimOperation, now = Date.now,
  promptInjections = pluginPromptInjections } = {}) {
  const sessions = new Map();
  const get = (id, token) => {
    authorizeRuntime(id, token);
    let session = sessions.get(token);
    if (!session) {
      if (sessions.size >= 128) throw contributionError('PLUGIN_CONTRIBUTION_LIMIT');
      const controller = new AbortController(); const disposers = [];
      const lifecycle = { pluginId: id, signal: controller.signal, onDispose: (fn) => disposers.push(fn) };
      const binding = { createCapabilityLease(capability) {
        const assertCurrent = () => {
          controller.signal.throwIfAborted();
          if (!authorizeRuntime(id, token).includes(capability)) throw contributionError('PLUGIN_PERMISSION_DENIED');
        };
        assertCurrent(); return { signal: controller.signal, assertCurrent, track() {}, close() {} };
      } };
      session = { id, controller, disposers, api: contributions.bind(lifecycle, binding), registrations: new Map(), calls: new Map(), cancelled: [],
        promptCalls: new Map(), cancelledPrompts: [], lastSeen: now() };
      sessions.set(token, session);
    }
    if (session.id !== id) throw contributionError('PLUGIN_PERMISSION_DENIED');
    session.lastSeen = now();
    return session;
  };
  const close = (id, token) => {
    const session = sessions.get(token); if (!session || session.id !== id) return;
    promptInjections.close(token);
    sessions.delete(token); session.controller.abort();
    for (const dispose of session.disposers.reverse()) dispose();
    for (const call of session.calls.values()) call.reject(contributionError('PLUGIN_CONTRIBUTION_CANCELLED'));
    for (const call of session.promptCalls.values()) call.reject(contributionError('PLUGIN_CONTRIBUTION_CANCELLED'));
  };
  const guard = setInterval(() => {
    for (const [token, session] of sessions) { try {
      authorizeRuntime(session.id, token);
      if (now() - session.lastSeen > 15_000) close(session.id, token);
    } catch { close(session.id, token); } }
  }, 100);
  guard.unref();
  return Object.freeze({ close, shutdown() { clearInterval(guard); for (const [token, session] of sessions) close(session.id, token); },
    execute(id, token, operation, raw) {
      if (['tool', 'next', 'result'].includes(operation) && !authorizeRuntime(id, token).includes('tools.execute')) throw contributionError('PLUGIN_PERMISSION_DENIED');
      if (['promptDynamic', 'nextPrompt', 'resultPrompt', 'failPrompt'].includes(operation)
        && !['prompt.contribute', 'history.read'].every((capability) => authorizeRuntime(id, token).includes(capability))) throw contributionError('PLUGIN_PERMISSION_DENIED');
      const session = get(id, token);
      if (operation === 'promptOnce') {
        if (!raw || Object.keys(raw).sort().join(',') !== 'requestId,target,values') throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
        const assertCurrent = () => {
          session.controller.signal.throwIfAborted();
          if (!['messages.send.intercept', 'prompt.contribute'].every((capability) => authorizeRuntime(id, token).includes(capability))) {
            throw contributionError('PLUGIN_PERMISSION_DENIED');
          }
        };
        assertCurrent();
        // Validate the concrete chat path on the server, not merely the client's selection shape.
        resolve(raw.target?.cardId, raw.target?.chatFile, false);
        return promptInjections.issue({ pluginId: id, runtimeToken: token, target: raw.target,
          requestId: raw.requestId, values: raw.values, assertCurrent });
      }
      if (operation === 'discardPromptOnce') {
        if (!raw || Object.keys(raw).join(',') !== 'ids') throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
        promptInjections.discard(token, raw.ids); return null;
      }
      if (operation === 'heartbeat') return null;
      if (operation === 'remove') {
        session.registrations.get(raw?.id)?.(); session.registrations.delete(raw?.id);
        for (const call of session.promptCalls.values()) if (call.promptId === raw?.id) call.cancel();
        return null;
      }
      if (operation === 'nextPrompt') return [...session.cancelledPrompts.splice(0, 4).map((id) => ({ id, cancelled: true })),
        ...[...session.promptCalls.values()].filter((call) => !call.delivered).slice(0, 4).map((call) => {
          call.delivered = true; return { id: call.id, promptId: call.promptId, context: call.context };
        })];
      if (operation === 'resultPrompt' || operation === 'failPrompt') {
        const call = session.promptCalls.get(raw?.id);
        if (!call || !call.delivered) throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
        if (operation === 'failPrompt') call.reject(contributionError('PLUGIN_CONTRIBUTION_FAILED'));
        else {
          const output = raw.value === null ? null : canonicalPromptContribution(raw.value, id, call.promptId, call.priority, estimateTokens);
          call.resolve(output === null ? null : raw.value);
        }
        session.promptCalls.delete(call.id); return null;
      }
      if (operation === 'next') return [...session.cancelled.splice(0, 4).map((id) => ({ id, cancelled: true })),
        ...[...session.calls.values()].filter((call) => !call.delivered).slice(0, 4).map((call) => {
          call.delivered = true; return { id: call.id, toolId: call.toolId, arguments: call.arguments };
        })];
      if (operation === 'result') {
        const call = session.calls.get(raw?.id);
        if (!call) throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
        const output = validateToolArguments(call.schema, raw.value);
        session.calls.delete(call.id); call.resolve(output); return null;
      }
      if (!raw || Object.keys(raw).some((key) => !['id', 'priority', 'value', 'target', 'revision', 'strictRevision', 'definition', 'resultSchema', 'errorPolicy'].includes(key))) throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
      raw = structuredClone(raw);
      if (session.registrations.has(raw.id) || session.registrations.size >= 32) throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
      let dispose;
      if (operation === 'promptDynamic') {
        if (Object.keys(raw).some((key) => !['id', 'priority', 'target', 'errorPolicy'].includes(key))
          || !raw.target || Object.keys(raw.target).sort().join(',') !== 'cardId,chatFile') throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
        const file = resolve(raw.target.cardId, raw.target.chatFile, false).filePath;
        dispose = session.api.prompt.register({ id: raw.id, priority: raw.priority, errorPolicy: raw.errorPolicy }, async (context, { signal }) => {
          if (!authorizeRuntime(id, token).includes('history.read')) throw contributionError('PLUGIN_PERMISSION_DENIED');
          if (context.target.cardId !== raw.target.cardId || context.target.chatFile !== raw.target.chatFile) return null;
          signal.throwIfAborted();
          const parsed = read(file);
          if (!parsed) throw contributionError('PLUGIN_PROMPT_STALE');
          if (session.promptCalls.size >= 8) throw contributionError('PLUGIN_CONTRIBUTION_LIMIT');
          const history = { revision: pluginHistoryRevision(parsed.messages), messages: parsed.messages.map((message) => ({
            role: message.is_system ? 'system' : message.is_user ? 'user' : 'assistant', content: String(message.mes ?? '') })) };
          let resolveCall; let reject;
          const promise = new Promise((resolve, fail) => { resolveCall = resolve; reject = fail; });
          const call = { id: randomUUID(), promptId: raw.id, priority: raw.priority ?? 0, context: { ...context, history }, resolve: resolveCall, reject };
          call.cancel = () => {
            session.promptCalls.delete(call.id);
            if (call.delivered && session.cancelledPrompts.length < 32) session.cancelledPrompts.push(call.id);
            reject(contributionError('PLUGIN_CONTRIBUTION_CANCELLED'));
          };
          session.promptCalls.set(call.id, call);
          signal.addEventListener('abort', call.cancel, { once: true });
          try { return await promise; } finally { signal.removeEventListener('abort', call.cancel); session.promptCalls.delete(call.id); }
        });
      } else if (operation === 'prompt') {
        if (!authorizeRuntime(id, token).includes('history.read')) throw contributionError('PLUGIN_PERMISSION_DENIED');
        const target = raw.target;
        if (!target || Object.keys(target).sort().join(',') !== 'cardId,chatFile'
          || raw.strictRevision !== undefined && typeof raw.strictRevision !== 'boolean'
          || raw.revision != null && (typeof raw.revision !== 'string' || !/^[a-f0-9]{64}$/.test(raw.revision))
          || raw.strictRevision === true && raw.revision == null) throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
        const file = resolve(target.cardId, target.chatFile, false).filePath;
        canonicalPromptContribution(raw.value, id, raw.id, raw.priority ?? 0, estimateTokens);
        dispose = session.api.prompt.register({ id: raw.id, priority: raw.priority, errorPolicy: 'skip' }, (context) => {
          if (!authorizeRuntime(id, token).includes('history.read')) throw contributionError('PLUGIN_PERMISSION_DENIED');
          if (context.target.cardId !== target.cardId || context.target.chatFile !== target.chatFile) return null;
          const parsed = read(file);
          if (!parsed || raw.strictRevision === true && pluginHistoryRevision(parsed.messages) !== raw.revision) throw contributionError('PLUGIN_PROMPT_STALE');
          return raw.value;
        });
      } else if (operation === 'tool') {
        if (!raw.target || Object.keys(raw.target).sort().join(',') !== 'cardId,chatFile') throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
        const schema = validateToolSchema(raw.resultSchema);
        dispose = session.api.tools.register({ id: raw.id, definition: raw.definition, target: raw.target }, async (args, { signal, callId, executionId, target }) => {
          if (!target || target.cardId !== raw.target.cardId || target.chatFile !== raw.target.chatFile) throw contributionError('PLUGIN_PERMISSION_DENIED');
          if (session.calls.size >= 8) throw contributionError('PLUGIN_CONTRIBUTION_LIMIT');
          const fingerprint = JSON.stringify([raw.id, executionId, callId, args]);
          // Canonical tool execution already deduplicates call IDs per generation. Runtime-wide
          // duplicate in-flight requests share a promise instead of repeating a side effect.
          const existing = [...session.calls.values()].find((call) => call.fingerprint === fingerprint);
          if (existing) return existing.promise;
          const operationId = createHash('sha256').update(JSON.stringify([raw.id, target, executionId, callId])).digest('hex');
          if (!callId || claimOperation && !(await claimOperation(id, token, `tool:${operationId}`)).claimed) throw contributionError('PLUGIN_PERMISSION_DENIED');
          signal.throwIfAborted();
          let resolveCall; let reject;
          const promise = new Promise((resolve, fail) => { resolveCall = resolve; reject = fail; });
          const call = { id: randomUUID(), toolId: raw.id, arguments: args, schema, fingerprint, promise, resolve: resolveCall, reject };
          session.calls.set(call.id, call);
          const abort = () => { session.calls.delete(call.id); if (session.cancelled.length < 32) session.cancelled.push(call.id); reject(contributionError('PLUGIN_CONTRIBUTION_CANCELLED')); };
          signal.addEventListener('abort', abort, { once: true });
          try { return await promise; } finally { signal.removeEventListener('abort', abort); session.calls.delete(call.id); }
        });
      } else throw contributionError('PLUGIN_CONTRIBUTION_INVALID');
      session.registrations.set(raw.id, dispose); return null;
    },
  });
}