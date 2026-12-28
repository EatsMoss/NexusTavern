import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import react from '@vitejs/plugin-react';

const directory = path.dirname(fileURLToPath(import.meta.url));
const root = path.resolve(directory, '../..');
const dist = path.join(directory, 'dist');
await fs.mkdir(dist, { recursive: true });
await build({ configFile: false, root, logLevel: 'warn', plugins: [react()], publicDir: false, define: { 'process.env.NODE_ENV': '"production"' },
  resolve: { alias: { '@ui': path.join(root, 'src/ui'), '@core': path.join(root, 'src/core') } },
  build: { outDir: dist, emptyOutDir: true, sourcemap: false, minify: true,
    lib: { entry: path.join(directory, 'ui.jsx'), formats: ['es'], fileName: () => 'ui.js', cssFileName: 'ui' },
    rollupOptions: { external: (id) => /^(?:react|react-dom)(?:\/|$)/.test(id) } } });
const entry = await fs.readFile(path.join(directory, 'index.js'), 'utf8');
const copied = new Set();
async function copyModule(relative) {
  if (copied.has(relative)) return;
  copied.add(relative);
  const source = await fs.readFile(path.join(root, 'src', relative), 'utf8');
  const target = path.join(dist, relative);
  await fs.mkdir(path.dirname(target), { recursive: true }); await fs.writeFile(target, source);
  for (const match of source.matchAll(/(?:from\s*|import\s*)['"]([^'"]+)['"]/g)) {
    if (!match[1].startsWith('.')) throw new Error('SDK contracts must have local pure imports.');
    await copyModule(path.posix.normalize(path.posix.join(path.posix.dirname(relative), match[1])));
  }
}
for (const match of entry.matchAll(/from ['"]\.\.\/\.\.\/src\/([^'"]+)['"]/g)) await copyModule(match[1]);
await fs.writeFile(path.join(dist, 'index.js'), entry.replaceAll('../../src/', './'));
await build({ configFile: false, root, logLevel: 'warn', plugins: [react()], publicDir: false, define: { 'process.env.NODE_ENV': '"production"' },
  build: { outDir: dist, emptyOutDir: false, sourcemap: false, minify: true,
    lib: { entry: path.join(directory, 'dev/bootstrap.jsx'), formats: ['es'], fileName: () => 'fixture.js', cssFileName: 'fixture' } } });
await build({ configFile: false, root, logLevel: 'warn', publicDir: false,
  build: { outDir: dist, emptyOutDir: false, sourcemap: false, minify: false,
    lib: { entry: path.join(directory, 'dev/runtime.js'), formats: ['es'], fileName: () => 'devTools.js' },
    rollupOptions: { external: (id) => id.startsWith('node:') || id === 'write-file-atomic', output: { inlineDynamicImports: true } } } });
const starter = path.join(directory, '../plugin-starter/scene-notes');
const template = path.join(dist, 'template');
await fs.mkdir(template, { recursive: true });
for (const file of ['manifest.json', 'README.md', 'src/index.jsx', 'src/model.js', 'src/scene.css', 'tests/model.test.js']) {
  await fs.cp(path.join(starter, file), path.join(template, file));
}
const config = JSON.parse(await fs.readFile(path.join(starter, 'package.json'), 'utf8'));
config.dependencies['@nexustavern/plugin-sdk'] = 'file:./sdk.tgz';
await fs.writeFile(path.join(template, 'package.json'), JSON.stringify(config, null, 2) + '\n');
console.log(JSON.stringify({ ok: true, code: 'PLUGIN_SDK_BUILT', contracts: copied.size }));
