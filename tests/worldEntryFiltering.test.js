import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { buildWorldEntryHierarchy, filterWorldEntryHierarchy } from '../src/core/worlds/worldBookOrganization.js';

describe('filtered lorebook hierarchy', () => {
  const entries = Array.from({ length: 6 }, (_, uid) => ({ uid, disable: uid === 1 }));
  const organization = {
    sections: [{ id: 's', title: 'Section', collapsed: true }, { id: 'empty', title: 'Empty' }],
    folders: [
      { id: 'nested', title: 'Nested', sectionId: 's', collapsed: true },
      { id: 'root', title: 'Root', sectionId: null, collapsed: true },
    ],
    entryPlacement: {
      0: { sectionId: 's', folderId: 'nested' },
      1: { sectionId: 's', folderId: 'nested' },
      2: { sectionId: 's', folderId: null },
      3: { sectionId: null, folderId: 'root' },
      4: { sectionId: null, folderId: 'root' },
    },
  };

  it('keeps matching nested, direct and root entries in order without mutating the source', () => {
    const hierarchy = buildWorldEntryHierarchy(entries, organization);
    const snapshot = structuredClone(hierarchy);
    const filtered = filterWorldEntryHierarchy(hierarchy, new Set([0, 2, 4, 5]));
    assert.equal(filtered.sections.length, 1);
    assert.deepEqual(filtered.sections[0].folders[0].entries.map((entry) => entry.uid), [0]);
    assert.deepEqual(filtered.sections[0].entries.map((entry) => entry.uid), [2]);
    assert.deepEqual(filtered.rootFolders[0].entries.map((entry) => entry.uid), [4]);
    assert.deepEqual(filtered.rootEntries.map((entry) => entry.uid), [5]);
    assert.equal(filtered.sections[0].totalEntriesCount, 3);
    assert.equal(filtered.sections[0].enabledEntriesCount, 2);
    assert.equal(filtered.sections[0].collapsed, true);
    assert.equal(filtered.sections[0].folders[0].collapsed, true);
    assert.equal(filtered.rootEntries[0], entries[5]);
    assert.deepEqual(hierarchy, snapshot);
  });

  it('hides nonmatching groups and returns no rows for an empty result', () => {
    const hierarchy = buildWorldEntryHierarchy(entries, organization);
    assert.deepEqual(filterWorldEntryHierarchy(hierarchy, new Set()), {
      sections: [], rootFolders: [], rootEntries: [],
    });
    const filtered = filterWorldEntryHierarchy(hierarchy, new Set([2]));
    assert.equal(filtered.sections[0].folders.length, 0);
    assert.equal(filtered.rootFolders.length, 0);
    assert.equal(filtered.rootEntries.length, 0);
  });

  it('connects filtering, temporary group expansion and memoized row selection', () => {
    const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
    const page = read('src/features/worlds/JournalBookView.jsx');
    const tree = read('src/features/worlds/JournalEntryTree.jsx');
    assert.match(page, /hierarchy=\{visibleHierarchy\}/);
    assert.match(page, /filterWorldEntryHierarchy\(hierarchy, new Set\(filteredEntries\.map/);
    assert.match(tree, /variant=\{node.kind\}[\s\S]*forceOpen=\{isFiltered\}/);
    assert.match(tree, /memo\(function JournalEntryItem/);
    assert.match(tree, /useMemo\(\(\) => estimateLoreTokens\(entry.content\), \[entry.content\]\)/);
    assert.match(tree, /selected=\{selectedUidSet.has\(Number\(node.entry.uid\)\)\}/);
    assert.doesNotMatch(tree, /selectedUids.includes/);
  });
});