import { after, describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import { buildRegexMigrationPlan, migrateLegacyRegexRules } from '../server/services/regexMigration.js';
import { DEFAULT_USER_DIR, NEXUSTAVERN_SESSION_FILE } from '../server/utils/paths.js';
import { REGEX_META_FILE, readRegexMeta, readGlobalRegexFromSettings } from '../server/services/regexStore.js';
import { readSession } from '../server/services/sessionStore.js';
import { cancelScheduledPersistentIndexSave } from '../server/services/cardStore.js';

after(() => cancelScheduledPersistentIndexSave());

describe('Regex binding migration', () => {
  const script = { id: 'old', scriptName: 'Rule', findRegex: '/x/g', replaceString: 'y' };
  const sources = [
    { key: 'card:Alice.png', type: 'characters', target: 'Alice.png', scripts: [script] },
    { key: 'preset:Prose', type: 'presets', target: 'Prose', scripts: [script] },
  ];

  it('preserves global rules and converts source rules into distinct bound entries', () => {
    const global = { ...script, id: 'global' };
    const plan = buildRegexMigrationPlan([global], { scopes: {} }, sources);
    assert.equal(plan.scripts.length, 3);
    assert.deepEqual(plan.scripts[0], global);
    assert.notEqual(plan.scripts[1].id, plan.scripts[2].id);
    assert.deepEqual(plan.meta.bindings[plan.scripts[1].id], {
      characters: ['Alice.png'], presets: [],
    });
    assert.deepEqual(plan.meta.bindings[plan.scripts[2].id], {
      characters: [], presets: ['Prose'],
    });
  });

  it('is idempotent after a cleanup failure and does not mutate its inputs', () => {
    const meta = { scopes: {} };
    const first = buildRegexMigrationPlan([], meta, sources);
    const second = buildRegexMigrationPlan(first.scripts, first.meta, sources);
    assert.deepEqual(second, first);
    assert.deepEqual(meta, { scopes: {} });
  });

  it('preserves folder assignment without colliding with existing folders', () => {
    const meta = { scopes: {
      global: { folders: [{ id: 'folder', name: 'Global' }], assignments: {} },
      'card:Alice.png': { folders: [{ id: 'folder', name: 'Character' }],
        assignments: { old: 'folder' } },
    } };
    const plan = buildRegexMigrationPlan([], meta, sources);
    const folders = plan.meta.scopes.global.folders;
    assert.equal(folders.length, 2);
    assert.notEqual(folders[0].id, folders[1].id);
    assert.equal(plan.meta.scopes.global.assignments[plan.scripts[0].id], folders[1].id);
    assert.equal(buildRegexMigrationPlan(plan.scripts, plan.meta, sources)
      .meta.scopes.global.folders.length, 2);
  });

  it('deduplicates identical disk and session draft entries from the same preset', () => {
    const source = sources[1];
    const plan = buildRegexMigrationPlan([], { scopes: {} }, [source, source]);
    assert.equal(plan.scripts.length, 1);
  });
});

it('migration retries after a destination write failure without dropping source rules or duplicating them', async (t) => {
  const settings = path.join(DEFAULT_USER_DIR, 'settings.json');
  const draft = { category: 'openai', presetName: 'Synthetic', data: { extensions: {
    unknown: true, regex_scripts: [{ id: 'old', scriptName: 'Legacy', findRegex: '/x/g', replaceString: 'y' }],
  } } };
  fs.writeFileSync(settings, JSON.stringify({ extension_settings: { regex: [] }, unknown: true }));
  fs.writeFileSync(NEXUSTAVERN_SESSION_FILE, JSON.stringify({ version: 3, presetDraft: draft }));
  const originalRename = fs.rename;
  const mock = t.mock.method(fs, 'rename', (source, destination, callback) => {
    if (path.resolve(destination).toLowerCase() === path.resolve(settings).toLowerCase()) {
      return callback(Object.assign(new Error('synthetic full disk'), { code: 'ENOSPC' }));
    }
    return originalRename(source, destination, callback);
  });
  await assert.rejects(migrateLegacyRegexRules(), { code: 'ENOSPC' });
  mock.mock.restore();
  assert.equal(readSession().presetDraft.data.extensions.regex_scripts.length, 1);
  assert.equal(readGlobalRegexFromSettings().globalScripts.length, 0);
  assert.equal(readRegexMeta().version, 2);
  await migrateLegacyRegexRules();
  const scripts = readGlobalRegexFromSettings().globalScripts;
  assert.equal(scripts.length, 1);
  assert.deepEqual(readRegexMeta().bindings[scripts[0].id].presets, ['Synthetic']);
  assert.equal(readSession().presetDraft.data.extensions.regex_scripts.length, 0);
  assert.equal(readSession().presetDraft.data.extensions.unknown, true);
  const snapshot = fs.readFileSync(settings, 'utf8');
  await migrateLegacyRegexRules();
  assert.equal(fs.readFileSync(settings, 'utf8'), snapshot);
  assert.ok(fs.existsSync(REGEX_META_FILE));
});