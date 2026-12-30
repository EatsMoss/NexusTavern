import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs/promises';
import { assertPluginApiCompatible, isPluginApiCompatible, PLUGIN_API_VERSION } from '../src/core/plugins/apiVersion.js';
import { getPluginCapabilityCatalog, PLUGIN_CAPABILITY_IDS } from '../src/core/plugins/capabilities.js';
import { PluginContractError } from '../src/core/plugins/errors.js';
import { parsePluginManifest, validatePluginManifest } from '../src/core/plugins/manifest.js';
import { getPluginManifestSchema, PLUGIN_MANIFEST_MAX_BYTES,
  PLUGIN_MANIFEST_SCHEMA, PLUGIN_MANIFEST_VERSION } from '../src/core/plugins/manifestSchema.js';

const makeManifest = (patch = {}) => ({ manifestVersion: 1, id: 'example.scene-notes', name: 'Scene Notes',
  version: '1.0.0', api: { major: 1, minMinor: 0 }, entry: { client: 'dist/index.js' },
  permissions: { required: ['context.chat.read', 'storage.read', 'storage.write', 'ui.panel'], optional: [] }, ...patch });
const rejects = (raw, field = 'manifest', code = 'PLUGIN_MANIFEST_INVALID') => {
  assert.throws(() => validatePluginManifest(raw), (error) => error instanceof PluginContractError
    && error.code === code && error.field === field);
};

test('plugin manifests validate without mutation or granting permissions', () => {
  const raw = makeManifest({ description: 'Private notes for the selected scene.', author: 'Example', license: 'MIT' });
  const before = structuredClone(raw);
  const manifest = validatePluginManifest(raw);
  assert.deepEqual(manifest, before);
  manifest.permissions.required.length = 0;
  manifest.api.major = 99;
  manifest.entry.client = 'other.js';
  assert.deepEqual(raw, before);
  assert.equal(Object.hasOwn(manifest, 'grants'), false);
  assert.equal(Object.hasOwn(manifest, 'trusted'), false);
  const withoutOptional = makeManifest({ permissions: { required: [] } });
  assert.deepEqual(validatePluginManifest(withoutOptional).permissions, { required: [], optional: [] });
  assert.deepEqual(withoutOptional.permissions, { required: [] });
  assert.deepEqual(parsePluginManifest(JSON.stringify(raw)), before);
  assert.deepEqual(validatePluginManifest(Object.assign(Object.create(null), raw)), before);
});

test('plugin manifest schema and capability catalogs are detached and share permission IDs', () => {
  const schema = getPluginManifestSchema();
  assert.equal(schema.properties.manifestVersion.const, PLUGIN_MANIFEST_VERSION);
  assert.deepEqual(schema.properties.permissions.properties.required.items.enum, PLUGIN_CAPABILITY_IDS);
  schema.properties.permissions.properties.required.items.enum.length = 0;
  schema.properties.entry.properties.client.pattern = '.*';
  assert.equal(getPluginManifestSchema().properties.permissions.properties.required.items.enum.length, PLUGIN_CAPABILITY_IDS.length);
  assert.equal(Object.isFrozen(PLUGIN_MANIFEST_SCHEMA.properties.entry.properties.client), true);
  const catalog = getPluginCapabilityCatalog();
  assert.deepEqual(catalog.map(({ id }) => id), PLUGIN_CAPABILITY_IDS);
  assert.ok(catalog.every(({ status }) => status === 'experimental'));
  catalog[0].id = 'secrets.read';
  assert.equal(getPluginCapabilityCatalog()[0].id, 'context.chat.read');
  assert.equal(Object.isFrozen(PLUGIN_API_VERSION), true);
});

test('plugin API compatibility has explicit major and minimum minor without coercion', () => {
  assert.equal(isPluginApiCompatible({ major: 1, minMinor: 0 }), true);
  assert.equal(isPluginApiCompatible({ major: 1, minMinor: 1 }), false);
  assert.equal(isPluginApiCompatible({ major: 1, minMinor: 1 }, { major: 1, minor: 2 }), true);
  assert.equal(isPluginApiCompatible({ major: 2, minMinor: 0 }, { major: 1, minor: 9 }), false);
  for (const requirement of [null, [], {}, { major: '1', minMinor: 0 }, { major: 0, minMinor: 0 },
    { major: 1, minMinor: -1 }, { major: 1, minMinor: 0.1 }, { major: 1, minMinor: Infinity },
    { major: 1, minMinor: Number.MAX_SAFE_INTEGER + 1 }, { major: 1, minMinor: 0, range: '*' }]) {
    assert.equal(isPluginApiCompatible(requirement), false);
    assert.throws(() => assertPluginApiCompatible(requirement), { code: 'PLUGIN_MANIFEST_INVALID', field: 'api' });
  }
  for (const host of [null, {}, { major: 1, minor: '0' }, { major: 1, minor: 0, extra: true }]) {
    assert.equal(isPluginApiCompatible({ major: 1, minMinor: 0 }, host), false);
    assert.throws(() => assertPluginApiCompatible({ major: 1, minMinor: 0 }, host), { field: 'hostApi' });
  }
  assert.throws(() => validatePluginManifest(makeManifest({ api: { major: 1, minMinor: 2 } })),
    { code: 'PLUGIN_API_INCOMPATIBLE', status: 409, field: 'api' });
});

test('plugin manifests fail closed on missing, unknown and self-authorized fields', () => {
  for (const raw of [undefined, null, [], true, 'manifest', new Date()]) rejects(raw);
  for (const field of PLUGIN_MANIFEST_SCHEMA.required) {
    const raw = makeManifest(); delete raw[field]; rejects(raw);
  }
  for (const field of ['trusted', 'server', 'grants', 'network', 'dependencies', 'settingsSchema']) {
    rejects(makeManifest({ [field]: true }));
  }
  rejects(makeManifest({ runtime: true }), 'runtime');
  for (const version of [0, 2, 99]) rejects(makeManifest({ manifestVersion: version }), 'manifestVersion',
    'PLUGIN_MANIFEST_VERSION_UNSUPPORTED');
  for (const version of ['1', null, 1.5]) rejects(makeManifest({ manifestVersion: version }), 'manifestVersion');
  rejects(makeManifest({ entry: { client: 'index.js', server: 'server.js' } }), 'entry');
  rejects(makeManifest({ api: { major: 1, minMinor: 0, range: '*' } }), 'api');
  rejects(makeManifest({ permissions: { required: [], grants: [] } }), 'permissions');
});

test('plugin IDs and metadata are bounded, portable and never normalized into another identity', () => {
  for (const id of ['plain', 'Example.notes', 'example..notes', 'example.notes/', 'example.notes ',
    '../example.notes', 'example.notes\n', 'example.con', 'example.aux', 'example.com1', 'example.constructor',
    'example.prototype', `example.${'a'.repeat(128)}`]) rejects(makeManifest({ id }), 'id');
  for (const id of ['example.scene-notes', 'com.example.notes2', 'a.b']) assert.equal(validatePluginManifest(makeManifest({ id })).id, id);
  for (const field of ['name', 'description', 'author', 'license']) {
    for (const value of [null, false, 1, '', '   ', ' padded', 'padded ', 'private\nvalue', 'private\x00value',
      'x'.repeat(PLUGIN_MANIFEST_SCHEMA.properties[field].maxLength + 1)]) rejects(makeManifest({ [field]: value }), field);
  }
  assert.equal(validatePluginManifest(makeManifest({ name: 'Заметки к сцене' })).name, 'Заметки к сцене');
  assert.equal(validatePluginManifest(makeManifest({ name: '🌲'.repeat(120) })).name.length, 240);
  rejects(makeManifest({ name: '🌲'.repeat(121) }), 'name');
});

test('plugin versions accept SemVer and reject ambiguous or unbounded numeric parts', () => {
  for (const version of ['0.0.0', '1.2.3', '1.0.0-beta.1', '1.0.0-0', '1.0.0+build.001', '1.0.0-beta+build']) {
    assert.equal(validatePluginManifest(makeManifest({ version })).version, version);
  }
  for (const version of ['1', '1.0', '^1.0.0', 'v1.0.0', '01.0.0', '1.0.0-01', '1.0.0-beta.01',
    '1.0.0-', '1.0.0+build..x', '1.0.0 ', '1.0.0\n', '9007199254740992.0.0', 'x'.repeat(129)]) rejects(makeManifest({ version }), 'version');
});

test('plugin client entry is a package-relative ESM path, never a URL or host path', () => {
  for (const client of ['index.js', 'dist/plugin.mjs', 'assets/Panel-1/index.js']) {
    assert.equal(validatePluginManifest(makeManifest({ entry: { client } })).entry.client, client);
  }
  for (const client of ['', '/index.js', './index.js', '../index.js', 'dist/../index.js', 'dist//index.js',
    'dist\\index.js', 'C:/index.js', 'https://example.test/index.js', 'data:text/javascript,x',
    'index.js?key=secret', 'index.js#fragment', 'dist/%2e%2e/index.js', 'dist/CON.js', 'aux/index.js',
    'dist./index.js', 'dist/index.js.', 'dist/index.jsx', 'dist/index.cjs', 'dist/index.js\x00', 'dist/index.js\n',
    `${'x'.repeat(240)}.js`]) rejects(makeManifest({ entry: { client } }), 'entry.client');
});

test('plugin permissions are explicit, unique known requests with disjoint optional and required lists', () => {
  for (const required of [null, 'storage.read', ['secrets.read'], ['storage.read', 'storage.read'],
    ['context.chat.read', 'storage.read', 'storage.write', 'ui.panel', 'ui.panel'], [true]]) {
    rejects(makeManifest({ permissions: { required } }), 'permissions.required');
  }
  for (const optional of [null, {}, ['network.fetch'], ['ui.panel', 'ui.panel']]) {
    rejects(makeManifest({ permissions: { required: [], optional } }), 'permissions.optional');
  }
  rejects(makeManifest({ permissions: { required: ['storage.read'], optional: ['storage.read'] } }), 'permissions');
  assert.deepEqual(validatePluginManifest(makeManifest({ permissions: { required: ['storage.write'], optional: ['storage.read'] } })).permissions,
    { required: ['storage.write'], optional: ['storage.read'] });
});

test('manifest validation rejects getters, symbols, inherited fields and malformed arrays without invoking code', () => {
  let calls = 0;
  const raw = makeManifest();
  Object.defineProperty(raw, 'name', { get() { calls += 1; throw new Error('secret'); }, enumerable: true });
  rejects(raw);
  const permissions = makeManifest();
  Object.defineProperty(permissions.permissions, 'required', { get() { calls += 1; return []; }, enumerable: true });
  rejects(permissions, 'permissions');
  const requirement = { major: 1, get minMinor() { calls += 1; return 0; } };
  assert.equal(isPluginApiCompatible(requirement), false);
  assert.equal(calls, 0);
  rejects(makeManifest({ [Symbol('private')]: true }));
  rejects(Object.assign(Object.create({ trusted: true }), makeManifest()));
  const hidden = makeManifest(); Object.defineProperty(hidden, 'private', { value: true }); rejects(hidden);
  rejects(JSON.parse(JSON.stringify(makeManifest()).replace('"name":', '"__proto__":{"trusted":true},"name":')));
  for (const required of [Array(1), Object.assign([], { private: true }), Object.assign([], { [Symbol('private')]: true })]) {
    rejects(makeManifest({ permissions: { required } }), 'permissions.required');
  }
  const arrayGetter = ['storage.read'];
  Object.defineProperty(arrayGetter, '0', { get() { calls += 1; return 'storage.read'; }, enumerable: true });
  rejects(makeManifest({ permissions: { required: arrayGetter } }), 'permissions.required');
  const inheritedIterator = ['storage.read'];
  Object.setPrototypeOf(inheritedIterator, { [Symbol.iterator]() { calls += 1; throw new Error('secret'); } });
  rejects(makeManifest({ permissions: { required: inheritedIterator } }), 'permissions.required');
  assert.equal(calls, 0);
  assert.equal({}.trusted, undefined);
});

test('JSON manifest parsing bounds UTF-8 input and never leaks parser contents or credentials', () => {
  const secret = 'private-credential-canary';
  for (const text of [null, {}, '{', `{"secret":"${secret}"`, 'x'.repeat(PLUGIN_MANIFEST_MAX_BYTES + 1),
    '🌲'.repeat(PLUGIN_MANIFEST_MAX_BYTES / 4 + 1)]) {
    assert.throws(() => parsePluginManifest(text), (error) => error.code === 'PLUGIN_MANIFEST_INVALID'
      && !error.message.includes(secret) && !JSON.stringify(error).includes(secret));
  }
  const json = JSON.stringify(makeManifest());
  assert.equal(parsePluginManifest(json.padEnd(PLUGIN_MANIFEST_MAX_BYTES, ' ')).id, 'example.scene-notes');
  assert.throws(() => parsePluginManifest(json.padEnd(PLUGIN_MANIFEST_MAX_BYTES + 1, ' ')), { code: 'PLUGIN_MANIFEST_INVALID' });
  const hostile = makeManifest({ [secret]: true });
  assert.throws(() => validatePluginManifest(hostile), (error) => !error.message.includes(secret)
    && !JSON.stringify(error).includes(secret));
});

test('plugin diagnostic payload reuses the API error envelope and excludes stack and input values', () => {
  const error = new PluginContractError('PLUGIN_API_INCOMPATIBLE', 'api');
  assert.equal(error.status, 409);
  assert.deepEqual(JSON.parse(JSON.stringify(error)), { ok: false, code: 'PLUGIN_API_INCOMPATIBLE',
    error: 'Incompatible Plugin API. Use a supported API major version and minimum minor version.', field: 'api' });
  assert.equal(Object.hasOwn(error.toJSON(), 'stack'), false);
  assert.throws(() => new PluginContractError('unknown'), TypeError);
  assert.throws(() => new PluginContractError('constructor'), TypeError);
  assert.throws(() => new PluginContractError('PLUGIN_MANIFEST_INVALID', 'private-secret'), TypeError);
});

test('pure plugin contracts have no React, DOM, network, Node or application-layer dependencies', async () => {
  const directory = new URL('../src/core/plugins/', import.meta.url);
  const names = (await fs.readdir(directory)).filter((name) => name.endsWith('.js'));
  const sources = await Promise.all(names.map((name) => fs.readFile(new URL(name, directory), 'utf8')));
  for (const raw of sources) {
    // Comment-only JSDoc import types do not add runtime dependencies; executable imports remain forbidden.
    const source = raw.replace(/\/\*\*[\s\S]*?\*\//g, '');
    const imports = [...source.matchAll(/(?:from\s+|import\s*)['"]([^'"]+)['"]/g)].map((match) => match[1]);
    assert.ok(imports.every((specifier) => specifier.startsWith('./') || specifier === '../api/apiErrors.js'
      || ['../tools/registry.js', '../tools/schema.js'].includes(specifier)));
    assert.doesNotMatch(source, /\b(?:window|document|localStorage|fetch|process|eval)\s*[.(]|\bimport\s*\(/);
  }
});

test('documented example stays valid and uses only the current manifest contract', async () => {
  const source = await fs.readFile(new URL('../src/core/plugins/README.md', import.meta.url), 'utf8');
  const example = source.match(/```json\r?\n([\s\S]*?)\r?\n```/)?.[1];
  assert.ok(example, 'The manifest documentation must include a complete JSON example.');
  const manifest = parsePluginManifest(example);
  assert.equal(manifest.id, 'example.scene-notes');
  assert.deepEqual(manifest.permissions.required, PLUGIN_CAPABILITY_IDS.slice(0, 5));
  assert.deepEqual(manifest.permissions.optional, []);
});
