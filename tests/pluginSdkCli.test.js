import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { createRequire } from 'node:module';
import { fileURLToPath } from 'node:url';
import test from 'node:test';
import { readPluginPackageZip, validatePluginPackage } from '../server/services/pluginPackageArchive.js';
import { packageManifest } from './pluginPackageHelpers.js';

const root = fileURLToPath(new URL('../', import.meta.url));
test('SDK CLI builds JS/TS entries independently, replaces only validated plugin.zip and preserves release on failure', async (t) => {
  const built = spawnSync(process.execPath, ['tools/plugin-sdk/build.js'], { cwd: root, encoding: 'utf8', timeout: 30_000 });
  assert.equal(built.status, 0, built.stderr);
  const project = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-sdk-cli-'));
  t.after(() => fs.rmSync(project, { recursive: true, force: true }));
  fs.mkdirSync(path.join(project, 'src'));
  fs.symlinkSync(path.join(root, 'node_modules'), path.join(project, 'node_modules'), process.platform === 'win32' ? 'junction' : 'dir');
  fs.writeFileSync(path.join(project, 'package.json'), '{"type":"module"}');
  fs.writeFileSync(path.join(project, 'manifest.json'), JSON.stringify(packageManifest({ runtime: 'document',
    entry: { client: 'dist/plugin.js' }, handler: 'dist/handler.js', dataVersion: 1 })));
  const canary = path.join(project, 'must-not-execute');
  fs.writeFileSync(path.join(project, 'src/index.ts'), 'import { value } from "./shared"; export function activate() { return value; }');
  fs.writeFileSync(path.join(project, 'src/shared.ts'), 'export const value: string = "Shared value";');
  fs.writeFileSync(path.join(project, 'src/handler.js'), `throw new Error(${JSON.stringify(canary)}); export function activate() {}`);
  const run = (command) => spawnSync(process.execPath, [path.join(root, 'tools/plugin-sdk/cli.js'), command], { cwd: project, encoding: 'utf8', timeout: 30_000 });
  let result = run('zip'); assert.equal(result.status, 0, result.stdout + result.stderr);
  const output = path.join(project, 'plugin.zip'); const original = fs.readFileSync(output);
  const files = readPluginPackageZip(original); assert.ok(files.has('dist/plugin.js')); assert.ok(files.has('dist/handler.js'));
  assert.equal(files.has('bookbound-package.json'), false); assert.equal(fs.existsSync(canary), false);
  assert.match((await validatePluginPackage(original)).handlerSource, /must-not-execute/);
  fs.writeFileSync(path.join(project, 'src/shared.ts'), 'export const value: string = "Changed value";');
  result = run('zip'); assert.equal(result.status, 0, result.stdout + result.stderr);
  const changed = fs.readFileSync(output); assert.notDeepEqual(changed, original);
  result = run('validate'); assert.equal(result.status, 0, result.stdout + result.stderr);
  fs.writeFileSync(path.join(project, 'src/handler.js'), 'export const missingActivate = true;');
  result = run('zip'); assert.equal(result.status, 1); assert.deepEqual(fs.readFileSync(output), changed);
  fs.writeFileSync(path.join(project, 'src/handler.js'), 'export function activate() {}');
  fs.writeFileSync(path.join(project, 'src/index.ts'), 'import value from "./missing-file"; export function activate() { return value; }');
  result = run('build'); assert.equal(result.status, 1);
  const diagnostic = JSON.parse(result.stdout.trim().split('\n').at(-1));
  assert.equal(diagnostic.code, 'PLUGIN_IMPORT_UNRESOLVED');
  assert.match(diagnostic.file, /index\.ts/); assert.match(diagnostic.hint, /install|import/);
  fs.writeFileSync(path.join(project, 'src/index.ts'), 'export function activate() {}');
  const manifest = JSON.parse(fs.readFileSync(path.join(project, 'manifest.json'), 'utf8'));
  manifest.permissions.required = ['chat.read']; fs.writeFileSync(path.join(project, 'manifest.json'), JSON.stringify(manifest));
  result = run('validate'); assert.equal(result.status, 1);
  assert.equal(JSON.parse(result.stdout.trim()).field, 'permissions.required[0]');
  manifest.permissions.required = []; fs.writeFileSync(path.join(project, 'manifest.json'), JSON.stringify(manifest));
  fs.renameSync(output, path.join(project, 'saved.zip')); fs.mkdirSync(output);
  result = run('zip'); assert.equal(result.status, 1); assert.equal(fs.statSync(output).isDirectory(), true);
  assert.deepEqual(fs.readFileSync(path.join(project, 'saved.zip')), changed);
});

test('packed SDK creates a self-contained full template that tests, builds, validates and ships both entries', async (t) => {
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'bb-sdk-full-'));
  t.after(() => fs.rmSync(workspace, { recursive: true, force: true }));
  const cli = path.join(root, 'tools/plugin-sdk/cli.js');
  const npm = path.join(path.dirname(createRequire(import.meta.url).resolve('npm/package.json', { paths: [path.dirname(process.execPath)] })), 'bin/npm-cli.js');
  const pack = spawnSync(process.execPath, [npm, 'pack', path.join(root, 'tools/plugin-sdk'), '--ignore-scripts', '--json'],
    { cwd: workspace, encoding: 'utf8', timeout: 30_000 });
  assert.equal(pack.status, 0, pack.stdout + pack.stderr);
  const info = JSON.parse(pack.stdout)[0];
  for (const file of ['LLMS.txt', 'AI_AUTHORING_GUIDE.md', 'dist/template-full/src/handler.js']) assert.ok(info.files.some((entry) => entry.path === file));
  // No versioned archive is present in the working directory used by create.
  fs.unlinkSync(path.join(workspace, info.filename));
  const created = spawnSync(process.execPath, [cli, 'create', 'full', '--template', 'full'], { cwd: workspace, encoding: 'utf8', timeout: 30_000 });
  assert.equal(created.status, 0, created.stdout + created.stderr);
  const project = path.join(workspace, 'full');
  assert.ok(fs.existsSync(path.join(project, 'sdk/dist/index.js')));
  const config = JSON.parse(fs.readFileSync(path.join(project, 'package.json'), 'utf8'));
  assert.equal(config.dependencies['@nexustavern/plugin-sdk'], 'file:./sdk');
  const initialized = spawnSync(process.execPath, [cli, 'init', 'notes'], { cwd: workspace, encoding: 'utf8', timeout: 30_000 });
  assert.equal(initialized.status, 0, initialized.stdout + initialized.stderr);
  assert.ok(fs.existsSync(path.join(workspace, 'notes/sdk/types/index.d.ts')));
  const existing = spawnSync(process.execPath, [cli, 'create', 'full'], { cwd: workspace, encoding: 'utf8', timeout: 30_000 });
  assert.equal(existing.status, 1); assert.equal(JSON.parse(existing.stdout).code, 'PLUGIN_CREATE_FAILED');
  assert.deepEqual(JSON.parse(fs.readFileSync(path.join(project, 'package.json'), 'utf8')), config);
  const modules = path.join(project, 'node_modules'); fs.mkdirSync(modules);
  // Resolve the built SDK exactly as an installed package, without a network npm install.
  fs.mkdirSync(path.join(modules, '@nexustavern'));
  const link = (target, source) => fs.symlinkSync(source, target, process.platform === 'win32' ? 'junction' : 'dir');
  link(path.join(modules, '@nexustavern/plugin-sdk'), path.join(project, 'sdk'));
  for (const name of ['vite', 'react', 'react-dom']) link(path.join(modules, name), path.join(root, 'node_modules', name));
  const run = (args) => spawnSync(process.execPath, args, { cwd: project, encoding: 'utf8', timeout: 30_000 });
  let result = run(['--test', 'tests/model.test.js']); assert.equal(result.status, 0, result.stdout + result.stderr);
  for (const command of ['build', 'validate', 'zip']) { result = run([cli, command]); assert.equal(result.status, 0, result.stdout + result.stderr); }
  const packaged = await validatePluginPackage(fs.readFileSync(path.join(project, 'plugin.zip')));
  assert.equal(packaged.descriptor.runtime, 'document'); assert.match(packaged.handlerSource, /save-note/);
  assert.ok(readPluginPackageZip(fs.readFileSync(path.join(project, 'plugin.zip'))).has('dist/handler.js'));
});