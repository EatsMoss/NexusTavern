import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { reorderRegexFolders, moveRegexRuleToFolder, moveRegexRule } from '../src/core/regex/regexOrganization.js';

describe('Regex folder drag and drop organization', () => {
  const folders = [{ id: 'first', name: 'First' }, { id: 'empty', name: 'Empty' }];

  it('reorders folders without mutating metadata or changing IDs', () => {
    const next = reorderRegexFolders(folders, 0, 1);
    assert.deepEqual(next, [folders[1], folders[0]]);
    assert.equal(folders[0].id, 'first');
    assert.equal(reorderRegexFolders(folders, -1, 1), folders);
    assert.equal(reorderRegexFolders(folders, 0, 2), folders);
    assert.equal(reorderRegexFolders(folders, 0, 0), folders);
  });

  it('moves a root rule into an empty folder without touching other assignments', () => {
    const original = { other: 'first' };
    assert.deepEqual(moveRegexRuleToFolder(original, 'rule', 'empty', folders), {
      other: 'first', rule: 'empty',
    });
    assert.deepEqual(original, { other: 'first' });
  });

  it('moves rules between folders and back to root', () => {
    const original = { rule: 'first', other: 'first' };
    const moved = moveRegexRuleToFolder(original, 'rule', 'empty', folders);
    assert.equal(moved.rule, 'empty');
    assert.deepEqual(moveRegexRuleToFolder(moved, 'rule', null, folders), { other: 'first' });
    assert.equal(moveRegexRuleToFolder(original, 'rule', 'first', folders), original);
    assert.equal(moveRegexRuleToFolder(original, 'rule', 'missing', folders), original);
  });

  it('shares the Prompt Manager drag controller rather than independent stacks', () => {
    const prompt = readFileSync(new URL('../src/ui/organisms/PromptManager/PromptManager.jsx', import.meta.url), 'utf8');
    const manager = readFileSync(new URL('../src/ui/organisms/RegexManager/RegexManager.jsx', import.meta.url), 'utf8');
    assert.match(prompt, /useSortableTreeDrag\(\{/);
    assert.match(manager, /useSortableTreeDrag\(\{/);
    assert.doesNotMatch(manager, /SortableStack/);
    assert.match(manager, /groupBodyRefs\.current\.set\(folder\.id, element\)/);
  });

  it('inserts at the exact folder slot and preserves unrelated pipeline order', () => {
    const scripts = ['root', 'a', 'other', 'b'].map((id) => ({ id }));
    const assignments = { a: 'first', b: 'first', other: 'empty' };
    const moved = moveRegexRule(scripts, assignments, 'root', 'first', 1, folders);
    assert.deepEqual(moved.scripts.map((script) => script.id), ['a', 'other', 'root', 'b']);
    assert.equal(moved.assignments.root, 'first');
    const reordered = moveRegexRule(moved.scripts, moved.assignments, 'b', 'first', 0, folders);
    assert.deepEqual(reordered.scripts.map((script) => script.id), ['b', 'other', 'a', 'root']);
    assert.deepEqual(scripts.map((script) => script.id), ['root', 'a', 'other', 'b']);
  });
});