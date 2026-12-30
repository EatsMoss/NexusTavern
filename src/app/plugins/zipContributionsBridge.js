import { accessPluginPackageContributions } from '../../core/api/pluginsApi.js';

export function createPluginZipContributionsBridge({ tokens, chatContext, transport = accessPluginPackageContributions }) {
  return Object.freeze({ bind(lifecycle, access) {
    const registrations = new Map();
    const heartbeat = setInterval(() => {
      if (registrations.size) void transport(lifecycle.pluginId, { token: tokens.get(lifecycle.pluginId), operation: 'heartbeat', request: {} }).catch(() => {});
    }, 5000);
    lifecycle.onDispose(() => {
      clearInterval(heartbeat);
      const token = tokens.get(lifecycle.pluginId);
      for (const id of registrations.keys()) void transport(lifecycle.pluginId, { token, operation: 'remove', request: { id } }).catch(() => {});
      registrations.clear();
    });
    const run = async (operation, raw, capability) => {
      const lease = access.createCapabilityLease(capability);
      try {
        const token = tokens.get(lifecycle.pluginId); lease.assertCurrent();
        const result = await transport(lifecycle.pluginId, { token, operation, request: raw }, lease.signal);
        if (operation === 'prompt' || operation === 'promptDynamic' || operation === 'tool') registrations.set(raw.id, operation);
        if (operation === 'remove') registrations.delete(raw.id);
        lease.assertCurrent(); return result.value;
      } finally { lease.close(); }
    };
    return Object.freeze({
      async promptOnce(target, requestId, values) {
        const token = tokens.get(lifecycle.pluginId);
        const lease = access.createCapabilityLease('prompt.contribute');
        let id;
        const discard = async () => {
          if (id) await transport(lifecycle.pluginId, { token, operation: 'discardPromptOnce', request: { ids: [id] } });
        };
        try {
          lifecycle.signal.throwIfAborted(); lease.assertCurrent();
          const result = await transport(lifecycle.pluginId, { token, operation: 'promptOnce',
            request: { target, requestId, values } }, lease.signal);
          id = result.value;
          lifecycle.signal.throwIfAborted(); lease.assertCurrent();
          if (token !== tokens.get(lifecycle.pluginId) || typeof id !== 'string') throw new Error('Plugin prompt runtime changed');
          return { id, assertCurrent() {
            lifecycle.signal.throwIfAborted(); lease.assertCurrent();
            if (token !== tokens.get(lifecycle.pluginId)) throw new Error('Plugin prompt runtime changed');
          }, async release() { try { await discard(); } finally { lease.close(); } } };
        } catch (error) { await discard().catch(() => {}); lease.close(); throw error; }
      },
      prompt(id, value, revision, priority = 0, strictRevision = false) {
        const lease = access.createCapabilityLease('history.read'); lease.close();
        const { cardId, chatFile } = chatContext.getSelection();
        return run('prompt', { id, value, revision, priority, strictRevision, target: { cardId, chatFile } }, 'prompt.contribute');
      },
      tool: (options) => {
        const { cardId, chatFile } = chatContext.getSelection();
        return run('tool', { ...options, target: { cardId, chatFile } }, 'tools.execute');
      },
      promptDynamic(options) {
        const lease = access.createCapabilityLease('history.read'); lease.close();
        const { cardId, chatFile } = chatContext.getSelection();
        return run('promptDynamic', { ...options, target: { cardId, chatFile } }, 'prompt.contribute');
      },
      nextPrompt: () => run('nextPrompt', {}, 'prompt.contribute'),
      resultPrompt: (id, value) => run('resultPrompt', { id, value }, 'prompt.contribute'),
      failPrompt: (id) => run('failPrompt', { id }, 'prompt.contribute'),
      next: () => run('next', {}, 'tools.execute'),
      result: (id, value) => run('result', { id, value }, 'tools.execute'),
      remove: (id, kind) => run('remove', { id }, kind === 'prompt' ? 'prompt.contribute' : 'tools.execute'),
    });
  } });
}