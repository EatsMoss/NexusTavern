import assert from 'node:assert/strict';
import { after, test } from 'node:test';
import fs from 'node:fs';
import path from 'node:path';
import writeFileAtomic from 'write-file-atomic';
import { DEFAULT_USER_DIR, NEXUSTAVERN_SESSION_FILE, NEXUSTAVERN_CUSTOMIZATION_FILE,
  NEXUSTAVERN_REFUSAL_FILE, NEXUSTAVERN_RECAP_FILE, NEXUSTAVERN_CHARACTERS_DIR } from '../server/utils/paths.js';
import { withFileMutation, withFileMutations, normalizeFileResource } from '../server/utils/fileMutation.js';
import { readStoredJson, StoredDataError } from '../server/utils/storedJson.js';
import { createSafeFileWriter, safeWriteFileAtomic, restoreStoredFileAtomic } from '../server/utils/safeWriteFile.js';
import { backupFileSync, MAX_FILE_BACKUPS } from '../server/utils/fileBackup.js';
import { setSecretValue, deleteSecretValue, readRawSecretsServerOnly, SECRETS_FILE_PATH } from '../server/services/secretsStore.js';
import { updateApiHubSettings, readApiHubStore, API_HUB_FILE_PATH, updateHubConnection,
  executeWithConnectionKeyFailover, deleteHubConnection } from '../server/services/apiHubStore.js';
import { readUserSettings, writeUserSettings, withUserSettingsLock, cancelScheduledPersistentIndexSave } from '../server/services/cardStore.js';
import { readSession, saveSession } from '../server/services/sessionStore.js';
import { readCustomizationConfig, writeCustomizationConfig } from '../server/services/customizationStore.js';
import { readRefusalCatcherConfig, saveRefusalCatcherConfig } from '../server/services/refusalStore.js';
import { readMessageRecapConfig, saveMessageRecapConfig } from '../server/services/recapStore.js';
import { readRegexMeta, writeRegexMeta, REGEX_META_FILE } from '../server/services/regexStore.js';
import { readCharacterMeta, saveCharacterMeta } from '../server/services/characterMetaStore.js';
import { savePresetByName, updateCategoryPresetsMeta, getCategoryPresetsMeta, deletePresetByName } from '../server/services/presetStore.js';
import { getGroupById, updateGroup, deleteGroups, GROUPS_DIR } from '../server/services/groupStore.js';
import { saveWorldBookFile, getWorldBookByName } from '../server/services/worldStore.js';
import { readParsedJsonlChat, writeParsedJsonlChat, patchChatMetadata, patchChatMessage,
  getOrSelectMessageSwipe, deleteChatMessage, deleteCharacterChatFiles, invalidateChatStoreCaches } from '../server/services/chatStore.js';

after(() => cancelScheduledPersistentIndexSave());
const json = (file, value) => fs.writeFileSync(file, JSON.stringify(value));
const wait = (ms) => new Promise((resolve) => setTimeout(resolve, ms));
const resource = (name) => path.join(DEFAULT_USER_DIR, name);
const emptyHub = () => ({ version: 3, autoSwitchKeys: true, modelFailover: { enabled: false }, connections: [] });

test('queues serialize complete read-modify-write, recover after failure, and permit nested writes', async () => {
  const file = resource('queue.json'); json(file, { count: 0 });
  const increment = () => withFileMutation(file, async () => {
    const current = readStoredJson(file); await wait(5); current.count += 1;
    await safeWriteFileAtomic(file, JSON.stringify(current));
  });
  await Promise.all([increment(), increment(), increment()]);
  assert.equal(readStoredJson(file).count, 3);
  await assert.rejects(withFileMutation(file, () => { throw new Error('injected'); }), /injected/);
  await increment(); assert.equal(readStoredJson(file).count, 4);
  assert.equal(normalizeFileResource(file), process.platform === 'win32' ? path.resolve(file).toLowerCase() : path.resolve(file));
});

test('independent resources run while another is waiting; multi-file queues use deterministic order', async () => {
  const first = resource('first.json'); const second = resource('second.json');
  let release; const gate = new Promise((resolve) => { release = resolve; });
  const blocked = withFileMutation(first, () => gate);
  await withFileMutation(second, () => json(second, { done: true })); release(); await blocked;
  await Promise.all([withFileMutations([first, second], async () => wait(2)), withFileMutations([second, first], async () => wait(2))]);
});

test('detached descendants cannot inherit a released queue lock', async () => {
  const file = resource('detached.json');
  let releaseChild;
  const gate = new Promise((resolve) => { releaseChild = resolve; });
  let detached;
  const order = [];
  await withFileMutation(file, () => {
    detached = gate.then(() => withFileMutation(file, () => order.push('child')));
  });
  let releaseOwner;
  const ownerGate = new Promise((resolve) => { releaseOwner = resolve; });
  const owner = withFileMutation(file, async () => { order.push('owner'); await ownerGate; });
  releaseChild();
  await wait(10);
  assert.deepEqual(order, ['owner']);
  releaseOwner();
  await Promise.all([owner, detached]);
  assert.deepEqual(order, ['owner', 'child']);
});

test('recap patches and reset retain unknown persisted fields', async () => {
  json(NEXUSTAVERN_RECAP_FILE, { unknown: { future: true }, enabled: true });
  await saveMessageRecapConfig({ openingDepth: 4 });
  assert.deepEqual(readStoredJson(NEXUSTAVERN_RECAP_FILE).unknown, { future: true });
  const { resetMessageRecapConfig } = await import('../server/services/recapStore.js');
  await resetMessageRecapConfig();
  assert.deepEqual(readStoredJson(NEXUSTAVERN_RECAP_FILE).unknown, { future: true });
});

test('portrait delete failure leaves both metadata and portrait bytes intact', async (t) => {
  const { removeCharacterGalleryPortrait } = await import('../server/services/characterMetaStore.js');
  const portrait = resource('.nexustavern/portraits/PortraitFailure/one.png');
  fs.mkdirSync(path.dirname(portrait), { recursive: true });
  fs.writeFileSync(portrait, 'synthetic-original-portrait');
  await saveCharacterMeta('PortraitFailure.png', { avatarGallery: [
    { id: 'one', fileName: 'one.png', url: '/one' }, { id: 'two', fileName: 'two.png', url: '/two' },
  ] });
  const metadata = path.join(NEXUSTAVERN_CHARACTERS_DIR, 'PortraitFailure.png.json');
  const before = fs.readFileSync(metadata, 'utf8');
  const original = fs.rename;
  const mock = t.mock.method(fs, 'rename', (source, destination, callback) => {
    if (path.resolve(destination).toLowerCase() === path.resolve(metadata).toLowerCase()) {
      return callback(Object.assign(new Error('synthetic full disk'), { code: 'ENOSPC' }));
    }
    return original(source, destination, callback);
  });
  await assert.rejects(removeCharacterGalleryPortrait('PortraitFailure.png', 'one'), { code: 'ENOSPC' });
  mock.mock.restore();
  assert.equal(fs.readFileSync(metadata, 'utf8'), before);
  assert.equal(fs.readFileSync(portrait, 'utf8'), 'synthetic-original-portrait');
});

test('concurrent lorebook creations choose distinct names instead of overwriting', async () => {
  const { createWorldBookFile } = await import('../server/services/worldStore.js');
  const books = await Promise.all([createWorldBookFile({ name: 'Concurrent New', rawBookExtra: { a: 1 } }),
    createWorldBookFile({ name: 'Concurrent New', rawBookExtra: { b: 2 } })]);
  assert.notEqual(books[0].name, books[1].name);
  assert.equal(getWorldBookByName(books[0].name).rawBookExtra.a, 1);
  assert.equal(getWorldBookByName(books[1].name).rawBookExtra.b, 2);
});

test('parallel secrets and ordered delete/update retain independent values', async () => {
  json(SECRETS_FILE_PATH, { unknown: { preserved: true } });
  await Promise.all([setSecretValue('api_key_openai', 'synthetic-a'), setSecretValue('api_key_claude', 'synthetic-b')]);
  assert.deepEqual(readRawSecretsServerOnly(), { unknown: { preserved: true }, api_key_openai: 'synthetic-a', api_key_claude: 'synthetic-b' });
  await Promise.all([deleteSecretValue('api_key_openai'), setSecretValue('api_key_openai', 'synthetic-c')]);
  assert.equal(readRawSecretsServerOnly().api_key_openai, 'synthetic-c');
});

test('parallel API Hub settings, connection edits, and deletion have ordered outcomes', async () => {
  json(API_HUB_FILE_PATH, { ...emptyHub(), unknown: { retained: true }, connections: [{ id: 'conn', name: 'Before', type: 'custom_endpoint', baseUrl: 'http://127.0.0.1:1234/v1', keys: [] }] });
  await Promise.all([updateApiHubSettings({ autoSwitchKeys: false }), updateApiHubSettings({ modelFailover: { enabled: true } })]);
  assert.equal(readApiHubStore().autoSwitchKeys, false); assert.equal(readApiHubStore().modelFailover.enabled, true);
  assert.deepEqual(readApiHubStore().unknown, { retained: true });
  await Promise.all([updateHubConnection('conn', { name: 'After' }), updateApiHubSettings({ autoSwitchKeys: true })]);
  assert.equal(readApiHubStore().connections[0].name, 'After'); assert.equal(readApiHubStore().autoSwitchKeys, true);
  const results = await Promise.allSettled([deleteHubConnection('conn'), updateHubConnection('conn', { name: 'Should fail' })]);
  assert.equal(results[0].status, 'fulfilled'); assert.equal(results[1].status, 'rejected');
  assert.equal(readApiHubStore().connections.length, 0);
});

test('API Hub first write works without an existing file and rejects future versions', async () => {
  const previous = fs.existsSync(API_HUB_FILE_PATH) ? fs.readFileSync(API_HUB_FILE_PATH) : null;
  if (previous) fs.unlinkSync(API_HUB_FILE_PATH);
  try {
    await updateApiHubSettings({ autoSwitchKeys: false });
    assert.equal(readApiHubStore().version, 3);
    assert.equal(readApiHubStore().autoSwitchKeys, false);
    json(API_HUB_FILE_PATH, { ...emptyHub(), version: 4 });
    await assert.rejects(updateApiHubSettings({ autoSwitchKeys: true }), StoredDataError);
    assert.equal(readStoredJson(API_HUB_FILE_PATH).version, 4);
  } finally {
    if (previous) fs.writeFileSync(API_HUB_FILE_PATH, previous);
    else fs.unlinkSync(API_HUB_FILE_PATH);
  }
});

test('background generation key updates merge without overwriting newer Hub settings', async () => {
  json(SECRETS_FILE_PATH, { synthetic: 'not-a-paid-key' });
  json(API_HUB_FILE_PATH, { ...emptyHub(), connections: [{ id: 'background', type: 'official_api', name: 'Synthetic',
    officialProviderId: 'openai', baseUrl: 'http://127.0.0.1/v1', keys: [{ id: 'key', secretKey: 'synthetic', status: 'untested' }] }] });
  let release; let started;
  const gate = new Promise((resolve) => { release = resolve; }); const entered = new Promise((resolve) => { started = resolve; });
  const generation = executeWithConnectionKeyFailover('background', async () => { started(); await gate; return 'synthetic-result'; });
  await entered; await updateApiHubSettings({ autoSwitchKeys: false }); release();
  assert.equal(await generation, 'synthetic-result'); assert.equal(readApiHubStore().autoSwitchKeys, false);
  assert.equal(readApiHubStore().connections[0].keys[0].status, 'active');
});

const corruptStores = [
  ['settings', resource('settings.json'), readUserSettings, () => writeUserSettings({ username: 'New' })],
  ['secrets', SECRETS_FILE_PATH, readRawSecretsServerOnly, () => setSecretValue('new', 'synthetic')],
  ['API Hub', API_HUB_FILE_PATH, readApiHubStore, () => updateApiHubSettings({ autoSwitchKeys: true })],
  ['session', NEXUSTAVERN_SESSION_FILE, readSession, () => saveSession({ onboardingDismissed: true })],
  ['customization', NEXUSTAVERN_CUSTOMIZATION_FILE, readCustomizationConfig, () => writeCustomizationConfig({})],
  ['refusal', NEXUSTAVERN_REFUSAL_FILE, readRefusalCatcherConfig, () => saveRefusalCatcherConfig({ enabled: true })],
  ['recap', NEXUSTAVERN_RECAP_FILE, readMessageRecapConfig, () => saveMessageRecapConfig({ enabled: true })],
  ['regex metadata', REGEX_META_FILE, readRegexMeta, () => writeRegexMeta({ scopes: {} })],
  ['character metadata', path.join(NEXUSTAVERN_CHARACTERS_DIR, 'Synthetic.png.json'), () => readCharacterMeta('Synthetic.png'), () => saveCharacterMeta('Synthetic.png', { subtitle: 'New' })],
];
for (const [label, file, read, mutate] of corruptStores) {
  test(`damaged ${label} is diagnosed without leaking source or overwriting the original`, async () => {
    const original = fs.existsSync(file) ? fs.readFileSync(file) : null;
    const broken = '{"private-canary":"sensitive-value",broken'; fs.writeFileSync(file, broken);
    try {
      assert.throws(read, (error) => error instanceof StoredDataError && !error.message.includes('sensitive-value'));
      await assert.rejects(mutate()); assert.equal(fs.readFileSync(file, 'utf8'), broken);
    } finally { if (original) fs.writeFileSync(file, original); else fs.unlinkSync(file); }
  });
}

test('missing JSON allows defaults but wrong shapes and read errors do not', () => {
  const file = resource('shape.json'); assert.deepEqual(readStoredJson(file, { default: true }), { default: true });
  for (const value of ['null', '[]', 'false']) { fs.writeFileSync(file, value); assert.throws(() => readStoredJson(file), StoredDataError); }
  assert.throws(() => readStoredJson(DEFAULT_USER_DIR), StoredDataError);
});

test('parallel session, settings, character and preset metadata patches preserve independent fields', async () => {
  json(NEXUSTAVERN_SESSION_FILE, { version: 3, unknown: 'keep' });
  await Promise.all([saveSession({ lastChats: { A: { file: 'a.jsonl' } } }), saveSession({ lastChats: { B: { file: 'b.jsonl' } } })]);
  assert.deepEqual(Object.keys(readSession().lastChats).sort(), ['A', 'B']); assert.equal(readSession().unknown, 'keep');
  json(resource('settings.json'), {});
  const patch = (key) => withUserSettingsLock(async () => { const current = readUserSettings(); current[key] = true; await writeUserSettings(current); });
  await Promise.all([patch('A'), patch('B')]); assert.equal(readUserSettings().A && readUserSettings().B, true);
  await Promise.all([saveCharacterMeta('Meta.json', { subtitle: 'A' }), saveCharacterMeta('Meta.json', { spoilerBlur: true })]);
  assert.equal(readCharacterMeta('Meta.json').subtitle, 'A'); assert.equal(readCharacterMeta('Meta.json').spoilerBlur, true);
  await Promise.all([updateCategoryPresetsMeta('openai', { toggleStar: 'A' }), updateCategoryPresetsMeta('textgen', { toggleStar: 'B' })]);
  assert.ok(getCategoryPresetsMeta('openai').starred.includes('A')); assert.ok(getCategoryPresetsMeta('textgen').starred.includes('B'));
});

test('preset and group update/delete queues preserve unknown fields', async () => {
  await savePresetByName('openai', 'Concurrent', { data: { unknown: true } });
  await Promise.all([savePresetByName('openai', 'Concurrent', { data: { a: 1 } }), savePresetByName('openai', 'Concurrent', { data: { b: 2 } })]);
  assert.deepEqual(readStoredJson(resource('OpenAI Settings/Concurrent.json')), { unknown: true, a: 1, b: 2 });
  await Promise.all([savePresetByName('openai', 'Concurrent', { data: { c: 3 } }), deletePresetByName('openai', 'Concurrent')]);
  assert.equal(fs.existsSync(resource('OpenAI Settings/Concurrent.json')), false);
  json(path.join(GROUPS_DIR, 'Synthetic.json'), { id: 'Synthetic', name: 'Original', members: [], unknown: true });
  await Promise.all([updateGroup('Synthetic', { name: 'Changed' }), updateGroup('Synthetic', { fav: true })]);
  assert.equal(getGroupById('Synthetic').name, 'Changed'); assert.equal(readStoredJson(path.join(GROUPS_DIR, 'Synthetic.json')).unknown, true);
  await deleteGroups(['Synthetic'], { deleteChats: false }); assert.equal(fs.existsSync(path.join(GROUPS_DIR, 'Synthetic.json')), false);
});

test('corrupt JSONL rejects reads, message edits, swipes, metadata, deletes and snapshot overwrites', async () => {
  const folder = resource('chats/Corrupt'); fs.mkdirSync(folder, { recursive: true });
  const file = path.join(folder, 'chat.jsonl'); const broken = '{"chat_metadata":{}}\n{"mes":"valid","swipes":["valid","other"],"swipe_id":0}\nprivate-canary-invalid\n';
  fs.writeFileSync(file, broken); invalidateChatStoreCaches();
  assert.throws(() => readParsedJsonlChat(file), (error) => error.line === 3 && !error.message.includes('private-canary'));
  for (const mutate of [() => patchChatMessage('Corrupt', 'chat.jsonl', 0, { mes: 'new' }),
    () => getOrSelectMessageSwipe('Corrupt', 'chat.jsonl', 0, 1), () => patchChatMetadata('Corrupt', 'chat.jsonl', { title: 'New' }),
    () => deleteChatMessage('Corrupt', 'chat.jsonl', 0), () => writeParsedJsonlChat(file, {}, [])]) {
    await assert.rejects(mutate(), StoredDataError); assert.equal(fs.readFileSync(file, 'utf8'), broken);
  }
});

test('parallel chat metadata/message edits and delete use the same resource queue', async () => {
  const folder = resource('chats/Parallel'); fs.mkdirSync(folder, { recursive: true }); const file = path.join(folder, 'chat.jsonl');
  await writeParsedJsonlChat(file, { chat_metadata: {}, unknown: true }, [{ mes: 'Before', is_user: false, extra: {} }]);
  await Promise.all([patchChatMetadata('Parallel', 'chat.jsonl', { a: true }), patchChatMetadata('Parallel', 'chat.jsonl', { b: true }),
    patchChatMessage('Parallel', 'chat.jsonl', 0, { mes: 'After' })]);
  const saved = readParsedJsonlChat(file); assert.equal(saved.header.chat_metadata.a && saved.header.chat_metadata.b, true);
  assert.equal(saved.messages[0].mes, 'After'); assert.equal(saved.header.unknown, true);
  saved.messages[0].mes = 'not persisted'; assert.equal(readParsedJsonlChat(file).messages[0].mes, 'After');
  await Promise.all([patchChatMetadata('Parallel', 'chat.jsonl', { c: true }), deleteCharacterChatFiles('Parallel', ['chat.jsonl'])]);
  assert.equal(fs.existsSync(file), false);
});

for (const code of ['EPERM', 'EACCES', 'EBUSY', 'ENOSPC']) {
  test(`atomic ${code} failure leaves the original intact and the next operation succeeds`, async () => {
    const file = resource(`failure-${code}.json`); json(file, { original: true }); let attempts = 0;
    const failing = createSafeFileWriter({ atomicWrite: async () => { attempts += 1; throw Object.assign(new Error('injected'), { code }); }, sleep: async () => {} });
    await assert.rejects(failing(file, '{"new":true}'), { code });
    assert.equal(attempts, code === 'ENOSPC' ? 1 : 5); assert.deepEqual(readStoredJson(file), { original: true });
    await safeWriteFileAtomic(file, '{"new":true}'); assert.deepEqual(readStoredJson(file), { new: true });
  });
}

test('transient real rename failure retries safely and cleans atomic temporary files', async (t) => {
  const file = resource('rename.json'); json(file, { old: true }); const original = fs.rename; let calls = 0;
  const mock = t.mock.method(fs, 'rename', (from, to, callback) => {
    if (path.resolve(to).toLowerCase() === path.resolve(file).toLowerCase() && calls++ < 2) return callback(Object.assign(new Error('busy'), { code: 'EBUSY' }));
    return original(from, to, callback);
  });
  const writer = createSafeFileWriter({ atomicWrite: writeFileAtomic, sleep: async () => {} });
  await writer(file, '{"new":true}'); mock.mock.restore();
  assert.deepEqual(readStoredJson(file), { new: true }); assert.equal(calls, 3);
  assert.deepEqual(fs.readdirSync(DEFAULT_USER_DIR).filter((name) => name.startsWith('rename.json.')), []);
});

test('partial mandatory backup failure cancels mutation and cleans only its own copy', async (t) => {
  const file = resource('backup-failure.json'); json(file, { original: true }); const original = fs.copyFileSync;
  const mock = t.mock.method(fs, 'copyFileSync', (from, to, flags) => {
    if (from === file) { fs.writeFileSync(to, 'partial'); throw Object.assign(new Error('disk full'), { code: 'ENOSPC' }); }
    return original(from, to, flags);
  });
  let written = false; const writer = createSafeFileWriter({ atomicWrite: async () => { written = true; } });
  await assert.rejects(writer(file, '{}'), /Required backup failed/); mock.mock.restore();
  assert.equal(written, false); assert.deepEqual(readStoredJson(file), { original: true });
  assert.equal(fs.readdirSync(resource('backups')).some((name) => fs.readFileSync(resource(`backups/${name}`), 'utf8') === 'partial'), false);
});

test('explicit recovery preserves damaged originals, checks replacement, and bounds rotation', async () => {
  const file = resource('recover.json'); fs.writeFileSync(file, 'damaged original');
  await assert.rejects(restoreStoredFileAtomic(file, 'also invalid')); assert.equal(fs.readFileSync(file, 'utf8'), 'damaged original');
  const result = await restoreStoredFileAtomic(file, '{"restored":true}'); assert.equal(fs.readFileSync(result.backup, 'utf8'), 'damaged original');
  assert.deepEqual(readStoredJson(file), { restored: true });
  const directory = resource('rotation');
  for (let index = 0; index < 14; index += 1) backupFileSync(file, { directory, force: true });
  assert.equal(fs.readdirSync(directory).length, MAX_FILE_BACKUPS);
});

test('corrupt presets and lorebooks cannot be replaced even with explicit new payloads', async () => {
  const preset = resource('OpenAI Settings/Broken.json'); const world = resource('worlds/Broken.json');
  fs.writeFileSync(preset, '{broken'); fs.writeFileSync(world, '{broken');
  await assert.rejects(savePresetByName('openai', 'Broken', { data: { value: 'new' }, replaceExisting: true }));
  await assert.rejects(saveWorldBookFile('Broken', { entries: [], rawBookExtra: {} }));
  assert.equal(fs.readFileSync(preset, 'utf8'), '{broken'); assert.equal(fs.readFileSync(world, 'utf8'), '{broken');
  fs.unlinkSync(preset); fs.unlinkSync(world);
  await saveWorldBookFile('Valid', { entries: [], rawBookExtra: { unknown: 'kept' } }); assert.equal(getWorldBookByName('Valid').rawBookExtra.unknown, 'kept');
});

test('prompt compilation rejects damaged history instead of generating with an empty fallback', async () => {
  const { compileChatPrompt } = await import('../server/services/promptCompiler.js');
  const file = resource('chats/PromptCorrupt/chat.jsonl');
  fs.mkdirSync(path.dirname(file), { recursive: true });
  fs.writeFileSync(file, '{"chat_metadata":{}}\nprivate-prompt-corruption-canary\n');
  assert.throws(() => compileChatPrompt({ characterAvatar: 'PromptCorrupt', chatFileName: 'chat.jsonl',
    messagesOverride: [{ mes: 'Fallback must not hide the damaged history', is_user: true }] }),
  (error) => error.code === 'STORED_DATA_INVALID' && error.line === 2 && !error.message.includes('private-prompt'));
});

test('active lorebooks with damaged JSON cannot silently disappear from prompt context', async () => {
  const { collectActiveWorldBooksForContext } = await import('../server/services/worldInfoScanner.js');
  const file = resource('worlds/PromptCorrupt.json');
  fs.writeFileSync(file, '{private-lore-corruption-canary');
  assert.throws(() => collectActiveWorldBooksForContext({ card: { extensions: { world: 'PromptCorrupt' } }, settings: {} }),
    (error) => error.code === 'STORED_DATA_INVALID' && !error.message.includes('private-lore'));
  fs.unlinkSync(file);
});

test('character deletion preserves card and portrait files when private metadata is damaged', async () => {
  const { deleteCharacterCards } = await import('../server/services/cardStore.js');
  const card = resource('characters/DeleteMetadata.json');
  const metadata = resource('.nexustavern/characters/DeleteMetadata.json.json');
  const portrait = resource('.nexustavern/portraits/DeleteMetadata/one.png');
  json(card, { name: 'DeleteMetadata' });
  fs.writeFileSync(metadata, '{private-metadata-corruption-canary');
  fs.mkdirSync(path.dirname(portrait), { recursive: true });
  fs.writeFileSync(portrait, 'synthetic portrait bytes');
  const originals = [card, metadata, portrait].map((file) => fs.readFileSync(file));
  await assert.rejects(deleteCharacterCards(['DeleteMetadata.json']), { code: 'STORED_DATA_INVALID' });
  [card, metadata, portrait].forEach((file, index) => assert.deepEqual(fs.readFileSync(file), originals[index]));
});

for (const kind of ['character', 'group']) {
  const createDeletionFixture = (suffix) => {
    const name = `Delete-${kind}-${suffix}`;
    const definition = resource(kind === 'character' ? `characters/${name}.json` : `groups/${name}.json`);
    const files = ['first', 'second'].map((id) => resource(kind === 'character'
      ? `chats/${name}/${id}.jsonl` : `group chats/${name}-${id}.jsonl`));
    fs.mkdirSync(path.dirname(files[0]), { recursive: true });
    json(definition, kind === 'character' ? { name, first_mes: 'Synthetic greeting' }
      : { id: name, name, members: [], chats: [`${name}-first`, `${name}-second`] });
    for (const file of files) fs.writeFileSync(file, '{"chat_metadata":{}}\n{"mes":"synthetic original"}\n');
    return { name, definition, files };
  };
  const remove = async (name) => kind === 'character'
    ? (await import('../server/services/cardStore.js')).deleteCharacterCards([`${name}.json`])
    : deleteGroups([name]);

  test(`${kind} deletion rejects damaged chat before deleting any selected file`, async () => {
    const { name, definition, files } = createDeletionFixture('corrupt');
    fs.writeFileSync(files[1], '{"chat_metadata":{}}\nprivate-deletion-corruption-canary\n');
    const originals = [definition, ...files].map((file) => fs.readFileSync(file));
    await assert.rejects(remove(name), (error) => error.code === 'STORED_DATA_INVALID' && error.line === 2);
    [definition, ...files].forEach((file, index) => assert.deepEqual(fs.readFileSync(file), originals[index]));
    fs.writeFileSync(files[1], '{"chat_metadata":{}}\n{"mes":"repaired synthetic fixture"}\n');
    await remove(name);
    assert.ok([definition, ...files].every((file) => !fs.existsSync(file)));
  });

  test(`${kind} deletion cancels before any delete when a later mandatory chat backup fails`, async (t) => {
    const { name, definition, files } = createDeletionFixture('backup');
    const originals = [definition, ...files].map((file) => fs.readFileSync(file));
    const copy = fs.copyFileSync;
    const mock = t.mock.method(fs, 'copyFileSync', (source, destination, flags) => {
      if (normalizeFileResource(source) === normalizeFileResource(files[1])) {
        throw Object.assign(new Error('synthetic backup disk failure'), { code: 'ENOSPC' });
      }
      return copy(source, destination, flags);
    });
    await assert.rejects(remove(name), /Required backup failed/);
    mock.mock.restore();
    [definition, ...files].forEach((file, index) => assert.deepEqual(fs.readFileSync(file), originals[index]));
    await remove(name);
    assert.ok([definition, ...files].every((file) => !fs.existsSync(file)));
  });

  test(`${kind} deletion waits for an in-flight chat update without deadlocking nested locks`, { timeout: 5000 }, async () => {
    const { name, definition, files } = createDeletionFixture('concurrent');
    let release;
    const gate = new Promise((resolve) => { release = resolve; });
    const update = withFileMutation(files[0], async () => {
      await gate;
      await safeWriteFileAtomic(files[0], '{"chat_metadata":{"updated":true}}\n{"mes":"synthetic edited"}\n');
    });
    const deletion = remove(name);
    try {
      await wait(10);
      assert.ok([definition, ...files].every((file) => fs.existsSync(file)));
    } finally { release(); }
    await Promise.all([update, deletion]);
    assert.ok([definition, ...files].every((file) => !fs.existsSync(file)));
    const backups = fs.readdirSync(resource('backups')).filter((file) => file.endsWith('.jsonl'));
    assert.ok(backups.some((file) => fs.readFileSync(resource(`backups/${file}`), 'utf8').includes('synthetic edited')));
  });
}