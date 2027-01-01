import { PLUGIN_CAPABILITY_IDS } from './capabilities.js';
import { PluginAccessError } from './errors.js';

function validateGrants(raw, manifest) {
  const invalid = () => { throw new PluginAccessError('PLUGIN_GRANTS_INVALID', 'grants'); };
  if (!Array.isArray(raw) || Object.getPrototypeOf(raw) !== Array.prototype
    || raw.length > PLUGIN_CAPABILITY_IDS.length || Reflect.ownKeys(raw).length !== raw.length + 1) invalid();
  const requested = new Set([...manifest.permissions.required, ...manifest.permissions.optional]);
  const result = new Set();
  for (let index = 0; index < raw.length; index += 1) {
    const descriptor = Object.getOwnPropertyDescriptor(raw, String(index));
    if (!descriptor?.enumerable || !Object.hasOwn(descriptor, 'value')
      || typeof descriptor.value !== 'string' || !requested.has(descriptor.value) || result.has(descriptor.value)) invalid();
    result.add(descriptor.value);
  }
  return result;
}

/**
 * Host-only, in-memory grants and request leases. Never expose this object to a plugin or an RPC peer.
 * It does not authenticate an owner, persist grants, implement capability operations, or admit activation.
 */
export function createPluginAccessController({ registry, maxPendingRequests = 128, maxPendingPerInstance = 32,
  maxSubscriptions = 128, maxSubscriptionsPerInstance = 32 } = {}) {
  if (!registry || typeof registry.get !== 'function' || typeof registry.getInstance !== 'function'
    || typeof registry.list !== 'function' || typeof registry.subscribe !== 'function') {
    throw new TypeError('Invalid plugin host registry.');
  }
  for (const limit of [maxPendingRequests, maxPendingPerInstance, maxSubscriptions, maxSubscriptionsPerInstance]) {
    if (!Number.isSafeInteger(limit) || limit < 1 || limit > 1024) throw new TypeError('Invalid plugin access limits.');
  }
  const grants = new Map();
  const leases = new Set();
  const subscriptions = new Set();
  const cancellationSources = new Map();
  let disposed = false;

  // One listener per lifecycle/grant signal, even when several host bindings share its request budget.
  const watch = (signal, token) => {
    let source = cancellationSources.get(signal);
    if (!source) {
      const tokens = new Set();
      const cancel = () => { for (const current of [...tokens]) current.controller.abort(); };
      source = { tokens, cancel };
      cancellationSources.set(signal, source);
      signal.addEventListener('abort', cancel, { once: true });
    }
    source.tokens.add(token);
    if (signal.aborted) token.controller.abort();
  };
  const unwatch = (signal, token) => {
    const source = cancellationSources.get(signal);
    if (!source) return;
    source.tokens.delete(token);
    if (!source.tokens.size) {
      signal.removeEventListener('abort', source.cancel);
      cancellationSources.delete(signal);
    }
  };

  const requireOpen = (operation) => {
    if (disposed || registry.closed) throw new PluginAccessError('PLUGIN_ACCESS_CLOSED', operation);
  };
  const find = (id) => {
    const entry = registry.get(id);
    if (!entry) throw new PluginAccessError('PLUGIN_ACCESS_PLUGIN_NOT_FOUND', 'grants');
    return entry;
  };
  const currentInstance = (context, operation) => {
    requireOpen(operation);
    const entry = registry.getInstance(context);
    if (!entry) throw new PluginAccessError('PLUGIN_ACCESS_INSTANCE_INVALID', operation);
    return entry;
  };
  const unsubscribe = registry.subscribe(() => {
    for (const [id, record] of grants) {
      if (registry.get(id)?.registrationId !== record.registrationId) {
        grants.delete(id);
        record.controller.abort();
      }
    }
  });

  const controller = {
    setGrants(id, capabilities) {
      requireOpen('grants');
      const entry = find(id);
      const granted = validateGrants(capabilities, entry.manifest);
      const previous = grants.get(id);
      const record = { registrationId: entry.registrationId, granted, controller: new AbortController() };
      // Publish the new decision before aborting old work; revoke/regrant cannot revive an old lease.
      grants.set(id, record);
      previous?.controller.abort();
      return [...record.granted];
    },
    getGrants(id) {
      requireOpen('grants');
      const entry = find(id);
      const record = grants.get(id);
      return record?.registrationId === entry.registrationId ? [...record.granted] : [];
    },
    revoke(id) { return controller.setGrants(id, []); },
    bind(context) {
      const bound = currentInstance(context, 'bind');
      const createResource = (capability, operation, resources, maximum, perInstance) => {
        const entry = currentInstance(context, operation);
        const record = grants.get(entry.id);
        if (!PLUGIN_CAPABILITY_IDS.includes(capability) || !record || record.registrationId !== bound.registrationId
          || !record.granted.has(capability)) throw new PluginAccessError('PLUGIN_PERMISSION_DENIED', operation);
        const pending = [...resources].filter((lease) => lease.context === context).length;
        if (resources.size >= maximum || pending >= perInstance) {
          throw new PluginAccessError(resources === subscriptions ? 'PLUGIN_SUBSCRIPTION_LIMIT' : 'PLUGIN_REQUEST_LIMIT', operation);
        }
        const requestController = new AbortController();
        const token = { context, controller: requestController };
        let closed = false;
        let workPending = false;
        let tracked = false;
        const cancel = () => { requestController.abort(); };
        const close = () => {
          if (closed) return;
          closed = true;
          unwatch(context.signal, token);
          unwatch(record.controller.signal, token);
          if (!workPending) resources.delete(token);
        };
        const assertCurrent = () => {
          const current = currentInstance(context, operation);
          if (current.registrationId !== bound.registrationId || current.instanceId !== bound.instanceId) {
            throw new PluginAccessError('PLUGIN_ACCESS_INSTANCE_INVALID', operation);
          }
          if (grants.get(current.id) !== record || record.controller.signal.aborted) {
            throw new PluginAccessError('PLUGIN_PERMISSION_REVOKED', operation);
          }
          if (closed || requestController.signal.aborted) throw new PluginAccessError(
            operation === 'commands.chat.generation.stop' ? 'PLUGIN_COMMAND_CANCELLED' : 'PLUGIN_CONTEXT_CANCELLED', operation);
        };
        resources.add(token);
        watch(context.signal, token);
        watch(record.controller.signal, token);
        return Object.freeze({ signal: requestController.signal, assertCurrent, cancel, close,
          track(task) {
            if (closed || workPending || tracked && resources === leases) throw new TypeError('Invalid plugin resource task tracking.');
            tracked = true;
            workPending = true;
            const finish = () => {
              workPending = false;
              if (closed) resources.delete(token);
            };
            Promise.resolve(task).then(finish, finish);
          },
        });
      };
      return Object.freeze({
        createLease(capability) {
          return createResource(capability, 'context.chat.read', leases, maxPendingRequests, maxPendingPerInstance);
        },
        createCommandLease() {
          return createResource('commands.chat.generation.stop', 'commands.chat.generation.stop', leases,
            maxPendingRequests, maxPendingPerInstance);
        },
        createCapabilityLease(capability) {
          if (!['messages.send.intercept', 'history.read', 'history.write', 'context.card.read', 'context.persona.read', 'context.lore.read', 'events.chat.read', 'messages.selected.read', 'generation.request', 'generation.automatic', 'storage.read', 'storage.write', 'ui.panel', 'text.display', 'text.permanent',
            'prompt.contribute', 'tools.execute', 'integrations.external.read', 'integrations.local.read',
            'integrations.local.submit', 'connections.endpoint.invoke', 'network.configured'].includes(capability)) throw new TypeError('Invalid extension capability.');
          return createResource(capability, capability, leases, maxPendingRequests, maxPendingPerInstance);
        },
        createSubscription(capability) {
          const resource = createResource(capability, 'events.chat.subscribe', subscriptions, maxSubscriptions, maxSubscriptionsPerInstance);
          return Object.freeze({ signal: resource.signal, assertCurrent: resource.assertCurrent, close: resource.close, track: resource.track });
        },
      });
    },
    dispose() {
      if (disposed) return;
      disposed = true;
      unsubscribe();
      for (const record of grants.values()) record.controller.abort();
      for (const lease of leases) lease.controller.abort();
      for (const subscription of [...subscriptions]) subscription.controller.abort();
      for (const [signal, source] of cancellationSources) signal.removeEventListener('abort', source.cancel);
      cancellationSources.clear();
      grants.clear();
    },
  };
  return controller;
}
