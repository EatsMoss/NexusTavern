import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { createRequire } from 'node:module';
import * as sdk from '../tools/plugin-sdk/index.js';
import { checkDocumentPlugin } from '../tools/plugin-sdk/dev/validate.js';
import { validatePluginManifest } from '../src/core/plugins/manifest.js';
import { getPluginCapabilityCatalog } from '../src/core/plugins/capabilities.js';

const sourceRoot = new URL('../tools/plugin-starter/scene-notes/', import.meta.url);
async function packageFixture(t, source = 'export function activate() {}', css = '') {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nexustavern-sdk-test-'));
  t.after(() => fs.rm(directory, { recursive: true, force: true }));
  await fs.mkdir(path.join(directory, 'dist'));
  await fs.copyFile(new URL('manifest.json', sourceRoot), path.join(directory, 'manifest.json'));
  await fs.writeFile(path.join(directory, 'dist/plugin.js'), source); await fs.writeFile(path.join(directory, 'dist/plugin.css'), css);
  return directory;
}
test('SDK uses authoritative pure contracts and exposes no host/grant/HTTP authority', () => {
  assert.equal(sdk.validatePluginManifest, validatePluginManifest); assert.equal(sdk.getPluginCapabilityCatalog, getPluginCapabilityCatalog);
  for (const key of ['createPluginHost', 'setGrants', 'register', 'apiFetchJson', 'createPluginRpcClient', 'createDocumentPluginHost']) {
    assert.equal(Object.hasOwn(sdk, key), false);
  }
  const activate = () => {}; assert.equal(sdk.definePlugin(activate), activate); assert.throws(() => sdk.definePlugin(null));
});

test('four copy/paste recipes are complete compilable entries using documented APIs', async () => {
  const guide = await fs.readFile(new URL('../tools/plugin-sdk/AI_AUTHORING_GUIDE.md', import.meta.url), 'utf8');
  const require = createRequire(import.meta.url);
  const { transform } = require('esbuild');
  const recipes = [...guide.matchAll(/```js\r?\n([\s\S]*?)\r?\n```/g)].map((match) => match[1]);
  assert.equal(recipes.length, 4);
  for (const source of recipes) {
    assert.match(source, /export async function activate\(api/);
    assert.ok(source.split('\n').length >= 25 && source.split('\n').length <= 40);
    await transform(source, { loader: 'js', format: 'esm' });
  }
  assert.match(recipes[0], /sceneUpdate/); assert.match(recipes[0], /openModal/);
  assert.match(recipes[1], /chat.onMessage/); assert.match(recipes[1], /mode: 'append'/);
  assert.match(recipes[2], /data-plugin-action/); assert.match(recipes[2], /linear-gradient/);
  assert.match(recipes[3], /chat.overlay/); assert.match(recipes[3], /setOverlayInteractive\(true\)/);
});

test('dev validator projects the validated independent handler and runtime without evaluating either entry', async (t) => {
  const directory = await packageFixture(t);
  const manifest = JSON.parse(await fs.readFile(path.join(directory, 'manifest.json'), 'utf8'));
  manifest.runtime = 'document'; manifest.handler = 'dist/handler.js'; manifest.dataVersion = 1;
  await fs.writeFile(path.join(directory, 'manifest.json'), JSON.stringify(manifest));
  await fs.writeFile(path.join(directory, 'dist/handler.js'), 'throw new Error("HANDLER_MUST_NOT_EXECUTE"); export function activate() {}');
  const result = await checkDocumentPlugin(directory);
  assert.equal(result.ok, true); assert.equal(result.runtime, 'document');
  assert.equal(result.handler, 'dist/handler.js'); assert.match(result.handlerSource, /HANDLER_MUST_NOT_EXECUTE/);
  assert.equal(result.execution, 'not-performed');
});
test('starter metadata and imports consume only supported independent SDK entries', async () => {
  const pack = JSON.parse(await fs.readFile(new URL('package.json', sourceRoot), 'utf8'));
  assert.deepEqual(Object.keys(pack.scripts).sort(), ['build', 'dev', 'preview', 'test', 'validate', 'zip']);
  assert.equal(pack.engines.node, '^24.24.0'); assert.equal(pack.dependencies.react, '19.3.1');
  const manifest = validatePluginManifest(JSON.parse(await fs.readFile(new URL('manifest.json', sourceRoot), 'utf8')));
  assert.deepEqual(manifest.permissions.optional, []);
  assert.deepEqual(manifest.permissions.required, ['ui.panel', 'storage.read', 'storage.write']);
  const source = await fs.readFile(new URL('src/index.jsx', sourceRoot), 'utf8');
  assert.doesNotMatch(source, /@(?:app|features|core|ui)\b|\.\.\/.*src\//);
  assert.match(source, /@nexustavern\/plugin-sdk\/ui\.css/);
});
test('validator checks ESM without executing side effects or granting permissions', async (t) => {
  const directory = await packageFixture(t, 'throw new Error("PRIVATE_SOURCE_NEVER_EXECUTED"); export function activate() {}');
  const result = await checkDocumentPlugin(directory);
  assert.equal(result.ok, true); assert.equal(result.execution, 'not-performed');
  assert.equal(result.manifest.id, 'example.scene-notes');
});
test('AI repair cycle validates missing activate, syntax and dependency errors with safe codes', async (t) => {
  const directory = await packageFixture(t, 'export const something = 1;');
  assert.equal((await checkDocumentPlugin(directory)).code, 'PLUGIN_DEV_ACTIVATE_MISSING');
  await fs.writeFile(path.join(directory, 'dist/plugin.js'), 'export function activate( {');
  const syntax = await checkDocumentPlugin(directory); assert.equal(syntax.code, 'PLUGIN_DEV_SOURCE_SYNTAX');
  assert.doesNotMatch(JSON.stringify(syntax), /SyntaxError|dist[\\/]plugin|stack/);
  await fs.writeFile(path.join(directory, 'dist/plugin.js'), 'import React from "react"; export function activate() {}');
  assert.equal((await checkDocumentPlugin(directory)).code, 'PLUGIN_DEV_NOT_SELF_CONTAINED');
  await fs.writeFile(path.join(directory, 'dist/plugin.js'), 'export async function activate() { await import("https://example.invalid/plugin.js") }');
  assert.equal((await checkDocumentPlugin(directory)).code, 'PLUGIN_DEV_NOT_SELF_CONTAINED');
  await fs.writeFile(path.join(directory, 'dist/plugin.js'), 'export function activate() {}');
  assert.equal((await checkDocumentPlugin(directory)).ok, true);
  await fs.writeFile(path.join(directory, 'dist/plugin.js'), '// export function activate() {}\nexport const other = "export function activate() {}";');
  assert.equal((await checkDocumentPlugin(directory)).code, 'PLUGIN_DEV_ACTIVATE_MISSING');
  await fs.writeFile(path.join(directory, 'dist/plugin.js'), 'const start = () => {}; export { start as activate };');
  assert.equal((await checkDocumentPlugin(directory)).ok, true);
});
test('validator fails closed on corrupt manifest, oversized assets and unsafe paths', async (t) => {
  const directory = await packageFixture(t);
  await fs.writeFile(path.join(directory, 'dist/plugin.css'), 'x'.repeat(32 * 1024 * 1024 + 1));
  assert.equal((await checkDocumentPlugin(directory)).code, 'PLUGIN_DOCUMENT_SOURCE_INVALID');
  await fs.writeFile(path.join(directory, 'manifest.json'), '{private_invalid');
  const result = await checkDocumentPlugin(directory); assert.equal(result.code, 'PLUGIN_MANIFEST_INVALID');
  assert.doesNotMatch(JSON.stringify(result), /private_invalid/);
});
test('SDK declarations and documented UI export subset agree with implementation', async () => {
  const ui = await fs.readFile(new URL('../tools/plugin-sdk/ui.jsx', import.meta.url), 'utf8');
  const types = await fs.readFile(new URL('../tools/plugin-sdk/types/ui.d.ts', import.meta.url), 'utf8');
  for (const name of ['Button', 'Input', 'Textarea', 'Switch', 'Badge', 'Checkbox', 'PluginModelPicker', 'mountPluginPanel', 'usePluginTheme']) {
    assert(ui.includes(name)); assert(types.includes(name));
  }
  assert.doesNotMatch(types, /Record<string, unknown>/);
  const mainTypes = await fs.readFile(new URL('../tools/plugin-sdk/types/index.d.ts', import.meta.url), 'utf8');
  for (const name of Object.keys(sdk)) assert.match(mainTypes, new RegExp('\\b' + name + '\\b'));
});

test('SDK contracts keep trusted text separate from permissioned ZIP prompt and tool APIs', async () => {
  const types = await fs.readFile(new URL('../tools/plugin-sdk/types/index.d.ts', import.meta.url), 'utf8');
  const isolated = types.slice(types.indexOf('export interface PluginApi {'), types.indexOf('/** PL5'));
  assert.doesNotMatch(isolated, /^ {2}text:/m);
  assert.match(isolated, /^ {2}prompt:/m); assert.match(isolated, /^ {2}tools:/m);
  for (const name of ['PluginTextStage', 'PluginContributionContext', 'PositionedPluginPromptContribution',
    'PluginToolObjectSchema', 'PluginToolOptions', 'TrustedPluginContributionApi']) assert.match(types, new RegExp('\\b' + name + '\\b'));
  for (const name of ['createPluginContributionHost', 'createPluginHost', 'setGrants', 'register']) assert.equal(Object.hasOwn(sdk, name), false);
});

test('PL6 SDK contracts share fixed operations but export no server execution or owner approval authority', async () => {
  const types = await fs.readFile(new URL('../tools/plugin-sdk/types/index.d.ts', import.meta.url), 'utf8');
  const isolated = types.slice(types.indexOf('export interface PluginApi {'), types.indexOf('/** PL5'));
  assert.match(isolated, /integrations:/);
  assert.doesNotMatch(isolated, /approveSideEffect|approveConnection/);
  for (const operation of Object.keys(sdk.PLUGIN_INTEGRATION_OPERATIONS)) assert(types.includes(`'${operation}'`));
  for (const key of ['createPluginIntegrationRuntime', 'createPluginIntegrationConnections', 'approveConnection',
    'approveSideEffect', 'readRawSecretsServerOnly']) assert.equal(Object.hasOwn(sdk, key), false);
});
