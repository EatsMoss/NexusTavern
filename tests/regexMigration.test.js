import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { buildRegexMigrationPlan } from '../server/services/regexMigration.js';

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