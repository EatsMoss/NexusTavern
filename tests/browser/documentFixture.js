import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { build } from 'vite';
import react from '@vitejs/plugin-react';
import { fileURLToPath } from 'node:url';
import { createPluginFixtureStorage } from '../../tools/plugin-sdk/dev/storage.js';

export async function createDocumentBrowserFixture() {
  const root = fileURLToPath(new URL('../../', import.meta.url));
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nexustavern-document-browser-'));
  const previousNodeEnv = process.env.NODE_ENV;
  try {
    const storage = createPluginFixtureStorage(path.join(directory, 'data'));
    const manifest = JSON.parse(await fs.readFile(path.join(root, 'tools/plugin-starter/scene-notes/manifest.json'), 'utf8'));
    await build({ configFile: false, root, logLevel: 'warn', plugins: [react()], define: { 'process.env.NODE_ENV': '"production"' },
      resolve: { alias: [
        { find: '@nexustavern/plugin-sdk/ui.css', replacement: path.join(root, 'tools/plugin-sdk/ui.css') },
        { find: '@nexustavern/plugin-sdk/ui', replacement: path.join(root, 'tools/plugin-sdk/ui.jsx') },
        { find: '@nexustavern/plugin-sdk', replacement: path.join(root, 'tools/plugin-sdk/index.js') },
        { find: '@ui', replacement: path.join(root, 'src/ui') },
      ] },
      build: { outDir: path.join(directory, 'bundle'), emptyOutDir: true, sourcemap: false, minify: true,
        lib: { entry: path.join(root, 'tools/plugin-starter/scene-notes/src/index.jsx'), formats: ['es'], fileName: () => 'plugin.js', cssFileName: 'plugin' },
        rollupOptions: { output: { inlineDynamicImports: true } } } });
    const pack = { manifest, source: await fs.readFile(path.join(directory, 'bundle/plugin.js'), 'utf8'),
      css: await fs.readFile(path.join(directory, 'bundle/plugin.css'), 'utf8') };
    return {
      async middleware(request, response, next) {
        const pathname = new URL(request.url, 'http://127.0.0.1').pathname;
        if (!pathname.startsWith('/fixture/')) { next(); return; }
        response.setHeader('content-type', 'application/json'); response.setHeader('Cache-Control', 'no-store');
        const send = (status, data) => { response.statusCode = status; response.end(JSON.stringify(data)); };
        if (request.headers.host !== '127.0.0.1:4317' || request.headers.origin && request.headers.origin !== 'http://127.0.0.1:4317') {
          send(403, { code: 'PLUGIN_PERMISSION_DENIED' }); return;
        }
        try {
          if (pathname === '/fixture/package' && request.method === 'GET') send(200, pack);
          else if (pathname === '/fixture/version' && request.method === 'GET') response.end('1');
          else if (pathname === '/fixture/storage' && request.method === 'POST' && request.headers.origin === 'http://127.0.0.1:4317') {
            let body = ''; for await (const chunk of request) { body += chunk; if (Buffer.byteLength(body) > 16 * 1024) throw new Error(); }
            const value = JSON.parse(body);
            if (value.id !== manifest.id) { send(403, { code: 'PLUGIN_PERMISSION_DENIED' }); return; }
            if (value.operation === 'read') send(200, await storage.read(value.id, value.key));
            else if (value.operation === 'write') send(200, await storage.write(value.id, value.key, value.value, value.revision));
            else send(400, { code: 'PLUGIN_STORAGE_REQUEST_INVALID' });
          } else send(404, { code: 'NOT_FOUND' });
        } catch (error) { send(error.status ?? 400, { code: error.code ?? 'PLUGIN_DEV_FAILED' }); }
      },
      close: () => fs.rm(directory, { recursive: true, force: true }),
    };
  } catch (error) {
    await fs.rm(directory, { recursive: true, force: true });
    throw error;
  } finally {
    // Vite build defaults NODE_ENV to production; the following dev fixture must not inherit it.
    if (previousNodeEnv === undefined) delete process.env.NODE_ENV;
    else process.env.NODE_ENV = previousNodeEnv;
  }
}
