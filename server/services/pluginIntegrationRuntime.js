import { createHash, randomBytes } from 'node:crypto';
import { PluginAccessError } from '../../src/core/plugins/errors.js';
import { PLUGIN_INTEGRATION_OPERATIONS, PluginIntegrationError,
  validatePluginIntegrationRequest } from '../../src/core/plugins/integrationContracts.js';
import { validatePluginManifest } from '../../src/core/plugins/manifest.js';
import { copyPluginStorageValue } from '../../src/core/plugins/storageContracts.js';
import { createPluginIntegrationTransport, validatePluginIntegrationDestination } from './pluginIntegrationTransport.js';
import { createPluginIntegrationJournal } from './pluginIntegrationJournal.js';

const fail = (code) => { throw new PluginIntegrationError(code); };
const hash = (value) => createHash('sha256').update(value).digest('hex');
const diagnostic = (error) => error instanceof PluginIntegrationError ? error
  : error instanceof PluginAccessError ? new PluginIntegrationError('PLUGIN_INTEGRATION_DENIED')
    : error?.code === 'STORED_DATA_INVALID' ? new PluginIntegrationError('PLUGIN_INTEGRATION_STORAGE_INVALID')
    : new PluginIntegrationError('PLUGIN_INTEGRATION_UNAVAILABLE');
const token = (prefix) => `${prefix}_${randomBytes(32).toString('hex')}`;
const sameOwner = (connection, manifest) => connection.pluginId === manifest.id && connection.version === manifest.version;

/** Server-owned fixed-operation executor. Never imports plugin entries or accepts executable tasks.
 * Administration methods are trusted composition ports, NOT plugin APIs or public HTTP routes. */
export function createPluginIntegrationRuntime({ transport = createPluginIntegrationTransport(),
  journal = createPluginIntegrationJournal(), lifecycle, timeoutMs = 10_000, shutdownTimeoutMs = 2000,
  maxConnections = 64, maxPending = 16, maxPendingPerPlugin = 4, maxTasks = 256,
  maxRequestsPerMinute = 30, maxConsents = 64, consentTtlMs = 60_000, now = Date.now,
  onDiagnostic = () => {}, getSafeMode = () => false } = {}) {
  for (const [value, maximum] of [[timeoutMs, 120_000], [shutdownTimeoutMs, 10_000], [maxConnections, 256],
    [maxPending, 128], [maxPendingPerPlugin, 32], [maxTasks, 1024], [maxRequestsPerMinute, 1000],
    [maxConsents, 256], [consentTtlMs, 300_000]]) {
    if (!Number.isSafeInteger(value) || value < 1 || value > maximum) throw new TypeError('Invalid integration runtime budget.');
  }
  if (typeof transport?.request !== 'function' || typeof journal?.reserve !== 'function'
    || typeof journal?.settle !== 'function' || typeof now !== 'function' || typeof onDiagnostic !== 'function'
    || typeof getSafeMode !== 'function') {
    throw new TypeError('Invalid integration runtime adapters.');
  }
  const connections = new Map(); const bindings = new WeakMap(); const tasks = new Map();
  const consents = new Map(); const rates = new Map();
  let pending = 0; let closed = false; let safeMode = false; let shutdownPromise; let cleanupFailed = false;
  const requireOpen = () => { if (closed || lifecycle?.signal.aborted) fail('PLUGIN_INTEGRATION_CLOSED');
    if (safeMode || getSafeMode() !== false) fail('PLUGIN_INTEGRATION_DENIED'); };
  const dropConsent = (key) => {
    const consent = consents.get(key); if (!consent) return;
    consents.delete(key); consent.lease.signal.removeEventListener('abort', consent.cancel); consent.lease.close();
  };
  const clearConsents = () => { for (const key of consents.keys()) dropConsent(key); };
  const sweepConsents = () => { for (const [key, value] of consents) if (value.expiresAt <= now()) dropConsent(key); };
  const resolve = (binding, request) => {
    requireOpen();
    if (binding.context.signal.aborted) fail('PLUGIN_INTEGRATION_DENIED');
    const connection = connections.get(request.connection);
    if (!connection || !sameOwner(connection, binding.manifest) || !connection.operations.includes(request.operation)) {
      fail('PLUGIN_INTEGRATION_DENIED');
    }
    return connection;
  };
  const taskIdentity = (binding, request) => hash(JSON.stringify([binding.manifest.id, binding.manifest.version, request.requestId]));
  const fingerprint = (connection, request) => hash(JSON.stringify([connection.identity, request.operation]));
  const output = (operation, value) => {
    const invalid = () => fail('PLUGIN_INTEGRATION_RESPONSE_INVALID');
    if (!value || typeof value !== 'object' || Array.isArray(value)) invalid();
    if (operation === 'service.health') {
      if (value.ok !== true) invalid(); return { available: true };
    }
    if (operation === 'api-hub.models') {
      if (!Array.isArray(value.data) || value.data.length > 256) invalid();
      return { models: value.data.map((model) => {
        if (typeof model?.id !== 'string' || !model.id || model.id.length > 200 || /[\x00-\x1f\x7f]/.test(model.id)) invalid();
        return { id: model.id };
      }) };
    }
    if (operation === 'comfyui.status') {
      const version = value.system?.comfyui_version;
      if (typeof version !== 'string' || !version || version.length > 80 || /[\x00-\x1f\x7f]/.test(version)) invalid();
      return { available: true, version };
    }
    if (typeof value.prompt_id !== 'string' || !/^[a-f0-9]{8}(?:-[a-f0-9]{4}){3}-[a-f0-9]{12}$/.test(value.prompt_id)
      || !Number.isSafeInteger(value.number) || value.number < 0
      || value.node_errors && Object.keys(value.node_errors).length) invalid();
    return { promptId: value.prompt_id, queueNumber: value.number, submitted: true };
  };
  const invoke = async (binding, request, lease, controller, connection) => {
    const assertCurrent = () => {
      requireOpen(); lease.assertCurrent();
      if (controller.signal.aborted) fail('PLUGIN_INTEGRATION_CANCELLED');
      if (resolve(binding, request) !== connection) fail('PLUGIN_INTEGRATION_DENIED');
    };
    assertCurrent();
    const credentials = connection.credentials ? await connection.credentials({ signal: controller.signal }) : {};
    assertCurrent();
    if (!credentials || Object.getPrototypeOf(credentials) !== Object.prototype || Object.keys(credentials).length > 2
      || Object.entries(credentials).some(([key, value]) => !['authorization', 'x-api-key'].includes(key)
        || typeof value !== 'string' || !value || value.length > 4096 || /[\x00-\x1f\x7f]/.test(value))) {
      fail('PLUGIN_INTEGRATION_UNAVAILABLE');
    }
    const route = request.operation === 'comfyui.status' ? '/system_stats'
      : request.operation === 'comfyui.submit' ? '/prompt' : '';
    const destination = route ? connection.endpoint.replace(/\/$/, '') + route : connection.endpoint;
    const value = await transport.request({ destination, local: connection.local,
      addresses: connection.addresses, headers: credentials, signal: controller.signal,
      ...(request.operation === 'comfyui.submit' ? { body: JSON.stringify({ prompt: connection.workflow }) } : {}) });
    assertCurrent();
    const result = output(request.operation, value);
    // Even a service echoing an authentication header cannot send it back through selected result fields.
    const encoded = JSON.stringify(result);
    if (Object.values(credentials).some((secret) => encoded.includes(secret)
      || secret.startsWith('Bearer ') && encoded.includes(secret.slice(7)))) fail('PLUGIN_INTEGRATION_RESPONSE_INVALID');
    return result;
  };
  const perform = (binding, raw) => {
    const request = validatePluginIntegrationRequest(raw);
    const connection = resolve(binding, request);
    const operation = PLUGIN_INTEGRATION_OPERATIONS[request.operation];
    const lease = binding.access.createCapabilityLease(operation.capability);
    const key = taskIdentity(binding, request); const signature = fingerprint(connection, request);
    const previous = tasks.get(key);
    if (previous) {
      if (previous.fingerprint !== signature || previous.binding !== binding || previous.connection !== request.connection) {
        lease.close(); fail('PLUGIN_INTEGRATION_CONFLICT');
      }
      return previous.promise.then((value) => {
        requireOpen(); lease.assertCurrent(); resolve(binding, request); return structuredClone(value);
      }).catch((error) => { throw diagnostic(error); }).finally(() => lease.close());
    }
    const rejectAdmission = (code) => { lease.close(); fail(code); };
    if (pending >= maxPending || [...tasks.values()].filter((task) => task.pending && task.pluginId === binding.manifest.id).length
      >= maxPendingPerPlugin || tasks.size >= maxTasks) rejectAdmission('PLUGIN_INTEGRATION_LIMIT');
    const rate = rates.get(binding.manifest.id) ?? { start: now(), count: 0 };
    if (now() - rate.start >= 60_000) { rate.start = now(); rate.count = 0; }
    if (rate.count >= maxRequestsPerMinute) rejectAdmission('PLUGIN_INTEGRATION_LIMIT');
    if (operation.sideEffect) {
      sweepConsents();
      const consent = consents.get(key);
      if (!consent || consent.binding !== binding || consent.fingerprint !== signature || consent.connection !== request.connection) {
        rejectAdmission('PLUGIN_INTEGRATION_CONSENT_REQUIRED');
      }
      try { consent.lease.assertCurrent(); } catch { dropConsent(key); rejectAdmission('PLUGIN_INTEGRATION_CONSENT_REQUIRED'); }
      dropConsent(key);
    }
    rates.set(binding.manifest.id, rate); rate.count += 1;
    const controller = new AbortController();
    const cancel = () => controller.abort();
    lease.signal.addEventListener('abort', cancel, { once: true });
    if (lease.signal.aborted) cancel();
    const record = { pluginId: binding.manifest.id, fingerprint: signature, connection: request.connection,
      binding, controller, pending: true, promise: null };
    pending += 1;
    let reserved = false;
    const work = Promise.resolve().then(async () => {
      if (operation.sideEffect) {
        await journal.reserve(key, signature, () => {
          requireOpen(); lease.assertCurrent(); if (controller.signal.aborted) fail('PLUGIN_INTEGRATION_CANCELLED');
        });
        reserved = true;
      }
      return invoke(binding, request, lease, controller, connection);
    });
    lease.track(work);
    let timer; let cancelWait;
    const bounded = new Promise((resolvePromise, reject) => {
      cancelWait = () => reject(new PluginIntegrationError('PLUGIN_INTEGRATION_CANCELLED'));
      controller.signal.addEventListener('abort', cancelWait, { once: true });
      timer = setTimeout(() => { reject(new PluginIntegrationError('PLUGIN_INTEGRATION_TIMEOUT')); controller.abort(); }, timeoutMs);
      work.then(resolvePromise, reject);
      if (controller.signal.aborted) cancelWait();
    });
    record.promise = bounded.catch((error) => { throw diagnostic(error); }).finally(() => {
      clearTimeout(timer); controller.signal.removeEventListener('abort', cancelWait);
      lease.signal.removeEventListener('abort', cancel); lease.close();
    });
    // A timed-out uncooperative adapter keeps consuming its actual pending resource until it settles.
    record.drain = work.then(() => {}, () => {}).then(async () => {
      pending -= 1; record.pending = false;
      if (reserved) await journal.settle(key).catch(() => {
        cleanupFailed = true;
        try { onDiagnostic(new PluginIntegrationError('PLUGIN_INTEGRATION_UNAVAILABLE').toJSON()); } catch { /* Diagnostics cannot revive work. */ }
      });
    });
    tasks.set(key, record);
    lifecycle?.track(work);
    lifecycle?.track(record.drain);
    record.promise.catch(() => {});
    return record.promise.then((value) => structuredClone(value));
  };
  const runtime = Object.freeze({
    /** Owner/trusted host approval of exact plugin version, destination, operations and server-only credential port. */
    approveConnection({ pluginId, version, kind, endpoint, operations, local = false, addresses = [],
      credentials, workflow } = {}) {
      requireOpen();
      const manifest = validatePluginManifest({ manifestVersion: 1, id: pluginId, name: 'Integration owner', version,
        api: { major: 1, minMinor: 0 }, entry: { client: 'unused.js' }, permissions: { required: [] } });
      if (!Array.isArray(operations) || !operations.length || operations.length > 4 || new Set(operations).size !== operations.length
        || operations.some((operation) => !Object.hasOwn(PLUGIN_INTEGRATION_OPERATIONS, operation)
          || PLUGIN_INTEGRATION_OPERATIONS[operation].kind !== kind)
        || typeof local !== 'boolean' || local !== (kind === 'comfyui')
        || credentials !== undefined && typeof credentials !== 'function') fail('PLUGIN_INTEGRATION_INVALID');
      const url = validatePluginIntegrationDestination(endpoint, { local, addresses });
      const copiedWorkflow = operations.includes('comfyui.submit') ? copyPluginStorageValue(workflow) : undefined;
      if (operations.includes('comfyui.submit') && (!copiedWorkflow || typeof copiedWorkflow !== 'object'
        || !Object.keys(copiedWorkflow).length || Array.isArray(copiedWorkflow))) fail('PLUGIN_INTEGRATION_INVALID');
      if (connections.size >= maxConnections) fail('PLUGIN_INTEGRATION_LIMIT');
      const reference = token('connection');
      const identity = hash(JSON.stringify([manifest.id, manifest.version, kind, url.href, operations, addresses, copiedWorkflow]));
      connections.set(reference, { pluginId, version, kind, endpoint: url.href, operations: [...operations], local,
        addresses: [...addresses], credentials, workflow: copiedWorkflow, identity });
      return reference;
    },
    revokeConnection(reference) {
      connections.delete(reference);
      for (const task of tasks.values()) if (task.connection === reference && task.pending) task.controller.abort();
      for (const [key, consent] of consents) if (consent.connection === reference) dropConsent(key);
    },
    /** Exact request approval is separate from grants and never accepted from a tool's arguments. */
    approveSideEffect(api, raw) {
      sweepConsents();
      const binding = bindings.get(api); if (!binding) fail('PLUGIN_INTEGRATION_DENIED');
      const request = validatePluginIntegrationRequest(raw); const connection = resolve(binding, request);
      const operation = PLUGIN_INTEGRATION_OPERATIONS[request.operation];
      if (!operation.sideEffect) fail('PLUGIN_INTEGRATION_INVALID');
      const key = taskIdentity(binding, request);
      if (tasks.has(key)) fail('PLUGIN_INTEGRATION_CONFLICT');
      if (consents.size >= maxConsents && !consents.has(key)) fail('PLUGIN_INTEGRATION_LIMIT');
      const lease = binding.access.createCapabilityLease(operation.capability);
      try { lease.assertCurrent(); } catch (error) { lease.close(); throw error; }
      dropConsent(key);
      const cancel = () => dropConsent(key);
      consents.set(key, { binding, connection: request.connection, fingerprint: fingerprint(connection, request),
        expiresAt: now() + consentTtlMs, lease, cancel });
      lease.signal.addEventListener('abort', cancel, { once: true });
      if (lease.signal.aborted) dropConsent(key);
    },
    bind(context, access, rawManifest) {
      requireOpen();
      if (!context?.signal || typeof context.onDispose !== 'function' || typeof access?.createCapabilityLease !== 'function') {
        throw new TypeError('Invalid integration binding.');
      }
      const manifest = validatePluginManifest(rawManifest);
      if (manifest.id !== context.pluginId || bindings.has(context)) fail('PLUGIN_INTEGRATION_DENIED');
      const binding = { context, access, manifest }; bindings.set(context, binding);
      const close = () => {
        for (const task of tasks.values()) if (task.binding === binding && task.pending) task.controller.abort();
        for (const [key, consent] of consents) if (consent.binding === binding) dropConsent(key);
      };
      context.signal.addEventListener('abort', close, { once: true });
      context.onDispose(() => { close(); context.signal.removeEventListener('abort', close); bindings.delete(context); bindings.delete(api); });
      const api = Object.freeze({
        execute(...args) {
          if (args.length !== 1) return Promise.reject(new PluginIntegrationError('PLUGIN_INTEGRATION_INVALID'));
          try { return perform(binding, args[0]); } catch (error) { return Promise.reject(diagnostic(error)); }
        },
        cancel(...args) {
          if (args.length !== 1 || typeof args[0] !== 'string' || !/^[a-zA-Z0-9][a-zA-Z0-9_-]{0,63}$/.test(args[0])) {
            fail('PLUGIN_INTEGRATION_INVALID');
          }
          requireOpen();
          const task = tasks.get(taskIdentity(binding, { requestId: args[0] }));
          if (!task || task.binding !== binding) fail('PLUGIN_INTEGRATION_DENIED');
          task.controller.abort();
        },
      });
      bindings.set(api, binding);
      return api;
    },
    setSafeMode(value) {
      if (typeof value !== 'boolean') throw new TypeError('Invalid integration safe mode.');
      safeMode = value;
      if (value) { clearConsents(); for (const task of tasks.values()) if (task.pending) task.controller.abort(); }
    },
    get status() { return { closed, safeMode, pending, retainedTasks: tasks.size, connections: connections.size }; },
    shutdown() {
      if (shutdownPromise) return shutdownPromise;
      closed = true; clearConsents(); connections.clear();
      lifecycle?.signal.removeEventListener('abort', shutdownOnAbort);
      for (const task of tasks.values()) if (task.pending) task.controller.abort();
      let timer;
      shutdownPromise = Promise.race([Promise.allSettled([...tasks.values()].map((task) => task.drain))
        .then(() => ({ graceful: pending === 0 && !cleanupFailed })),
        new Promise((resolvePromise) => { timer = setTimeout(() => resolvePromise({ graceful: false }), shutdownTimeoutMs); })])
        .finally(() => clearTimeout(timer));
      return shutdownPromise;
    },
  });
  const shutdownOnAbort = () => { void runtime.shutdown(); };
  lifecycle?.signal.addEventListener('abort', shutdownOnAbort, { once: true });
  lifecycle?.onShutdown(async () => {
    const result = await runtime.shutdown();
    if (!result.graceful) throw new PluginIntegrationError('PLUGIN_INTEGRATION_UNAVAILABLE');
  });
  return runtime;
}
