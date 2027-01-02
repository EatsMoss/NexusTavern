import assert from 'node:assert/strict';
import test from 'node:test';
import { readFileSync } from 'node:fs';
import { buildVirtualTreeLayout, findVirtualTreeRow, computeVirtualTreeRevealScroll } from '../src/ui/molecules/VirtualTree/virtualTreeMath.js';
import { applyWorldOrganizationAction } from '../src/core/worlds/worldOrganizationActions.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('finds offscreen nested groups and scrolls only enough to reveal their header', () => {
  const layout = buildVirtualTreeLayout([
    ...Array.from({ length: 3000 }, (_, uid) => ({ key: `entry:${uid}` })),
    { key: 'section:s', open: true, children: [{ key: 'folder:f', open: true, children: [] }] },
  ]);
  const row = findVirtualTreeRow(layout, 'folder:f');
  assert.equal(row.top, layout.rows[3000].top + layout.rows[3000].bodyOffset);
  const scrollTop = computeVirtualTreeRevealScroll(row, 0, 640);
  assert.equal(scrollTop + 640, row.top + row.height);
  assert.equal(computeVirtualTreeRevealScroll(row, scrollTop, 640), scrollTop);
  assert.equal(computeVirtualTreeRevealScroll(row, row.top + 100, 640), row.top);
  assert.equal(computeVirtualTreeRevealScroll(row, 0, 640, 20), scrollTop + 20);
  assert.equal(findVirtualTreeRow(layout, 'missing'), null);
});

test('new nested folders expand only their parent section without mutating the original', () => {
  const org = { sections: [{ id: 's1', title: 'First', collapsed: true }, { id: 's2', title: 'Second', collapsed: true }] };
  const result = applyWorldOrganizationAction(org, { type: 'create', kind: 'folder', title: 'New folder', sectionId: 's1' });
  assert.equal(result.sections[0].collapsed, false);
  assert.equal(result.sections[1].collapsed, true);
  assert.equal(org.sections[0].collapsed, true);
  assert.equal(result.folders[0].sectionId, 's1');
});

test('created groups use an explicit reveal request and reset filters; renamed groups do not trigger scrolling', () => {
  const panel = read('src/features/worlds/JournalTomePanel.jsx');
  const page = read('src/features/worlds/JournalBookView.jsx');
  const tree = read('src/features/worlds/JournalEntryTree.jsx');
  assert.match(panel, /if \(!organizationModal.id\)\s*\{/);
  assert.match(panel, /find\(\(group\) => !previousIds.has\(group.id\)\)/);
  assert.match(panel, /setRevealGroup\(\{ bookName: saved.name, key:/);
  assert.match(page, /if \(!revealGroup\) return;\s*setQuery\(''\);\s*setFilterId\('all'\)/);
  assert.match(tree, /revealRequest=\{revealRequest\}/);
  assert.match(read('src/ui/molecules/VirtualTree/VirtualTree.jsx'), /revealedRequest.current === revealRequest/);
  assert.match(read('src/ui/tokens/VirtualTreeShowcase.jsx'), /Reveal last entry/);
});

test('library creation clears search and reveals the matching folder header', () => {
  const panel = read('src/features/worlds/JournalTomePanel.jsx');
  const hub = read('src/features/worlds/JournalHubView.jsx');
  assert.match(panel, /if \(handleCreateLibraryFolder\(clean\)\)\s*\{\s*setBookQuery\(''\)/);
  assert.match(panel, /revealLibraryFolder=\{revealLibraryFolder\}/);
  assert.match(hub, /key: `folder:\$\{revealLibraryFolder.id\}`/);
  assert.match(hub, /revealRequest=\{folderRevealRequest\}/);
  assert.match(hub, /next.delete\(revealLibraryFolder.id\)/);
});

test('open book removes the tome top inset and library folder cards use the prompt manager spacing token', () => {
  const css = read('src/features/worlds/JournalTomePanel.css');
  assert.match(css, /\.bb-tome__body:has\(\.bb-journal-book\)\s*\{[^}]*padding-top: 0;/);
  assert.match(css, /\.bb-journal-folder-body\s*\{[^}]*display: flex;[^}]*flex-direction: column;[^}]*gap: var\(--bb-space-1, 4px\);/);
  assert.match(read('src/ui/organisms/PromptManager/PromptManager.css'), /\.bb-pm-group-body\s*\{[^}]*gap: 3px;/);
});