import assert from 'node:assert/strict';
import { test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { Linter } from 'eslint';

const root = fileURLToPath(new URL('../', import.meta.url));
const slash = (file) => file.replaceAll('\\', '/');
const linter = new Linter();

function parse(source) {
  let tree;
  const diagnostics = linter.verify(source, [{ languageOptions: { ecmaVersion: 'latest', sourceType: 'module',
    parserOptions: { ecmaFeatures: { jsx: true } } }, plugins: { graph: { rules: { capture: {
      create: () => ({ Program(node) { tree = node; } }),
    } } } }, rules: { 'graph/capture': 'error' } }], { allowInlineConfig: false });
  assert.deepEqual(diagnostics, []);
  return tree;
}

function imports(source) {
  const results = [];
  const seen = new Set();
  function visit(node) {
    if (!node || typeof node !== 'object' || seen.has(node)) return;
    seen.add(node);
    if (['ImportDeclaration', 'ExportNamedDeclaration', 'ExportAllDeclaration', 'ImportExpression'].includes(node.type) && node.source) {
      assert.equal(node.source.type, 'Literal', 'Architecture imports must use an explicit module path');
      results.push(node.source.value);
    }
    if (node.type === 'CallExpression' && node.callee?.name === 'require' && node.arguments[0]?.type === 'Literal') results.push(node.arguments[0].value);
    for (const [key, value] of Object.entries(node)) {
      if (key === 'parent' || key === 'tokens' || key === 'comments') continue;
      if (Array.isArray(value)) value.forEach(visit);
      else if (value?.type) visit(value);
    }
  }
  visit(parse(source));
  return results;
}

function resolve(from, specifier) {
  const aliases = { '@': 'src', '@core': 'src/core', '@ui': 'src/ui', '@features': 'src/features', '@app': 'src/app',
    '@assets': 'src/assets', '@styles': 'src/styles' };
  const alias = specifier.split('/')[0];
  const candidate = aliases[alias] ? path.join(root, aliases[alias], specifier.slice(alias.length))
    : specifier.startsWith('.') ? path.resolve(root, path.dirname(from), specifier) : null;
  if (!candidate) return specifier;
  for (const file of [candidate, `${candidate}.js`, `${candidate}.jsx`, path.join(candidate, 'index.js')]) {
    if (fs.existsSync(file) && fs.statSync(file).isFile()) return slash(path.relative(root, file));
  }
  assert.fail(`Unresolved import ${from} -> ${specifier}`);
}

function files(directory) {
  return fs.readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const file = path.join(directory, entry.name);
    return entry.isDirectory() ? files(file) : /\.(?:js|jsx)$/.test(file) ? [slash(path.relative(root, file))] : [];
  });
}

const graph = new Map([...files(path.join(root, 'src')), ...files(path.join(root, 'server'))]
  .map((file) => [file, imports(fs.readFileSync(path.join(root, file), 'utf8')).map((specifier) => resolve(file, specifier))]));

function layerViolation(from, to) {
  if (from.startsWith('src/core/') && /^src\/(?:ui|features|app)\//.test(to)) return true;
  if (from.startsWith('src/ui/') && /^src\/(?:features|app)\//.test(to)) return true;
  if (from.startsWith('src/features/')) {
    if (to.startsWith('src/app/')) return true;
    if (to.startsWith('src/features/') && from.split('/')[2] !== to.split('/')[2]) return true;
  }
  return false;
}

function serverForbidden(file) {
  return /^src\/(?:app|features|ui)\//.test(file) || file === 'react' || file.startsWith('react/') || file.startsWith('react-dom')
    || /^src\/core\/api\/(?!apiErrors\.js$)/.test(file) || file.endsWith('.jsx');
}

test('architecture scanner covers re-exports, dynamic imports and alias-equivalent boundaries', () => {
  assert.deepEqual(imports("import x from './a.js'; export { x } from './b.js'; export * from './c.js'; const y = import('./d.js');"), ['./a.js', './b.js', './c.js', './d.js']);
  assert.equal(resolve('src/features/chat/useChatWorkspace.js', '@core/cards/cardEditorModel.js'), 'src/core/cards/cardEditorModel.js');
  assert.equal(layerViolation('src/features/chat/a.js', 'src/features/characters/b.js'), true);
  assert.equal(layerViolation('src/core/a.js', 'src/ui/b.jsx'), true);
  assert.equal(serverForbidden('src/core/api/apiClient.js'), true);
  assert.equal(serverForbidden('src/core/api/apiErrors.js'), false);
});

test('core, UI and feature imports obey the explicit app composition direction', () => {
  const violations = [];
  for (const [from, dependencies] of graph) for (const to of dependencies) {
    if (layerViolation(from, to)) violations.push(`${from} -> ${to}`);
  }
  assert.deepEqual(violations, []);
});

test('server imports never transitively reach browser adapters, React or client layers', () => {
  const visited = new Set();
  function visit(file, trail = []) {
    assert.equal(serverForbidden(file), false, [...trail, file].join(' -> '));
    if (visited.has(file)) return;
    visited.add(file);
    for (const dependency of graph.get(file) || []) visit(dependency, [...trail, file]);
  }
  for (const file of graph.keys()) if (file.startsWith('server/')) visit(file);
});

const cardOwners = ['cardStore', 'cardPaths', 'cardIndexCache', 'userSettingsStore', 'cardChatStats', 'cardSummaryModel',
  'characterCardFiles', 'characterCardIndex', 'characterCardCreation', 'characterCardTransfer', 'characterCardPortraits', 'characterCardLibrary', 'personaStore'];

test('card service dependency closure has no cycles and implementations never import their facade', () => {
  const done = new Set();
  function visit(file, trail = []) {
    assert.equal(trail.includes(file), false, `Cycle: ${[...trail, file].join(' -> ')}`);
    if (done.has(file)) return;
    for (const dependency of graph.get(file) || []) visit(dependency, [...trail, file]);
    done.add(file);
  }
  for (const owner of cardOwners) {
    const file = `server/services/${owner}.js`;
    if (owner !== 'cardStore') assert.equal(graph.get(file).includes('server/services/cardStore.js'), false, owner);
    visit(file);
  }
});

test('coordinators do not duplicate state and canonical cache/allocation/settings owners stay unique', () => {
  for (const [feature, coordinator] of [['chat', 'useChatWorkspace'], ['characters', 'useCharacterWorkspace']]) {
    const source = fs.readFileSync(path.join(root, `src/features/${feature}/${coordinator}.js`), 'utf8');
    assert.doesNotMatch(source, /\b(?:useState|useRef|useEffect|useCallback)\s*\(/);
    assert.ok(source.split('\n').length < 220, `${coordinator} must stay a thin composition layer`);
  }
  const ownedSources = cardOwners.map((name) => [name, fs.readFileSync(path.join(root, `server/services/${name}.js`), 'utf8')]);
  for (const [pattern, owner] of [[/\bnewCardWriteChain\s*=/, 'characterCardFiles'], [/const cardIndexCache = new Map/, 'cardIndexCache'],
    [/const cardSummaryIndexCache = new Map/, 'cardIndexCache'], [/const chatFolderCache = new Map/, 'cardIndexCache'],
    [/function withUserSettingsLock\(/, 'userSettingsStore']]) {
    assert.deepEqual(ownedSources.filter(([, source]) => pattern.test(source)).map(([name]) => name), [owner]);
  }
});