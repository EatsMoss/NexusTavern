import { createServer } from 'vite';
import { fileURLToPath } from 'node:url';
import config from '../../vite.config.js';

// Frontend-only fixture: no backend, owner data, browser-open side effect, or API provider.
const root = fileURLToPath(new URL('../../', import.meta.url));
const fixturePlugin = { name: 'isolated-browser-fixture', configureServer(server) {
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
const server = await createServer({ ...config, configFile: false, root, logLevel: 'warn',
  plugins: [...config.plugins, fixturePlugin], server: { ...config.server,
    host: '127.0.0.1', port: 4317, strictPort: true, open: false, proxy: {},
  } });
await server.listen();
for (const signal of ['SIGINT', 'SIGTERM']) process.once(signal, () => { void server.close().then(() => process.exit()); });