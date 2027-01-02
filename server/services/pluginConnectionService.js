import { createHash, randomUUID } from 'node:crypto';
import { lookup } from 'node:dns/promises';
import { readApiHubStore, getOrderedCandidateKeys } from './apiHubStore.js';
import { OFFICIAL_BY_ID } from './apiHubProviders.js';
import { readRawSecretsServerOnly } from './secretsStore.js';
import { createPluginConnectorStore } from './pluginConnectorStore.js';
import { createPluginEndpointTransport } from './pluginEndpointTransport.js';
import { createPluginIntegrationJournal } from './pluginIntegrationJournal.js';
import { validatePluginConnectionRequest, PLUGIN_ENDPOINT_CAPABILITIES } from '../../src/core/plugins/connectionContracts.js';
import { PluginIntegrationError } from '../../src/core/plugins/integrationContracts.js';
import { validatePluginIntegrationDestination } from './pluginIntegrationTransport.js';
import { PLUGIN_ENDPOINT_MAX_TASKS, PLUGIN_ENDPOINT_RETAINED_MAX_BYTES, PLUGIN_ENDPOINT_MAX_CONCURRENT,
  PLUGIN_ENDPOINT_MAX_CONCURRENT_PER_PLUGIN, PLUGIN_ENDPOINT_CHUNK_CHARACTERS, PLUGIN_ENDPOINT_MAX_CHUNKS,
  PLUGIN_ENDPOINT_POLL_CHUNKS } from '../../src/core/plugins/resourceLimits.js';

const fail = (code) => { throw new PluginIntegrationError(code); };
const hash = (value) => createHash('sha256').update(value).digest('hex');
const clone = (value) => JSON.parse(JSON.stringify(value));

/** Server-owned tasks; saved owner consent never bypasses runtime or destination checks. */
export function createPluginConnectionService({ packages, getSafeMode = () => false, connectors = createPluginConnectorStore(),
  readHub = readApiHubStore, readSecrets = readRawSecretsServerOnly, resolve = lookup,
  transport = createPluginEndpointTransport(), journal = createPluginIntegrationJournal(), lifecycle, now = Date.now } = {}) {
  const tasks = new Map(); let closed = false; let retained = 0;
  const evictTask = (task) => {
    if (!tasks.delete(task.id)) return;
    retained = Math.max(0, retained - task.bytes);
  };
  const sweep = (incomingBytes = 0) => {
    const cutoff = now() - 300_000;
    for (const task of [...tasks.values()]) {
      if (!task.inFlight && ['completed', 'failed', 'cancelled'].includes(task.status) && (task.finishedAt ?? task.createdAt ?? 0) <= cutoff) {
        evictTask(task);
      }
    }
    if (tasks.size >= PLUGIN_ENDPOINT_MAX_TASKS || retained + incomingBytes > PLUGIN_ENDPOINT_RETAINED_MAX_BYTES) {
      for (const task of [...tasks.values()]) {
        if (!task.inFlight && ['completed', 'failed', 'cancelled'].includes(task.status)) {
          evictTask(task);
          if (tasks.size < PLUGIN_ENDPOINT_MAX_TASKS && retained + incomingBytes <= PLUGIN_ENDPOINT_RETAINED_MAX_BYTES) break;
        }
      }
    }
  };
  const awaitActive = async (task, work) => {
    let abort;
    try { return await Promise.race([work, new Promise((_resolve, reject) => {
      abort = () => reject(new PluginIntegrationError('PLUGIN_INTEGRATION_CANCELLED'));
      task.controller.signal.addEventListener('abort', abort, { once: true });
      if (task.controller.signal.aborted) abort();
    })]); } finally { task.controller.signal.removeEventListener('abort', abort); }
  };
  const packFor = (id) => { const pack = packages.list().find((item) => item.id === id); if (!pack) fail('PLUGIN_INTEGRATION_DENIED'); return pack; };
  const authorize = (id, token, kind) => {
    if (closed || getSafeMode()) fail('PLUGIN_INTEGRATION_DENIED');
    let grants; try { grants = packages.authorizeRuntime(id, token); } catch { fail('PLUGIN_INTEGRATION_DENIED'); }
    if (!grants.includes(PLUGIN_ENDPOINT_CAPABILITIES[kind])) fail('PLUGIN_INTEGRATION_DENIED');
    return JSON.stringify(grants);
  };
  const destination = (id, kind, request) => {
    if (kind === 'http') {
      const item = connectors.get(packFor(id), request.connectorId); if (!item) fail('PLUGIN_INTEGRATION_DENIED');
      const secret = readSecrets()[item.secretKey] || '';
      if (packFor(id).manifest.connections.find((entry) => entry.id === request.connectorId).requiresSecret && !secret) fail('PLUGIN_INTEGRATION_UNAVAILABLE');
      return { baseUrl: item.baseUrl, local: item.local, addresses: item.addresses,
        credentials: secret ? { authorization: `Bearer ${secret}` } : {}, secret, signature: hash(JSON.stringify(item) + secret) };
    }
    const connection = readHub().connections.find((item) => item.id === request.connectionId);
    if (!connection) fail('PLUGIN_INTEGRATION_DENIED');
    const official = OFFICIAL_BY_ID.get(connection.officialProviderId);
    const baseUrl = connection.baseUrl || official?.defaultBaseUrl;
    const selected = getOrderedCandidateKeys(connection, readSecrets(), false)[0];
    if (connection.keys?.length && !selected) fail('PLUGIN_INTEGRATION_UNAVAILABLE');
    const secret = selected?.rawKey || ''; const protocol = official?.protocol || 'openai';
    const credentials = !secret ? {} : protocol === 'anthropic' ? { 'x-api-key': secret, 'anthropic-version': '2023-06-01' }
      : protocol === 'gemini' ? { 'x-goog-api-key': secret } : { authorization: `Bearer ${secret}` };
    // Local Hub destinations are approved with a finite IP list at exact request consent, never at review.
    let local = false; try { const url = new URL(baseUrl); local = url.protocol === 'http:' || /^(?:localhost$|127\.|10\.|192\.168\.|172\.(?:1[6-9]|2\d|3[01])\.|\[(?:::1|f[cd]))/.test(url.hostname); } catch { fail('PLUGIN_INTEGRATION_URL_DENIED'); }
    return { baseUrl, local, addresses: [], credentials, secret, signature: hash(JSON.stringify(connection) + secret) };
  };
  const assert = (task) => {
    if (authorize(task.pluginId, task.token, task.kind) !== task.grants || packFor(task.pluginId).digest !== task.digest
      || destination(task.pluginId, task.kind, task.request).signature !== task.destination.signature) fail('PLUGIN_INTEGRATION_DENIED');
    if (task.backgroundConsent) {
      const key = task.kind === 'http' ? 'connectors' : 'connections';
      const id = task.kind === 'http' ? task.request.connectorId : task.request.connectionId;
      if (!packages.getConsents(task.pluginId)[key].includes(id)) fail('PLUGIN_INTEGRATION_DENIED');
    }
    if (task.controller.signal.aborted) fail('PLUGIN_INTEGRATION_CANCELLED');
  };
  const owned = (id, token, taskId) => {
    const task = tasks.get(taskId); if (!task || task.pluginId !== id || task.token !== token) fail('PLUGIN_INTEGRATION_DENIED');
    assert(task); return task;
  };
  const cancel = (task) => { if (['awaiting-consent', 'approving', 'running'].includes(task.status)) {
    task.status = 'cancelled'; task.code = 'PLUGIN_INTEGRATION_CANCELLED'; task.finishedAt = now(); task.controller.abort();
  } };
  const append = (task, text) => {
    assert(task);
    for (let index = 0; index < text.length; index += PLUGIN_ENDPOINT_CHUNK_CHARACTERS) {
      const chunk = text.slice(index, index + PLUGIN_ENDPOINT_CHUNK_CHARACTERS); const bytes = Buffer.byteLength(chunk);
      if (retained + bytes > PLUGIN_ENDPOINT_RETAINED_MAX_BYTES || task.chunks.length >= PLUGIN_ENDPOINT_MAX_CHUNKS) fail('PLUGIN_INTEGRATION_LIMIT');
      task.chunks.push(chunk); task.bytes += bytes; retained += bytes;
    }
  };
  const snapshot = (task, offset = 0) => ({ id: task.id, status: task.status, code: task.code ?? null,
    chunks: task.chunks.slice(offset, offset + PLUGIN_ENDPOINT_POLL_CHUNKS), nextOffset: Math.min(offset + PLUGIN_ENDPOINT_POLL_CHUNKS, task.chunks.length), totalChunks: task.chunks.length,
    response: task.response ?? null });
  const service = Object.freeze({
    listTargets(id, token, kind) {
      authorize(id, token, kind);
      const result = kind === 'http' ? connectors.list(packFor(id)).filter((item) => item.configured).map((item) => ({ connectorId: item.id, label: item.label }))
        : readHub().connections.map((item) => ({ connectionId: item.id, label: item.name || item.id }));
      authorize(id, token, kind); return result;
    },
    settings(id) { return connectors.list(packFor(id)); },
    async configure(id, raw, ownerAuthorize) {
      const pack = packFor(id); const digest = pack.digest;
      const check = () => { if (closed || getSafeMode() || !ownerAuthorize() || packFor(id).digest !== digest) fail('PLUGIN_INTEGRATION_DENIED'); };
      service.closePackage(id); return connectors.configure(pack, raw, check);
    },
    review(id, token, kind, raw) {
      const grants = authorize(id, token, kind); const request = validatePluginConnectionRequest(raw, kind);
      const duplicate = [...tasks.values()].find((task) => task.pluginId === id && task.request.requestId === request.requestId);
      if (duplicate) {
        if (duplicate.token !== token || duplicate.kind !== kind || JSON.stringify(duplicate.request) !== JSON.stringify(request)) fail('PLUGIN_INTEGRATION_CONFLICT');
        assert(duplicate); return { task: snapshot(duplicate), destination: { baseUrl: duplicate.destination.baseUrl, local: duplicate.destination.local } };
      }
      const inputBytes = Buffer.byteLength(JSON.stringify(request));
      sweep(inputBytes);
      if (tasks.size >= PLUGIN_ENDPOINT_MAX_TASKS || retained + inputBytes > PLUGIN_ENDPOINT_RETAINED_MAX_BYTES) fail('PLUGIN_INTEGRATION_LIMIT');
      const target = destination(id, kind, request);
      if (!target.local) validatePluginIntegrationDestination(target.baseUrl);
      const task = { id: randomUUID(), pluginId: id, token, kind, request, grants, digest: packFor(id).digest,
        destination: target, status: 'awaiting-consent', controller: new AbortController(), chunks: [], bytes: inputBytes, createdAt: now() };
      tasks.set(task.id, task); retained += inputBytes;
      const key = kind === 'http' ? 'connectors' : 'connections';
      const targetId = kind === 'http' ? request.connectorId : request.connectionId;
      if (packages.getConsents?.(id)[key]?.includes(targetId)) {
        task.backgroundConsent = true;
        return service.approve(id, token, task.id).then((approved) => ({ task: approved,
          destination: { baseUrl: target.baseUrl, local: target.local } }));
      }
      return { task: snapshot(task), destination: { baseUrl: target.baseUrl, local: target.local } };
    },
    async approve(id, token, taskId, alwaysAllow = false, ownerAuthorize = () => true) {
      const task = owned(id, token, taskId);
      if (task.status !== 'awaiting-consent') fail('PLUGIN_INTEGRATION_CONFLICT');
      task.status = 'approving';
      if ([...tasks.values()].filter((item) => item.inFlight).length >= PLUGIN_ENDPOINT_MAX_CONCURRENT
        || [...tasks.values()].filter((item) => item.pluginId === id && item.inFlight).length >= PLUGIN_ENDPOINT_MAX_CONCURRENT_PER_PLUGIN) {
        task.status = 'awaiting-consent'; fail('PLUGIN_INTEGRATION_LIMIT');
      }
      task.inFlight = true;
      task.timer = setTimeout(() => { cancel(task); task.code = 'PLUGIN_INTEGRATION_TIMEOUT'; }, 120_000); task.timer.unref?.();
      task.guard = setInterval(() => { try { assert(task); } catch { cancel(task); } }, 100); task.guard.unref?.();
      try {
        if (alwaysAllow) {
          const key = task.kind === 'http' ? 'connectors' : 'connections';
          const targetId = task.kind === 'http' ? task.request.connectorId : task.request.connectionId;
          await packages.updateConsents(id, { [key]: [...new Set([...(packages.getConsents(id)[key]), targetId])] },
            () => { assert(task); return ownerAuthorize(); });
          assert(task);
        }
        if (task.destination.local && task.kind === 'connections') {
          const url = new URL(task.destination.baseUrl);
          task.destination.addresses = [...new Set((await awaitActive(task, Promise.resolve().then(() => resolve(url.hostname.replace(/^\[|\]$/g, ''), { all: true })))).map((item) => item.address))];
        }
        validatePluginIntegrationDestination(task.destination.baseUrl, task.destination); assert(task);
        // Durable dispatch tombstone, including GET: paid/read endpoints may still have side effects.
        await awaitActive(task, journal.reserve(hash(`endpoint:${id}:${task.request.requestId}`), hash(JSON.stringify(task.request)), () => assert(task)));
        assert(task); task.status = 'running';
        task.work = Promise.resolve().then(async () => {
          assert(task); const { requestId: _requestId, connectionId: _connectionId, connectorId: _connectorId, ...endpoint } = task.request;
          let held = ''; const secret = task.destination.secret;
          const checkEcho = (text) => { if (secret && typeof text === 'string' && text.includes(secret)) fail('PLUGIN_INTEGRATION_RESPONSE_INVALID'); };
          const result = await awaitActive(task, transport.requestEndpoint({ ...task.destination, request: endpoint, signal: task.controller.signal,
            onChunk: task.request.responseType === 'sse' ? (text) => {
              assert(task); held += text; checkEcho(held);
              const safeLength = Math.max(0, held.length - secret.length);
              append(task, held.slice(0, safeLength)); held = held.slice(safeLength);
            } : undefined }));
          assert(task);
          checkEcho(result.contentType);
          checkEcho(result.responseType === 'bytes' ? Buffer.from(result.data, 'base64').toString('utf8')
            : typeof result.data === 'string' ? result.data : JSON.stringify(result.data));
          const wire = result.responseType === 'json' ? JSON.stringify(result.data) : result.data;
          if (result.responseType === 'sse') append(task, held); else append(task, wire);
          task.response = { status: result.status, contentType: result.contentType, responseType: result.responseType };
          task.status = 'completed'; task.finishedAt = now();
        }).catch((error) => {
          if (task.status !== 'cancelled') { task.status = 'failed'; task.finishedAt = now(); task.code = error instanceof PluginIntegrationError ? error.code : 'PLUGIN_INTEGRATION_UNAVAILABLE'; }
        }).finally(() => { task.inFlight = false; clearInterval(task.guard); clearTimeout(task.timer); });
        return snapshot(task);
      } catch (error) {
        task.inFlight = false; clearInterval(task.guard); clearTimeout(task.timer); cancel(task); throw error;
      }
    },
    poll(id, token, taskId, offset = 0) {
      if (!Number.isSafeInteger(offset) || offset < 0) fail('PLUGIN_INTEGRATION_INVALID');
      const task = owned(id, token, taskId); if (offset > task.chunks.length) fail('PLUGIN_INTEGRATION_INVALID'); return clone(snapshot(task, offset));
    },
    cancel(id, token, taskId) { const task = tasks.get(taskId); authorize(id, token, task?.kind);
      if (!task || task.pluginId !== id || task.token !== token) fail('PLUGIN_INTEGRATION_DENIED'); cancel(task); return snapshot(task); },
    close(id, token) { for (const task of tasks.values()) if (task.pluginId === id && task.token === token) cancel(task); },
    closePackage(id) { for (const task of tasks.values()) if (task.pluginId === id) cancel(task); },
    shutdown() { closed = true; for (const task of tasks.values()) cancel(task); },
  });
  lifecycle?.onShutdown(() => service.shutdown());
  return service;
}