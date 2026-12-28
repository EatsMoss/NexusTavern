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
        if (operation === 'prompt' || operation === 'tool') registrations.set(raw.id, operation);
        if (operation === 'remove') registrations.delete(raw.id);
        lease.assertCurrent(); return result.value;
      } finally { lease.close(); }
    };
    return Object.freeze({
      prompt(id, value, revision, priority = 0) {
        const lease = access.createCapabilityLease('history.read'); lease.close();
        const { cardId, chatFile } = chatContext.getSelection();
        return run('prompt', { id, value, revision, priority, target: { cardId, chatFile } }, 'prompt.contribute');
      },
      tool: (options) => {
        const { cardId, chatFile } = chatContext.getSelection();
        return run('tool', { ...options, target: { cardId, chatFile } }, 'tools.execute');
      },
      next: () => run('next', {}, 'tools.execute'),
      result: (id, value) => run('result', { id, value }, 'tools.execute'),
      remove: (id, kind) => run('remove', { id }, kind === 'prompt' ? 'prompt.contribute' : 'tools.execute'),
    });
  } });
}