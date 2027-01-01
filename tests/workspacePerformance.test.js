import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { after, test } from 'node:test';
import { DEFAULT_USER_DIR } from '../server/utils/paths.js';
import { parseJsonlRecords, validateJsonlText } from '../server/utils/storedJson.js';
import { readParsedJsonlChat, invalidateChatFileCache } from '../server/services/chatJsonlCodec.js';
import { cancelScheduledPersistentIndexSave } from '../server/services/cardIndexCache.js';
import { collectBuildProfile, staticChunkClosure } from '../tools/workspace-benchmark/buildProfile.js';
import { APP_VERSION } from '../src/core/appVersion.js';
import { build } from 'vite';
import { fileURLToPath } from 'node:url';

after(() => cancelScheduledPersistentIndexSave());

test('application version agrees across package, lockfile, shared constant and early splash', () => {
  for (const file of ['package.json', 'package-lock.json']) {
    const metadata = JSON.parse(fs.readFileSync(new URL(`../${file}`, import.meta.url), 'utf8'));
    assert.equal(metadata.version, APP_VERSION);
    if (metadata.packages) assert.equal(metadata.packages[''].version, APP_VERSION);
  }
  assert.ok(fs.readFileSync(new URL('../index.html', import.meta.url), 'utf8').includes(`>${APP_VERSION}</span>`));
});

test('JSONL records are validated and parsed exactly once with physical line indexes', () => {
  const text = '\uFEFF{"user_name":"User","unknown":{"future":true}}\r\n\r\n {"mes":"Hello 世界","swipes":["One","Two"]}\n';
  const originalParse = JSON.parse;
  let calls = 0;
  JSON.parse = (...args) => { calls++; return originalParse(...args); };
  let records;
  try { records = [...parseJsonlRecords(text)]; } finally { JSON.parse = originalParse; }
  assert.equal(calls, 2);
  assert.deepEqual(records, [
    { index: 0, value: { user_name: 'User', unknown: { future: true } } },
    { index: 2, value: { mes: 'Hello 世界', swipes: ['One', 'Two'] } },
  ]);
  assert.equal(validateJsonlText(text), undefined);
});

test('JSONL parser retains sanitized corruption diagnostics for every invalid object form', () => {
  for (const invalid of ['null', '[]', '1', 'true', '"Secret"', '{"token":"Secret"']) {
    for (const read of [(text) => [...parseJsonlRecords(text)], validateJsonlText]) {
      assert.throws(() => read(`\n{"mes":"Good"}\n${invalid}\n`), (error) => {
        assert.equal(error.status, 409);
        assert.equal(error.code, 'STORED_DATA_INVALID');
        assert.equal(error.line, 3);
        assert.equal(error.message.includes('Secret'), false);
        return true;
      });
    }
  }
});

test('single-pass JSONL reads retain header semantics, unknown fields and detached cache snapshots', () => {
  const filename = path.join(DEFAULT_USER_DIR, 'single-pass.jsonl');
  fs.writeFileSync(filename, '\uFEFF{"chat_metadata":{"future":true},"user_name":"User"}\r\n\r\n{"mes":"Hello","extra":{"future":[1,2]}}\n');
  const first = readParsedJsonlChat(filename);
  assert.deepEqual(first.header, { chat_metadata: { future: true }, user_name: 'User' });
  assert.deepEqual(first.messages, [{ mes: 'Hello', extra: { future: [1, 2] } }]);
  first.messages[0].extra.future.push(3);
  assert.deepEqual(readParsedJsonlChat(filename).messages[0].extra.future, [1, 2]);
  fs.writeFileSync(filename, '\n{"user_name":"Leading blank","unknown":true}\n');
  invalidateChatFileCache(filename);
  const blank = readParsedJsonlChat(filename);
  assert.equal(blank.header.user_name, 'User');
  assert.deepEqual(blank.messages, [{ user_name: 'Leading blank', unknown: true }]);
  const corrupt = '\n{"mes":"Good"}\n{bad\n';
  fs.writeFileSync(filename, corrupt); invalidateChatFileCache(filename);
  assert.throws(() => readParsedJsonlChat(filename), { code: 'STORED_DATA_INVALID', line: 3 });
  assert.equal(fs.readFileSync(filename, 'utf8'), corrupt);
});

test('build profile follows static dependencies with cycles but excludes unopened dynamic resources', () => {
  const chunks = { entry: { imports: ['shared'], dynamicImports: ['editor'] }, shared: { imports: ['entry'] }, editor: { imports: ['catalog'] }, catalog: { imports: [] } };
  assert.deepEqual(staticChunkClosure(chunks, ['entry']), ['entry', 'shared']);
  const chunk = (name, entry, imports, dynamicImports, css) => ({ type: 'chunk', isEntry: entry,
    code: 'export const fixture = 1;', imports, dynamicImports, modules: { [`/project/${name}.js`]: { renderedLength: 5 } },
    viteMetadata: { importedCss: new Set(css) } });
  const report = collectBuildProfile({
    'entry.js': chunk('entry', true, ['shared.js'], ['editor.js'], ['shared.css']),
    'shared.js': chunk('shared', false, [], [], ['shared.css']),
    'editor.js': chunk('editor', false, [], [], ['editor.css']),
    'shared.css': { type: 'asset', source: 'body{color:red}' },
    'editor.css': { type: 'asset', source: 'body{color:blue}' },
  }, '/project');
  assert.deepEqual(report.initialCss, ['shared.css']);
  assert.deepEqual(report.initialModules, ['entry.js', 'shared.js']);
  assert.equal(report.initialSizes.css.raw, Buffer.byteLength('body{color:red}'));
});

test('production chunk graph keeps closed editors and catalogs outside initial JS and CSS', async () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  let profile;
  await build({ root, logLevel: 'silent', build: { write: false }, plugins: [{
    name: 'test-production-lazy-boundaries', enforce: 'post', generateBundle(_options, bundle) {
      profile = collectBuildProfile(bundle, root);
    },
  }] });
  const initial = new Set(profile.initialModules);
  const all = new Set(Object.values(profile.chunks).flatMap((chunk) => chunk.modules.map((module) => module.id)));
  for (const module of [
    'src/ui/molecules/YamlCodeField/YamlCodeField.jsx',
    'src/ui/molecules/GradientStopsEditor/GradientStopsEditor.jsx',
    'src/ui/molecules/EmojiPicker/emojiCatalog.js',
    'src/ui/tokens/TokenSandbox.jsx',
    'src/ui/organisms/RemoteAccessModal/RemoteAccessModal.jsx',
    'src/ui/organisms/ImageCropModal/ImageCropModal.jsx',
    'src/ui/organisms/PromptManager/PromptEditorSheet.jsx',
    'src/features/characters/CharacterSheet/AdvancedDefinitionsPanel.jsx',
    'src/features/characters/CharacterSheet/IntroEditorSheet.jsx',
  ]) {
    assert.equal(all.has(module), true, `${module} remains available on demand`);
    assert.equal(initial.has(module), false, `${module} must not be initially fetched`);
  }
  assert.ok(profile.initialCss.length > 0, 'The active workspace keeps its CSS');
  assert.ok(profile.initialCss.length < Object.keys(profile.assets).length, 'Closed-editor CSS stays deferred');
});