import assert from 'node:assert/strict';
import test from 'node:test';
import { applyWorldOrganizationAction } from '../src/core/worlds/worldOrganizationActions.js';
import { buildWorldEntryHierarchy, mergeWorldBookOrganizationIntoExtra,
  extractWorldBookOrganization } from '../src/core/worlds/worldBookOrganization.js';

const organization = {
  sections: [{ id: 's', title: 'Section', collapsed: false }],
  folders: [{ id: 'f', title: 'Folder', sectionId: 's', collapsed: false }],
  entryPlacement: {
    0: { sectionId: 's', folderId: 'f' },
    1: { sectionId: 's', folderId: null },
  },
};

test('creates, renames and collapses groups with a storage round trip', () => {
  let org = applyWorldOrganizationAction(organization, {
    type: 'create', kind: 'folder', title: ' New Folder ', sectionId: 's',
  });
  const id = org.folders[1].id;
  assert.equal(org.folders[1].title, 'New Folder');
  assert.equal(org.folders[1].sectionId, 's');
  org = applyWorldOrganizationAction(org, { type: 'rename', kind: 'folder', id, title: 'Renamed' });
  org = applyWorldOrganizationAction(org, { type: 'collapse', kind: 'folder', id, collapsed: true });
  const extra = mergeWorldBookOrganizationIntoExtra({ custom: 42 }, org, [0, 1]);
  assert.equal(extra.custom, 42);
  const stored = extractWorldBookOrganization(JSON.parse(JSON.stringify(extra)));
  assert.equal(stored.folders[1].title, 'Renamed');
  assert.equal(stored.folders[1].collapsed, true);
  assert.equal(organization.folders.length, 1);
});

test('ungrouping a section retains its folder and moves direct entries to root', () => {
  const org = applyWorldOrganizationAction(organization, { type: 'ungroup', kind: 'section', id: 's' });
  const tree = buildWorldEntryHierarchy([{ uid: 0 }, { uid: 1 }], org);
  assert.equal(tree.sections.length, 0);
  assert.equal(tree.rootFolders[0].entries[0].uid, 0);
  assert.equal(tree.rootEntries[0].uid, 1);
});

test('ungrouping a folder retains its entries in the containing section', () => {
  const org = applyWorldOrganizationAction(organization, { type: 'ungroup', kind: 'folder', id: 'f' });
  const tree = buildWorldEntryHierarchy([{ uid: 0 }, { uid: 1 }], org);
  assert.deepEqual(tree.sections[0].allEntryUids, [0, 1]);
  assert.equal(tree.sections[0].folders.length, 0);
});

test('rejects empty names and stale groups rather than creating placeholders', () => {
  assert.throws(() => applyWorldOrganizationAction(organization,
    { type: 'create', kind: 'section', title: ' ' }), /name is required/);
  assert.throws(() => applyWorldOrganizationAction(organization,
    { type: 'rename', kind: 'folder', id: 'missing', title: 'Name' }), /no longer exists/);
});