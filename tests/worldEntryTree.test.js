import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { buildWorldEntryHierarchy, extractWorldBookOrganization, mergeWorldBookOrganizationIntoExtra } from '../src/core/worlds/worldBookOrganization.js';
import { buildWorldEntryTree, moveWorldTreeNode } from '../src/core/worlds/worldEntryTree.js';
import { buildVirtualTreeLayout, measureVirtualTreeSlots } from '../src/ui/molecules/VirtualTree/virtualTreeMath.js';
import { serializeWorldBookDocument, parseWorldBookDocument } from '../src/core/worlds/worldInfoSerializer.js';

const entries = [0, 1, 2, 3].map((uid) => ({ uid, order: 100 + uid, displayIndex: uid,
  content: `Content ${uid}`, rawExtra: { custom: uid } }));
const organization = {
  sections: [{ id: 's1', title: 'First' }, { id: 's2', title: 'Second' }],
  folders: [{ id: 'f1', title: 'Nested', sectionId: 's1' }, { id: 'f2', title: 'Root' }],
  entryPlacement: { 0: { folderId: 'f1' }, 1: { sectionId: 's1' }, 2: { folderId: 'f2' } },
};
const tree = (org) => buildWorldEntryTree(buildWorldEntryHierarchy(entries, org), org.treeOrder);

test('entry transfers update placements across folders, sections and root without changing content or priorities', () => {
  const before = structuredClone(entries);
  let org = moveWorldTreeNode(entries, organization, 'folder:f1', 0, 'folder:f2', 1);
  assert.deepEqual(org.entryPlacement['0'], { sectionId: null, folderId: 'f2' });
  assert.deepEqual(tree(org).find((node) => node.key === 'folder:f2').children.map((node) => node.key), ['entry:2', 'entry:0']);
  org = moveWorldTreeNode(entries, org, 'folder:f2', 1, 'section:s2', 0);
  assert.deepEqual(org.entryPlacement['0'], { sectionId: 's2', folderId: null });
  org = moveWorldTreeNode(entries, org, 'section:s2', 0, 'root', 0);
  assert.equal(org.entryPlacement['0'], undefined);
  assert.equal(tree(org)[0].key, 'entry:0');
  assert.deepEqual(entries, before);
});

test('folder transfers carry every entry and preserve mixed sibling order', () => {
  let org = moveWorldTreeNode(entries, organization, 'section:s1', 0, 'section:s2', 0);
  assert.equal(org.folders.find((folder) => folder.id === 'f1').sectionId, 's2');
  assert.deepEqual(org.entryPlacement['0'], { sectionId: 's2', folderId: 'f1' });
  org = moveWorldTreeNode(entries, org, 'section:s2', 0, 'root', 1);
  assert.equal(tree(org)[1].key, 'folder:f1');
  assert.deepEqual(org.entryPlacement['0'], { sectionId: null, folderId: 'f1' });
  org = moveWorldTreeNode(entries, org, 'root', 4, 'root', 1);
  assert.deepEqual(tree(org).map((node) => node.key), ['section:s1', 'entry:3', 'folder:f1', 'section:s2', 'folder:f2']);
});

test('sections reorder with their descendants; illegal nesting and stale indices are rejected', () => {
  const org = moveWorldTreeNode(entries, organization, 'root', 0, 'root', 1);
  assert.deepEqual(org.sections.map((section) => section.id), ['s2', 's1']);
  assert.equal(tree(org)[1].children[0].children[0].entry.uid, 0);
  for (const args of [
    ['root', 0, 'section:s2', 0], ['section:s1', 0, 'folder:f2', 0],
    ['section:s1', 0, 'folder:f1', 0], ['missing', 0, 'root', 0],
    ['root', -1, 'root', 0], ['root', 0, 'root', 999],
  ]) assert.equal(moveWorldTreeNode(entries, organization, ...args), null);
});

test('mixed order survives native lorebook serialization and prunes stale metadata', () => {
  const org = moveWorldTreeNode(entries, organization, 'root', 3, 'root', 0);
  const extra = mergeWorldBookOrganizationIntoExtra({ vendor: { keep: true }, extensions: { other: 42 } }, org, entries.map((entry) => entry.uid));
  const parsed = parseWorldBookDocument(serializeWorldBookDocument(entries, extra));
  const loaded = extractWorldBookOrganization(parsed.rawBookExtra, parsed.entries.map((entry) => entry.uid));
  assert.deepEqual(tree(loaded).map((node) => node.key), tree(org).map((node) => node.key));
  assert.deepEqual(parsed.rawBookExtra.vendor, { keep: true });
  assert.equal(parsed.rawBookExtra.extensions.other, 42);
  const cleaned = extractWorldBookOrganization({ extensions: { nexustavern: {
    ...org, treeOrder: [...org.treeOrder, 'entry:999', 'folder:missing', 'entry:3', null],
  } } }, entries.map((entry) => entry.uid));
  assert.deepEqual(cleaned.treeOrder, org.treeOrder);
});

test('virtual drag geometry includes all 3,000 logical rows and nested empty drop targets', () => {
  const layout = buildVirtualTreeLayout([
    { key: 'section:s', open: true, children: [
      { key: 'folder:f', open: true, emptyBodyHeight: 42, children: [] },
      ...Array.from({ length: 3000 }, (_, uid) => ({ key: `entry:${uid}` })),
    ] },
  ]);
  const metrics = measureVirtualTreeSlots(layout, { top: -1000, left: 20, width: 400 });
  assert.equal(metrics.get('section:s').rects.length, 3001);
  assert.equal(metrics.get('folder:f').containerRect.height, 42);
  assert.equal(metrics.get('section:s').rects[0].height, 94);
  const scrolled = measureVirtualTreeSlots(layout, { top: -2000, left: 20, width: 400 });
  assert.equal(metrics.get('section:s').rects[2500].top - scrolled.get('section:s').rects[2500].top, 1000);
});

test('lorebooks share the prompt manager drag hook and preserve sources with virtual slots', () => {
  const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
  const view = read('src/features/worlds/JournalEntryTree.jsx');
  assert.match(view, /useSortableTreeDrag\(/);
  assert.match(view, /computeVerticalSlotDisplacement\(/);
  assert.match(view, /computeDropIndicatorBox\(/);
  assert.match(view, /metricsRef.current\?\.\(\)/);
  assert.match(view, /disabled = isFiltered \|\| multiSelect \|\| loading/);
  assert.doesNotMatch(view, /onDragStart|onDrop=/);
});