import fs from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { build } from 'vite';
import { collectBuildProfile } from './buildProfile.js';

const root = fileURLToPath(new URL('../../', import.meta.url));
const args = process.argv.slice(2);
const option = (name, fallback) => args.includes(name) ? args[args.indexOf(name) + 1] : fallback;
const reportFile = path.resolve(option('--out', path.join(root, 'test-results/workspace-build.json')));
const dist = path.resolve(option('--dist', path.join(root, 'dist')));
let report;
const plugin = { name: 'workspace-build-profile', enforce: 'post', generateBundle(_options, bundle) {
  report = collectBuildProfile(bundle, root);
} };
await build({ root, plugins: [plugin], build: { outDir: dist } });
await fs.mkdir(path.dirname(reportFile), { recursive: true });
await fs.writeFile(reportFile, JSON.stringify({ node: process.version,
  compression: 'Offline per-resource gzip/Brotli sizes, not a claim of HTTP compression.', ...report }, null, 2));
console.log(JSON.stringify({ status: 0, reportFile, initialSizes: report.initialSizes,
  initialJs: report.initialJs.length, initialCss: report.initialCss.length }));