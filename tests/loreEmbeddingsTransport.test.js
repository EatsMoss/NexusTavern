import assert from 'node:assert/strict';
import test from 'node:test';
import fs from 'node:fs';
import http from 'node:http';
import { estimateLoreTokens } from '../src/core/worlds/worldInfoModel.js';
import { createLoreEmbeddingsTransport, resolveLoreEmbeddingUrl, loreEmbeddingTargetScope,
  resolveLoreEmbeddingTarget } from '../server/services/loreEmbeddings.js';
import { API_HUB_FILE_PATH } from '../server/services/apiHubStore.js';
import { setSecretValue, deleteSecretValue } from '../server/services/secretsStore.js';

const settings = { enabled: true, connectionId: 'embedding-test', modelId: 'synthetic', dimensions: 2 };
const passages = [{ id: 0, title: 'River', text: 'The river flows.' }, { id: 1, title: 'Tower', text: 'The tower stands.' }];
const target = { connectionId: settings.connectionId, protocol: 'openai', upstreamModelId: 'synthetic',
  endpointUrl: 'http://127.0.0.1:1/prefix/v1/chat/completions' };
const execute = async (_id, operation) => operation({ apiKey: 'synthetic-key' });
const response = (body, status = 200) => new Response(JSON.stringify(body), { status, headers: { 'Content-Type': 'application/json' } });
const openai = (inputs) => ({ data: inputs.map((_, index) => ({ index, embedding: [3, 4] })).reverse() });
const transport = (options = {}) => createLoreEmbeddingsTransport({ resolveTarget: () => target, execute, ...options });

test('transport forwards saved request spacing and allows time for admission waits', async () => {
  const client = transport({ timeoutMs: 5, requestQueue: { async run(_target, _signal, _check, operation, interval) {
    assert.equal(interval, 50);
    await new Promise((resolve) => setTimeout(resolve, 20));
    return { response: await operation({ startedAt: Date.now(), intervalMs: null }), retryAt: 0 };
  } }, fetchImpl: async () => response(openai(passages)) });
  const result = await client.embedChunks({ ...settings, requestIntervalMs: 50 }, passages);
  assert.equal(result.vectors.length, 2);
});

test('transport uses RPM pacing instead of fixed delay for documents and queries', async () => {
  const client = transport({ requestQueue: { async run(_target, _signal, _check, operation, interval, rpm) {
    assert.equal(interval, 2000);
    assert.equal(rpm, 30);
    return { response: await operation({ startedAt: Date.now(), intervalMs: null }), retryAt: 0 };
  } }, fetchImpl: async (_url, options) => response(openai(JSON.parse(options.body).input)) });
  const cfg = { ...settings, rateLimitMode: 'rpm', requestsPerMinute: 30, requestIntervalMs: 12000 };
  assert.equal((await client.embedChunks(cfg, passages)).vectors.length, 2);
  assert.ok((await client.embedQuery(cfg, 'River')).vector);
});

test('single-request experiment sends all inputs without small batch splitting', async () => {
  let calls = 0;
  const chunks = Array.from({ length: 100 }, (_, id) => ({ id, text: 'Lore '.repeat(100) }));
  const client = transport({ fetchImpl: async (_url, options) => {
    calls += 1;
    const inputs = JSON.parse(options.body).input;
    assert.equal(inputs.length, 100);
    return response(openai(inputs));
  } });
  assert.equal((await client.embedChunks(settings, chunks, { singleRequest: true })).vectors.length, 100);
  assert.equal(calls, 1);
});

test('ordinary transport uses 100-input defaults without re-splitting and preserves vector mapping', async () => {
  const chunks = Array.from({ length: 101 }, (_, id) => ({ id, text: String(id) }));
  const sizes = [];
  const client = transport({ fetchImpl: async (_url, options) => {
    const inputs = JSON.parse(options.body).input;
    sizes.push(inputs.length);
    return response({ data: inputs.map((input, index) => ({ index,
      embedding: Number(input) % 2 ? [0, 1] : [1, 0] })).reverse() });
  } });
  const result = await client.embedChunks(settings, chunks);
  assert.deepEqual(sizes, [100, 1]);
  result.vectors.forEach((row, index) => {
    assert.equal(row.chunk, chunks[index]);
    assert.deepEqual([...row.vector], index % 2 ? [0, 1] : [1, 0]);
  });
});

test('ordinary transport honors configured token boundary independently of count', async () => {
  const chunks = Array.from({ length: 5 }, (_, id) => ({ id, text: 'a'.repeat(40) }));
  const sizes = [];
  const client = transport({ fetchImpl: async (_url, options) => {
    const inputs = JSON.parse(options.body).input;
    sizes.push(inputs.length);
    return response(openai(inputs));
  } });
  assert.equal((await client.embedChunks({ ...settings, maxItemsPerBatch: 100,
    maxTokensPerBatch: 2 * estimateLoreTokens(chunks[0].text) }, chunks)).vectors.length, 5);
  assert.deepEqual(sizes, [2, 2, 1]);
});

test('single-request Gemini experiment does not fall back to individual requests after rejection', async () => {
  const gemini = { ...target, protocol: 'gemini', endpointUrl: 'https://example.test/v1beta/models/synthetic:embedContent' };
  let calls = 0;
  const client = transport({ resolveTarget: () => gemini, diagnose() {}, fetchImpl: async (url) => {
    calls += 1;
    assert.match(url, /:batchEmbedContents$/);
    return response({ error: { message: 'Too many inputs' } }, 400);
  } });
  await assert.rejects(client.embedChunks(settings, passages, { singleRequest: true }), { httpStatus: 400 });
  assert.equal(calls, 1);
});

test('endpoint mapping preserves API Hub route prefix, drops query and rejects unsupported protocols', () => {
  assert.equal(resolveLoreEmbeddingUrl({ ...target, endpointUrl: `${target.endpointUrl}?key=secret#fragment` }),
    'http://127.0.0.1:1/prefix/v1/embeddings');
  const gemini = { ...target, protocol: 'gemini', endpointUrl: 'https://example.test/proxy/google/v1beta/models/synthetic:streamGenerateContent?alt=sse' };
  assert.equal(resolveLoreEmbeddingUrl(gemini, true), 'https://example.test/proxy/google/v1beta/models/synthetic:batchEmbedContents');
  assert.equal(resolveLoreEmbeddingUrl(gemini), 'https://example.test/proxy/google/v1beta/models/synthetic:embedContent');
  assert.doesNotMatch(loreEmbeddingTargetScope({ ...target, endpointUrl: `${target.endpointUrl}?key=secret` }), /secret/);
  assert.throws(() => resolveLoreEmbeddingUrl({ ...target, protocol: 'anthropic' }), /Unsupported/);
  assert.throws(() => resolveLoreEmbeddingUrl({ ...target, endpointUrl: 'https://user:secret@example.test/v1/embeddings' }), /Invalid/);
});

test('OpenAI uses embedding payload, API Hub key and response indexes with normalized vectors', async () => {
  let calls = 0;
  const client = transport({ fetchImpl: async (url, options) => {
    calls += 1; assert.match(url, /\/v1\/embeddings$/);
    assert.equal(options.headers.Authorization, 'Bearer synthetic-key'); assert.ok(options.signal);
    const body = JSON.parse(options.body);
    assert.deepEqual(body, { model: 'synthetic', input: ['River\nThe river flows.', 'Tower\nThe tower stands.'], dimensions: 2 });
    return response({ data: [{ index: 1, embedding: [0, 5] }, { index: 0, embedding: [5, 0] }] });
  } });
  const result = await client.embedChunks(settings, passages);
  assert.equal(calls, 1); assert.deepEqual(result.vectors.map((row) => [...row.vector]), [[1, 0], [0, 1]]);
  assert.equal(result.vectors[0].chunk, passages[0]); assert.equal(result.scope, loreEmbeddingTargetScope(target));
});

test('Gemini batch includes document task and dimensions, query uses single content/query task', async () => {
  const gemini = { ...target, connectionType: 'official_api', protocol: 'gemini', endpointUrl: 'https://example.test/v1beta/models/synthetic:streamGenerateContent?alt=sse' };
  const calls = [];
  const client = transport({ resolveTarget: () => gemini, fetchImpl: async (url, options) => {
    const body = JSON.parse(options.body); calls.push({ url, body });
    assert.equal(options.headers['x-goog-api-key'], 'synthetic-key'); assert.equal(options.headers.Authorization, undefined);
    if (body.requests) {
      body.requests.forEach((item) => { assert.equal(item.model, 'models/synthetic'); assert.equal(item.taskType, 'RETRIEVAL_DOCUMENT'); assert.equal(item.outputDimensionality, 2); });
      return response({ embeddings: body.requests.map(() => ({ values: [3, 4] })) });
    }
    assert.equal(body.taskType, 'RETRIEVAL_QUERY'); return response({ embedding: { values: [1, 0] } });
  } });
  assert.equal((await client.embedChunks(settings, passages)).vectors.length, 2);
  assert.deepEqual([...(await client.embedQuery(settings, 'Find the river')).vector], [1, 0]);
  assert.match(calls[0].url, /:batchEmbedContents$/); assert.match(calls[1].url, /:embedContent$/);
});

test('Gemini RP proxy preserves route and authenticates both indexing and query with Bearer', async () => {
  const gemini = { ...target, connectionType: 'custom_endpoint', endpointMode: 'rp_proxy', protocol: 'gemini',
    endpointUrl: 'https://example.test/proxy/google-ai/v1beta/models/synthetic:streamGenerateContent?alt=sse' };
  const calls = [];
  const client = transport({ resolveTarget: () => gemini, fetchImpl: async (url, options) => {
    calls.push(url);
    assert.equal(options.headers.Authorization, 'Bearer synthetic-key');
    assert.equal(options.headers['x-goog-api-key'], 'synthetic-key');
    assert.match(url, /^https:\/\/example\.test\/proxy\/google-ai\/v1beta\/models\/synthetic:/);
    const body = JSON.parse(options.body);
    return response(body.requests ? { embeddings: body.requests.map(() => ({ values: [3, 4] })) }
      : { embedding: { values: [3, 4] } });
  } });
  assert.equal((await client.embedChunks(settings, passages)).vectors.length, 2);
  assert.equal((await client.embedQuery(settings, 'Find the river')).vector.length, 2);
  assert.match(calls[0], /:batchEmbedContents$/);
  assert.match(calls[1], /:embedContent$/);
});

for (const status of [400, 403, 404]) test(`Gemini HTTP ${status} switches batch to serialized singles and remembers support`, async () => {
  let batches = 0; let active = 0; let maxActive = 0; let singles = 0;
  const gemini = { ...target, protocol: 'gemini', endpointUrl: 'https://example.test/v1beta/models/synthetic:generateContent' };
  const client = transport({ resolveTarget: () => gemini, fetchImpl: async (url) => {
    if (url.endsWith(':batchEmbedContents')) { batches += 1; return response({}, status); }
    singles += 1; active += 1; maxActive = Math.max(active, maxActive);
    await new Promise((resolve) => setTimeout(resolve, 2)); active -= 1;
    return response({ embedding: { values: [3, 4] } });
  } });
  const rows = Array.from({ length: 9 }, (_, id) => ({ id, text: `Passage ${id}` }));
  assert.equal((await client.embedChunks(settings, rows)).vectors.length, 9);
  assert.equal(batches, 1); assert.equal(singles, 9); assert.equal(maxActive, 1);
  await client.embedChunks(settings, passages); assert.equal(batches, 1);
  client.clear(); await client.embedChunks(settings, passages); assert.equal(batches, 2);
});

for (const status of [401, 429, 500]) test(`HTTP ${status} is observable and not treated as Gemini batch unavailability`, async () => {
  let calls = 0;
  const gemini = { ...target, protocol: 'gemini', endpointUrl: 'https://example.test/v1beta/models/synthetic:generateContent' };
  const client = transport({ resolveTarget: () => gemini, fetchImpl: async () => { calls += 1; return response({ secret: 'never-log-provider-body' }, status); } });
  await assert.rejects(client.embedChunks(settings, passages), (error) => {
    assert.equal(error.httpStatus, status); assert.doesNotMatch(error.message, /never-log/); return true;
  }); assert.equal(calls, 1);
});

test('defensive parsing rejects wrong counts/indexes/dimensions, nonnumeric and zero vectors', async () => {
  for (const body of [{}, { data: [] }, { data: [{ index: 0, embedding: [1, 0] }, { index: 0, embedding: [1, 0] }] },
    { data: [{ index: 0, embedding: [1, 0] }, { index: 2, embedding: [1, 0] }] },
    ...[[1], [0, 0], ['1', 0], [null, 0]].map((embedding) => ({ data: [{ index: 0, embedding }, { index: 1, embedding }] }))]) {
    await assert.rejects(transport({ fetchImpl: async () => response(body) }).embedChunks(settings, passages), /Invalid embedding response/);
  }
  await assert.rejects(transport({ fetchImpl: async () => new Response('not json') }).embedChunks(settings, passages));
});

test('HTTP diagnostics report request shape and fixed provider reason without key or lore echoes', async () => {
  const diagnostics = [];
  const client = transport({ diagnose: (row) => diagnostics.push(row), fetchImpl: async () =>
    response({ error: { message: 'Tokens per minute exceeded: synthetic-key River The river flows.',
      key: 'synthetic-key', private: 'never-log-provider-body' } }, 429) });
  await assert.rejects(client.embedChunks(settings, passages), (error) => {
    assert.equal(error.httpStatus, 429);
    assert.match(error.safeDiagnostic, /token-rate-limit/);
    assert.doesNotMatch(JSON.stringify(error), /synthetic-key|river flows|never-log-provider-body/);
    return true;
  });
  assert.equal(diagnostics.length, 1);
  assert.equal(diagnostics[0].inputs, 2);
  assert.equal(diagnostics[0].providerReason, 'token-rate-limit');
  assert.equal(diagnostics[0].endpoint, 'http://127.0.0.1:1/prefix/v1/embeddings');
  assert.equal(diagnostics[0].intervalMs, null);
  assert.ok(diagnostics[0].estimatedTokens > 0);
  assert.ok(diagnostics[0].payloadBytes > 0);
  assert.doesNotMatch(JSON.stringify(diagnostics), /synthetic-key|river flows|never-log-provider-body/);
});

test('oversized and malformed error bodies stay bounded and do not expose provider prose', async () => {
  const diagnostics = [];
  const client = transport({ diagnose: (row) => diagnostics.push(row), fetchImpl: async () =>
    new Response('private lore secret '.repeat(1000), { status: 500 }) });
  await assert.rejects(client.embedChunks(settings, passages), /HTTP 500/);
  assert.equal(diagnostics[0].providerReason, 'unspecified');
  assert.doesNotMatch(JSON.stringify(diagnostics), /private lore secret/);
});

test('stalled diagnostic error body remains bounded by request cancellation and timeout', async () => {
  const client = transport({ timeoutMs: 15, fetchImpl: async () =>
    new Response(new ReadableStream({ start() {} }), { status: 429 }) });
  await assert.rejects(client.embedChunks(settings, passages), { name: 'TimeoutError' });
});

test('large passages batch losslessly and aggregate segment vectors into one normalized passage', async () => {
  const large = { id: 9, title: 'Anchor', text: 'Ноэль 🌲 river '.repeat(2000) };
  const inputs = [];
  const result = await transport({ fetchImpl: async (_url, options) => {
    const body = JSON.parse(options.body); inputs.push(...body.input);
    return response(openai(body.input));
  } }).embedChunks(settings, [large]);
  assert.ok(inputs.length > 1); assert.equal(inputs.join(''), `${large.title}\n${large.text}`);
  assert.equal(result.vectors.length, 1); assert.ok(Math.abs(result.vectors[0].vector[0] - 0.6) < 1e-6);
});

test('disabled/empty paths avoid target, key and fetch access, invalid dimensions reject', async () => {
  const client = createLoreEmbeddingsTransport({ resolveTarget() { assert.fail('no target resolution'); } });
  assert.equal(await client.embedChunks({ enabled: false }, passages), null);
  assert.equal(await client.embedQuery({ enabled: false }, 'query'), null);
  assert.deepEqual(await client.embedChunks(settings, []), { target: null, scope: '', vectors: [] });
  assert.equal((await client.embedQuery(settings, '')).vector, null);
  await assert.rejects(client.embedChunks({ ...settings, dimensions: 0 }, passages), /Invalid embedding dimensions/);
});

test('caller cancellation propagates and timeout bounds even noncooperative fetch', async () => {
  let active;
  const client = transport({ timeoutMs: 15, fetchImpl: async (_url, options) => { active = options.signal; return new Promise(() => {}); } });
  await assert.rejects(client.embedChunks(settings, passages), { name: 'TimeoutError' }); assert.equal(active.aborted, true);
  const controller = new AbortController();
  const pending = client.embedChunks(settings, passages, { signal: controller.signal });
  controller.abort(); await assert.rejects(pending, { name: 'AbortError' }); assert.equal(active.aborted, true);
});

test('cancellation covers stalled response body and stale ownership forbids returned vectors', async () => {
  const controller = new AbortController(); let bodyStarted;
  const bodyGate = new Promise((resolve) => { bodyStarted = resolve; });
  const client = transport({ fetchImpl: async () => ({ ok: true, json: async () => { bodyStarted(); return new Promise(() => {}); } }) });
  const pending = client.embedChunks(settings, passages, { signal: controller.signal });
  await bodyGate; controller.abort(); await assert.rejects(pending, { name: 'AbortError' });
  let current = true;
  const stale = transport({ fetchImpl: async (_url, options) => { current = false; return response(openai(JSON.parse(options.body).input)); } });
  await assert.rejects(stale.embedChunks(settings, passages, { assertCurrent() { if (!current) throw new Error('stale'); } }), /stale/);
});

test('API Hub failover retries preserve payload and keep keys exclusively in transport headers', async () => {
  const keys = [];
  const client = transport({ execute: async (id, operation) => {
    assert.equal(id, settings.connectionId);
    try { return await operation({ apiKey: 'bad-key' }); }
    catch (error) { assert.equal(error.httpStatus, 401); return operation({ apiKey: 'backup-key' }); }
  }, fetchImpl: async (_url, options) => {
    keys.push(options.headers.Authorization); assert.doesNotMatch(options.body, /bad-key|backup-key/);
    return options.headers.Authorization === 'Bearer bad-key' ? response({}, 401) : response(openai(JSON.parse(options.body).input));
  } });
  assert.equal((await client.embedChunks(settings, passages)).vectors.length, 2);
  assert.deepEqual(keys, ['Bearer bad-key', 'Bearer backup-key']);
});

test('real API Hub resolver and keyless executor use only the dedicated local embedding endpoint', async (t) => {
  const previous = fs.existsSync(API_HUB_FILE_PATH) ? fs.readFileSync(API_HUB_FILE_PATH) : null;
  const server = http.createServer(async (req, res) => {
    let raw = ''; for await (const part of req) raw += part;
    assert.equal(req.url, '/v1/embeddings'); assert.equal(req.headers.authorization, undefined);
    res.writeHead(200, { 'Content-Type': 'application/json' }); res.end(JSON.stringify(openai(JSON.parse(raw).input)));
  });
  await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
  t.after(() => { server.closeAllConnections(); server.close();
    if (previous) fs.writeFileSync(API_HUB_FILE_PATH, previous); else fs.rmSync(API_HUB_FILE_PATH, { force: true }); });
  fs.writeFileSync(API_HUB_FILE_PATH, JSON.stringify({ version: 3, activeConnectionId: 'main', activeModelId: 'chat',
    connections: [{ id: 'main', name: 'Main', type: 'custom_endpoint', baseUrl: 'http://127.0.0.1:1/v1', keys: [], manualModels: [{ id: 'chat' }] },
      { id: settings.connectionId, name: 'Embedding fixture', type: 'custom_endpoint', endpointMode: 'oai_compatible',
        baseUrl: `http://127.0.0.1:${server.address().port}/v1`, keys: [], manualModels: [{ id: settings.modelId }] }] }));
  assert.throws(() => resolveLoreEmbeddingTarget({ ...settings, connectionId: 'missing' }), /unavailable/);
  const result = await createLoreEmbeddingsTransport().embedChunks(settings, passages);
  assert.equal(result.target.connectionId, settings.connectionId); assert.equal(result.vectors.length, 2);
});

test('real API Hub executor fails over 401 to backup and preserves Gemini key on batch 403', async (t) => {
  const previous = fs.existsSync(API_HUB_FILE_PATH) ? fs.readFileSync(API_HUB_FILE_PATH) : null;
  t.after(async () => {
    await deleteSecretValue('embedding_fixture_primary'); await deleteSecretValue('embedding_fixture_backup');
    if (previous) fs.writeFileSync(API_HUB_FILE_PATH, previous); else fs.rmSync(API_HUB_FILE_PATH, { force: true });
  });
  await setSecretValue('embedding_fixture_primary', 'synthetic-primary');
  await setSecretValue('embedding_fixture_backup', 'synthetic-backup');
  const writeHub = (protocol) => fs.writeFileSync(API_HUB_FILE_PATH, JSON.stringify({ version: 3, autoSwitchKeys: true,
    connections: [{ id: settings.connectionId, name: 'Key failover fixture', type: 'official_api',
      officialProviderId: protocol === 'gemini' ? 'makersuite' : 'openai', baseUrl: 'http://127.0.0.1:1/v1',
      preferredKeyId: 'primary', keys: [{ id: 'primary', secretKey: 'embedding_fixture_primary', status: 'active' },
        { id: 'backup', secretKey: 'embedding_fixture_backup', status: 'active' }], manualModels: [{ id: settings.modelId, protocol }] }] }));
  writeHub('openai'); const seen = [];
  const client = createLoreEmbeddingsTransport({ fetchImpl: async (_url, options) => {
    seen.push(options.headers.Authorization);
    return options.headers.Authorization === 'Bearer synthetic-primary' ? response({}, 401)
      : response(openai(JSON.parse(options.body).input));
  } });
  assert.equal((await client.embedChunks(settings, passages)).vectors.length, 2);
  assert.deepEqual(seen, ['Bearer synthetic-primary', 'Bearer synthetic-backup']);
  assert.equal(JSON.parse(fs.readFileSync(API_HUB_FILE_PATH, 'utf8')).connections[0].keys[0].status, 'dead');
  writeHub('gemini');
  const gemini = createLoreEmbeddingsTransport({ fetchImpl: async (url, options) => {
    assert.equal(options.headers['x-goog-api-key'], 'synthetic-primary');
    return url.endsWith(':batchEmbedContents') ? response({}, 403) : response({ embedding: { values: [1, 0] } });
  } });
  assert.equal((await gemini.embedChunks(settings, passages)).vectors.length, 2);
  assert.equal(JSON.parse(fs.readFileSync(API_HUB_FILE_PATH, 'utf8')).connections[0].keys[0].status, 'active');
});

test('embedding RP route ignores chat route changes but preserves catalog and explicit routes', (t) => {
  const previous = fs.existsSync(API_HUB_FILE_PATH) ? fs.readFileSync(API_HUB_FILE_PATH) : null;
  t.after(() => {
    if (previous) fs.writeFileSync(API_HUB_FILE_PATH, previous);
    else fs.rmSync(API_HUB_FILE_PATH, { force: true });
  });
  const connection = { id: settings.connectionId, name: 'Shared RP fixture', type: 'custom_endpoint',
    endpointMode: 'rp_proxy', baseUrl: 'https://example.test', keys: [],
    catalogModels: [{ id: 'deepseek-v4-pro', routeId: 'deepseek', protocol: 'openai' }] };
  const save = (activeRouteId) => fs.writeFileSync(API_HUB_FILE_PATH, JSON.stringify({ version: 3,
    activeConnectionId: connection.id, activeModelId: 'deepseek-v4-pro',
    connections: [{ ...connection, activeRouteId }] }));
  let scope;
  for (const chatRoute of ['deepseek', 'anthropic', 'google-ai']) {
    save(chatRoute);
    const resolved = resolveLoreEmbeddingTarget({ ...settings, modelId: 'gemini-embedding-001' });
    assert.equal(resolved.protocol, 'gemini');
    assert.equal(resolved.routeId, 'google-ai');
    assert.equal(resolveLoreEmbeddingUrl(resolved, true),
      'https://example.test/proxy/google-ai/v1beta/models/gemini-embedding-001:batchEmbedContents');
    scope ||= loreEmbeddingTargetScope(resolved);
    assert.equal(loreEmbeddingTargetScope(resolved), scope);
    const explicit = resolveLoreEmbeddingTarget({ ...settings, modelId: 'openai::gemini-embedding-001' });
    assert.equal(explicit.routeId, 'openai');
    assert.equal(explicit.protocol, 'openai');
    const openai = resolveLoreEmbeddingTarget({ ...settings, modelId: 'text-embedding-3-small' });
    assert.equal(openai.routeId, 'openai');
  }
  connection.catalogModels.push({ id: 'embedding-alias', upstreamModelId: 'gemini-embedding-001',
    routeId: 'google-ai', protocol: 'gemini' });
  save('deepseek');
  assert.equal(resolveLoreEmbeddingTarget({ ...settings, modelId: 'embedding-alias' }).routeId, 'google-ai');
  assert.equal(JSON.parse(fs.readFileSync(API_HUB_FILE_PATH, 'utf8')).connections[0].activeRouteId, 'deepseek');
});