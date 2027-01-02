#!/usr/bin/env node
import fs from 'node:fs/promises';
import path from 'node:path';
import http from 'node:http';
import os from 'node:os';
import { createHash } from 'node:crypto';
import { createRequire } from 'node:module';
import { fileURLToPath, pathToFileURL } from 'node:url';
import { createPluginFixtureStorage, checkDocumentPlugin, preparePluginPackage,
  PluginContractError, PluginPackageError, parsePluginManifest, resolvePluginPackageDescriptor, pluginAuthorDiagnostic } from './dist/devTools.js';

const directory = path.dirname(fileURLToPath(import.meta.url));
const project = process.cwd();
const [command, ...args] = process.argv.slice(2);
const report = (value) => { console.log(JSON.stringify(value)); if (!value.ok) process.exitCode = 1; };
let authorManifest;
async function createProject(target, template = 'full') {
  const sdk = JSON.parse(await fs.readFile(path.join(directory, 'package.json'), 'utf8'));
  const { version } = sdk;
  await fs.mkdir(target);
  await fs.cp(path.join(directory, template === 'full' ? 'dist/template-full' : 'dist/template'), target, { recursive: true, force: false });
  const vendor = path.join(target, 'sdk');
  await fs.mkdir(vendor);
  for (const file of ['package.json', ...sdk.files]) {
    await fs.cp(path.join(directory, file), path.join(vendor, file), { recursive: true, force: false, errorOnExist: true });
  }
  const filename = path.join(target, 'package.json');
  const config = JSON.parse(await fs.readFile(filename, 'utf8'));
  config.dependencies['@nexustavern/plugin-sdk'] = 'file:./sdk';
  await fs.writeFile(filename, JSON.stringify(config, null, 2) + '\n');
  report({ ok: true, version, next: 'Run npm install in the new project.' });
}

function diagnostic(error) {
  const failure = (code, file, message) => ({ ok: false, code, file, error: message });
  if (['create', 'init'].includes(command)) return failure('PLUGIN_CREATE_FAILED', args[0] ?? 'project',
    'Choose a new writable directory and use a complete installed SDK package.');
  if (error instanceof PluginContractError || error.loc) return pluginAuthorDiagnostic(error, authorManifest);
  if (error.code === 'UNRESOLVED_IMPORT' || error.message?.includes('failed to resolve import')) {
    return pluginAuthorDiagnostic(error, authorManifest);
  }
  if (error.code?.startsWith('PLUGIN_STORAGE_')) return failure('PLUGIN_PACKAGE_MIGRATION', 'bookbound-package.json',
    'Invalid migration key or value. Check storage key rules and JSON quotas.');
  if (error instanceof PluginPackageError) {
    const files = { PLUGIN_PACKAGE_SOURCE: 'dist/plugin.js', PLUGIN_PACKAGE_UNSUPPORTED: 'manifest.json',
      PLUGIN_PACKAGE_MIGRATION: 'bookbound-package.json', PLUGIN_PACKAGE_INVALID: 'bookbound-package.json' };
    if (error.code === 'PLUGIN_PACKAGE_UNSUPPORTED') return failure(error.code, files[error.code],
      'Unsupported required permission. Match permissions.required to the runtime in the SDK matrix.');
    if (error.code === 'PLUGIN_PACKAGE_INVALID') return failure(error.code, files[error.code],
      'Invalid package descriptor or encoding. Check UTF-8, packageVersion 1, runtime and dataVersion.');
    if (error.code === 'PLUGIN_PACKAGE_LIMIT') return failure(error.code, 'dist/plugin.js, dist/plugin.css',
      'Check bundle sizes and remove CSS for workers. See Distribution limits.');
    return failure(error.code, files[error.code] ?? 'dist/plugin.js, dist/plugin.css', error.message);
  }
  if (error.code === 'EEXIST') return failure('PLUGIN_ZIP_EXISTS', 'plugin.zip', 'Release already exists. Move it before packaging again.');
  if (error.code === 'ENOENT') return failure('PLUGIN_FILE_MISSING', error.path?.endsWith('manifest.json') ? 'manifest.json' : 'dist/plugin.js',
    'Missing file. Restore the manifest, check entry.client and run npm run build.');
  const detail = typeof error?.message === 'string' && error.message.trim()
    ? ` ${error.message.replace(/\s+/g, ' ').trim().slice(0, 300)}` : '';
  return failure('PLUGIN_DEV_FAILED', 'src/index.jsx', `Build failed.${detail}`);
}

async function buildPlugin(watch = false) {
  try { const stat = await fs.lstat(path.join(project, 'dist'));
    if (!stat.isDirectory() || stat.isSymbolicLink()) throw new PluginPackageError('PLUGIN_PACKAGE_UNSAFE');
  } catch (error) { if (error.code !== 'ENOENT') throw error; }
  const manifest = parsePluginManifest(await fs.readFile(path.join(project, 'manifest.json'), 'utf8'));
  let legacy;
  try { legacy = JSON.parse(await fs.readFile(path.join(project, 'bookbound-package.json'), 'utf8')); }
  catch (error) { if (error.code !== 'ENOENT') throw error; }
  const descriptor = resolvePluginPackageDescriptor(manifest, legacy);
  const outputs = [manifest.entry.client, ...(descriptor.handler ? [descriptor.handler] : [])];
  if (outputs.some((file) => !file.startsWith('dist/') || path.posix.dirname(file) !== 'dist')) throw new PluginPackageError('PLUGIN_PACKAGE_INVALID');
  const sourceEntry = async (base, fallback) => {
    for (const candidate of fallback ? [base, fallback] : [base]) {
      for (const extension of ['jsx', 'tsx', 'js', 'ts', 'mjs']) {
        const file = path.join(project, 'src', `${candidate}.${extension}`);
        try { if ((await fs.lstat(file)).isFile()) return file; } catch (error) { if (error.code !== 'ENOENT') throw error; }
      }
    }
    throw Object.assign(new Error('Missing entry'), { code: 'ENOENT', path: `src/${base}` });
  };
  const require = createRequire(path.join(project, 'package.json'));
  const { build } = await import(pathToFileURL(require.resolve('vite')).href);
  // A watched UI rebuild must not erase the independent handler's output.
  // Match the ordinary initial clean once, before either watcher starts writing.
  if (watch) await fs.rm(path.join(project, 'dist'), { recursive: true, force: true });
  const watchers = [];
  const completed = new Set(); const listeners = new Map();
  let version = 0;
  try { for (let index = 0; index < outputs.length; index += 1) {
    const result = await build({ configFile: false, root: project, logLevel: 'silent', publicDir: false, envFile: false, esbuild: { jsx: 'automatic' },
    define: { 'process.env.NODE_ENV': '"production"' },
    build: { outDir: path.join(project, 'dist'), emptyOutDir: !watch && index === 0, sourcemap: false, minify: true,
      watch: watch ? {} : null,
      lib: { entry: await sourceEntry(index === 0 ? 'index' : 'handler', index === 1 ? 'index' : null), formats: ['es'], fileName: () => path.posix.basename(outputs[index]), cssFileName: index === 0 ? 'plugin' : 'handler' },
      rollupOptions: { output: { inlineDynamicImports: true } } } });
    if (watch) {
      watchers.push(result);
      result.on('event', (event) => {
        if (event.code === 'START') completed.delete(result);
        if (event.code === 'END') completed.add(result);
        if (event.code === 'END' && completed.size === outputs.length) version += 1;
        if (event.code === 'ERROR' || event.code === 'END' && completed.size === outputs.length) {
          for (const listener of listeners.keys()) listener(event);
        }
        void event.result?.close();
      });
    }
  } } catch (error) { await Promise.all(watchers.map((watcher) => watcher.close())); throw error; }
  if (!watch) return;
  // Each independently bundled entry must finish before publishing the fixture.
  return { get version() { return version; }, get ready() { return completed.size === outputs.length; },
    on(_event, listener) { listeners.set(listener, true);
    if (completed.size === outputs.length) queueMicrotask(() => { if (listeners.has(listener)) listener({ code: 'END' }); });
  }, off(_event, listener) { listeners.delete(listener); },
    close() { return Promise.all(watchers.map((watcher) => watcher.close())); } };
}
try {
  if (!['create', 'init'].includes(command)) {
    try { authorManifest = JSON.parse(await fs.readFile(path.join(project, 'manifest.json'), 'utf8')); }
    catch { /* The command below reports missing or malformed manifests. */ }
  }
  if (['create', 'init'].includes(command) && (args.length === 1 || args.length === 3 && args[1] === '--template' && ['full', 'scene-notes'].includes(args[2]))) {
    await createProject(args[0], args[2]);
  } else if (['build', 'validate', 'zip'].includes(command) && !args.length) {
    if (command !== 'validate') await buildPlugin();
    if (command === 'zip') {
      const { buffer, manifest } = await preparePluginPackage(project);
      const output = path.join(project, 'plugin.zip');
      try { const stat = await fs.lstat(output); if (!stat.isFile() || stat.isSymbolicLink()) throw new PluginPackageError('PLUGIN_PACKAGE_UNSAFE'); }
      catch (error) { if (error.code !== 'ENOENT') throw error; }
      const require = createRequire(import.meta.url); const writeAtomic = require('write-file-atomic');
      await writeAtomic(output, buffer);
      report({ ok: true, id: manifest.id, version: manifest.version, bytes: buffer.length, execution: 'not-performed', file: 'plugin.zip' });
    }
    else {
      await preparePluginPackage(project);
      report({ ok: true, code: 'PLUGIN_PACKAGE_CHECK_PASSED', execution: 'not-performed' });
    }
  } else if (command === 'dev' || command === 'preview') {
    if (args.length && !(args.length === 2 && args[0] === '--port' && /^\d+$/.test(args[1]))) throw new Error();
    const port = args.length ? Number(args[1]) : 4328;
    if (port < 1024 || port > 65535) throw new Error();
    const watcher = command === 'dev' ? await buildPlugin(true) : null;
    // Rollup returns its watcher before the first output exists. Do not publish half-written assets.
    if (watcher) {
      try {
        await new Promise((resolve, reject) => {
          const timer = setTimeout(() => { watcher.off('event', complete); reject(new Error()); }, 30000);
          function complete(event) {
            if (!['END', 'ERROR'].includes(event.code)) return;
            clearTimeout(timer); watcher.off('event', complete);
            if (event.code === 'END') resolve(); else reject(event.error);
          }
          watcher.on('event', complete);
          watcher.on('event', (event) => { void event.result?.close(); });
        });
        watcher.on('event', (event) => {
          if (event.code === 'ERROR') console.error(JSON.stringify(diagnostic(event.error)));
        });
      } catch (error) { await watcher.close(); throw error; }
    }
    // Separate synthetic root, never application data. Supply an explicit root only for a trusted local test.
    const data = process.env.NEXUSTAVERN_PLUGIN_FIXTURE_DATA ?? path.join(os.tmpdir(), 'nexustavern-plugin-fixture-' + createHash('sha256').update(project).digest('hex'));
    const storage = createPluginFixtureStorage(data);
    const server = http.createServer(async (request, response) => {
      const origin = `http://127.0.0.1:${port}`;
      response.setHeader('Referrer-Policy', 'no-referrer'); response.setHeader('Cache-Control', 'no-store');
      if (request.headers.host !== `127.0.0.1:${port}` || request.headers.origin && request.headers.origin !== origin) {
        response.writeHead(403); response.end(); return;
      }
      const url = new URL(request.url, origin);
      const send = (status, value) => { response.writeHead(status, { 'content-type': 'application/json' }); response.end(JSON.stringify(value)); };
      try {
        if (request.method === 'GET' && url.pathname === '/') {
          response.writeHead(200, { 'content-type': 'text/html' });
          response.end('<!doctype html><html><head><meta name="viewport" content="width=device-width,initial-scale=1"><link rel="stylesheet" href="/fixture.css"><title>Plugin fixture</title></head><body style="margin:0"><div id="root"></div><script type="module" src="/fixture.js"></script></body></html>');
        } else if (request.method === 'GET' && ['/fixture.js', '/fixture.css'].includes(url.pathname)) {
          response.writeHead(200, { 'content-type': url.pathname.endsWith('.js') ? 'text/javascript' : 'text/css' });
          response.end(await fs.readFile(path.join(directory, 'dist', url.pathname.slice(1))));
        } else if (request.method === 'GET' && url.pathname === '/fixture/package') {
          if (watcher && !watcher.ready) { send(503, { ok: false, code: 'PLUGIN_FIXTURE_BUILDING' }); return; }
          const pack = await checkDocumentPlugin(project);
          send(pack.ok ? 200 : 400, pack);
        } else if (request.method === 'GET' && url.pathname === '/fixture/version') {
          if (watcher) response.end(String(watcher.version));
          else { const stat = await fs.stat(path.join(project, 'dist/plugin.js')); response.end(String(stat.mtimeMs)); }
        } else if (request.method === 'POST' && url.pathname === '/fixture/storage') {
          if (request.headers.origin !== origin || !request.headers['content-type']?.startsWith('application/json')) { send(403, { code: 'PLUGIN_PERMISSION_DENIED' }); return; }
          let body = ''; for await (const chunk of request) { body += chunk; if (Buffer.byteLength(body) > 16 * 1024 * 1024) throw new Error(); }
          const value = JSON.parse(body); const pack = await checkDocumentPlugin(project);
          if (!pack.ok || value.id !== pack.manifest.id) { send(403, { code: 'PLUGIN_PERMISSION_DENIED' }); return; }
          if (value.operation === 'read') send(200, await storage.read(value.id, value.key));
          else if (value.operation === 'write') send(200, await storage.write(value.id, value.key, value.value, value.revision));
          else send(400, { code: 'PLUGIN_STORAGE_REQUEST_INVALID' });
        } else send(404, { code: 'NOT_FOUND' });
      } catch (error) { send(error.status ?? 400, { code: error.code?.startsWith('PLUGIN_') ? error.code : 'PLUGIN_DEV_FAILED' }); }
    });
    server.requestTimeout = 5000; server.headersTimeout = 5000;
    server.listen(port, '127.0.0.1', () => report({ ok: true, code: 'PLUGIN_FIXTURE_READY', url: `http://127.0.0.1:${port}`, synthetic: true }));
    const shutdown = () => { server.closeAllConnections(); server.close(); void watcher?.close(); };
    process.once('SIGINT', shutdown); process.once('SIGTERM', shutdown);
    server.on('error', () => { shutdown(); report({ ok: false, code: 'PLUGIN_FIXTURE_UNAVAILABLE' }); });
  } else report({ ok: false, code: 'PLUGIN_DEV_ARGUMENTS_INVALID', usage: 'nexustavern-plugin create <directory> [--template full] | init <directory> [--template full] | build | validate | zip | dev | preview [--port 4328]' });
} catch (error) { report(diagnostic(error)); }
