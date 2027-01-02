import { createServer } from 'vite';
import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import config from '../../vite.config.js';
import { createDocumentBrowserFixture } from './documentFixture.js';
import express from 'express';
import os from 'node:os';
import { createPluginPackageStore } from '../../server/services/pluginPackageStore.js';
import { createPluginPolicyStore } from '../../server/services/pluginPolicyStore.js';
import { createPluginsRouter } from '../../server/routes/plugins.js';
import { writeParsedJsonlChat } from '../../server/services/chatJsonlCodec.js';
import { createPluginContributionHost } from '../../src/core/plugins/contributions.js';
import { prepareChatPrompt } from '../../server/services/promptPreparation.js';
import { createPluginIntegrationRuntime } from '../../server/services/pluginIntegrationRuntime.js';
import { createPluginConnectorStore } from '../../server/services/pluginConnectorStore.js';
import { createPluginIntegrationJournal } from '../../server/services/pluginIntegrationJournal.js';

// Frontend-only fixture: no backend, owner data, browser-open side effect, or API provider.
const root = fileURLToPath(new URL('../../', import.meta.url));
const documentFixture = await createDocumentBrowserFixture();
const packageDirectory = await fs.mkdtemp(path.join(os.tmpdir(), 'bb-browser-packages-'));
const packageApi = express(); packageApi.use(express.json({ limit: '4mb' }));
const packageScopes = new Map();
const packageContributions = new Map();
packageApi.use('/api/plugin-package-fixture/:scope', (req, res, next) => {
  const scope = req.params.scope;
  if (!/^[a-f0-9-]{36}$/.test(scope) || !packageScopes.has(scope) && packageScopes.size >= 128) {
    res.status(400).json({ ok: false, code: 'PLUGIN_PACKAGE_INVALID', error: 'Invalid synthetic fixture scope.' }); return;
  }
  if (!packageScopes.has(scope)) {
    const endpointSecrets = {};
    const contributions = createPluginContributionHost(); packageContributions.set(scope, contributions);
    const integrations = createPluginIntegrationRuntime({ transport: { async request({ body }) {
      return body ? { prompt_id: '11111111-1111-4111-8111-111111111111', number: 0 } : { system: { comfyui_version: 'fixture' }, devices: [] };
    } }, journal: { async reserve() {}, async settle() {} } });
    const filePath = path.join(packageDirectory, `${scope}.jsonl`);
    const initialize = fs.writeFile(filePath, JSON.stringify({ chat_metadata: {} }) + '\n'
      + Array.from({ length: 15 }, (_, index) => JSON.stringify({ mes: `Persisted message ${index}`, is_user: index % 2 === 0 })).join('\n') + '\n');
    packageScopes.set(scope, createPluginsRouter({
    connectionOptions: {
      readHub: () => ({ connections: [{ id: 'synthetic', name: 'Synthetic API Hub', type: 'custom', baseUrl: 'https://synthetic.test/v1', keys: [] }] }),
      readSecrets: () => endpointSecrets,
      connectors: createPluginConnectorStore({ filename: path.join(packageDirectory, scope, 'connectors.json'),
        readSecrets: () => endpointSecrets, async setSecret(key, value) { endpointSecrets[key] = value; },
        resolve: async () => [{ address: '127.0.0.1', family: 4 }] }),
      journal: createPluginIntegrationJournal({ filename: path.join(packageDirectory, scope, 'endpoint-journal.json') }),
      transport: { async requestEndpoint({ request, signal, onChunk }) {
        if (request.responseType === 'sse') { onChunk('data: synthetic\n\n'); await new Promise((resolve) => setTimeout(resolve, 100)); signal.throwIfAborted(); onChunk('data: complete\n\n'); }
        if (request.path === '/slow') { await new Promise((resolve) => setTimeout(resolve, 1000)); signal.throwIfAborted(); }
        return { status: 200, contentType: request.responseType === 'bytes' ? 'audio/wav' : request.responseType === 'sse' ? 'text/event-stream' : 'application/json',
          responseType: request.responseType, data: request.responseType === 'bytes' ? 'AP8C' : request.responseType === 'sse' ? 'data: synthetic\n\ndata: complete\n\n' : { reranked: true } };
      } },
    },
    integrations,
    integrationConnections: { list: async () => [{ id: 'synthetic-service', label: 'Synthetic approved service' }],
      async approve({ pluginId, version }) { return integrations.approveConnection({ pluginId, version, kind: 'comfyui',
        endpoint: 'http://127.0.0.1:8188', local: true, addresses: ['127.0.0.1'], operations: ['comfyui.status', 'comfyui.submit'],
        workflow: { '1': { class_type: 'Synthetic', inputs: { text: 'Owner configured' } } } }); } },
    sceneStorageOptions: { directory: path.join(packageDirectory, scope, 'scenes') },
    historyWriteOptions: { resolve: () => ({ filePath }) },
    zipContributionOptions: { resolve: () => ({ filePath }), contributions },
    historyOptions: { resolve: () => ({ filePath, card: { name: 'Synthetic card', description: 'Card text' } }),
      scanLore: () => ({ activatedEntries: [{ uid: 1, book: 'Synthetic', source: 'embedded', title: 'Active', content: 'Synthetic active lore', tokens: 4 }], totalTokens: 4 }),
      lock: async (_file, work) => { await initialize; return work(); }, write: writeParsedJsonlChat },
    packages: createPluginPackageStore({ directory: path.join(packageDirectory, scope, 'packages') }),
    store: createPluginPolicyStore({ filename: path.join(packageDirectory, scope, 'policy.json') }),
    generationOptions: { targets: () => [{ connectionId: 'synthetic', modelId: 'synthetic-model', label: 'Synthetic provider / synthetic-model', current: true }],
      async run(request, signal, emit) {
        emit('Synthetic ');
        await new Promise((resolve) => setTimeout(resolve, request.instruction === 'slow' ? 1000 : 50));
        signal.throwIfAborted();
        if (request.instruction === 'broken') throw new Error('Synthetic disconnect');
        emit('answer'); return { finishReason: 'stop', tokenUsage: { total: 4 } };
      } },
  }));
  }
  if (req.url === '/acceptance/run' && req.method === 'POST') {
    const contributions = packageContributions.get(scope);
    const target = { cardId: 'Fixture.json', chatFile: 'first.jsonl' };
    void (async () => {
      const compiled = await prepareChatPrompt({ characterAvatar: target.cardId, chatFileName: target.chatFile,
        cardOverride: { name: 'Synthetic' }, messagesOverride: [{ mes: 'Question', is_user: true }],
        presetOverride: { data: { openai_max_context: 2048, openai_max_tokens: 32, squash_system_messages: false },
          orderedPrompts: [{ identifier: 'chatHistory', marker: true, enabled: true }] },
        targetModel: { modelId: 'synthetic', protocol: 'openai' } }, { contributions });
      const runtime = contributions.createToolRuntime({ enabled: true, target, executionId: 'browser-acceptance' });
      const handler = [...runtime.handlers.values()][0];
      if (!handler) throw new Error('No tool');
      const value = await handler({ count: 7 }, { callId: 'browser-call', signal: new AbortController().signal });
      res.json({ messages: compiled.messages.map(({ content }) => content), value });
    })().catch(() => res.status(500).json({ error: 'Synthetic acceptance failed' }));
    return;
  }
  packageScopes.get(scope)(req, res, next);
});
// Each test server owns its optimizer output, even while the user's dev server is running.
// Keep optimized dependencies under node_modules so React's source transform does not process them.
const cacheDirectory = await fs.mkdtemp(path.join(root, 'node_modules/.vite-browser-'));
const fixturePlugin = { name: 'isolated-browser-fixture', configureServer(server) {
server.middlewares.use((req, res, next) => { void documentFixture.middleware(req, res, next); });
server.middlewares.use((req, res, next) => packageApi(req, res, next));
server.middlewares.use(async (req, res, next) => {
  if (new URL(req.url, 'http://127.0.0.1').pathname === '/') {
    res.setHeader('content-type', 'text/html');
    const html = '<!doctype html><html><head><title>Isolated browser checks</title></head><body><div id="root"></div><script type="module" src="/tests/browser/harness.jsx"></script></body></html>';
    res.end(await server.transformIndexHtml('/', html));
  } else if (req.url.startsWith('/api') || req.url.startsWith('/user-data')) {
    res.statusCode = 404; res.setHeader('content-type', 'application/json');
    res.end('{"ok":false,"code":"NOT_FOUND","error":"No backend in browser fixture"}');
  } else next();
});
} };
const server = await createServer({ ...config, configFile: false, root, logLevel: 'warn', envDir: false,
  cacheDir: cacheDirectory,
  // The entry is middleware-generated HTML, not the application's index.html.
  optimizeDeps: { entries: ['tests/browser/harness.jsx', 'tests/browser/reactRuntime.js'] },
  plugins: [...config.plugins, fixturePlugin], server: { ...config.server,
    host: '127.0.0.1', port: 4317, strictPort: true, open: false, proxy: {},
    warmup: { clientFiles: ['tests/browser/harness.jsx', 'tests/browser/reactRuntime.js'] },
  } });
await server.listen();
let shuttingDown = false;
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => {
  if (shuttingDown) return;
  shuttingDown = true;
  const forceExitTimer = setTimeout(() => process.exit(0), 2500);
  forceExitTimer.unref?.();
  Promise.resolve()
    .then(() => server.close())
    .catch(() => {})
    .then(() => documentFixture.close())
    .catch(() => {})
    .then(() => fs.rm(cacheDirectory, { recursive: true, force: true }))
    .catch(() => {})
    .then(() => fs.rm(packageDirectory, { recursive: true, force: true }))
    .catch(() => {})
    .finally(() => {
      clearTimeout(forceExitTimer);
      process.exit(0);
    });
});
