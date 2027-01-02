import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  serializeWorldBookComparable,
  buildCompactWorldDraft,
  applyWorldDraftToDiskBook,
  resolveAuthoritativeWorldDraft,
} from '../src/core/worlds/worldDraftHelpers.js';
import {
  mergeWorldBookOrganizationIntoExtra,
  extractWorldBookOrganization,
} from '../src/core/worlds/worldBookOrganization.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

test('worldDraftHelpers — unsaved lorebook edits persistence & Revert semantics', async (t) => {
  const baseEntries = [
    {
      uid: 0,
      key: ['Eldoria'],
      keysecondary: [],
      comment: 'Capital City',
      content: 'Original disk description of Eldoria.',
      constant: false,
      disable: false,
      order: 100,
    },
  ];
  const baseExtra = mergeWorldBookOrganizationIntoExtra(
    {},
    {
      libraryFolder: 'Fantasy',
      coverImage: '',
      sections: [{ id: 'sec_1', title: 'Regions', collapsed: false }],
      folders: [],
      entryPlacement: { '0': { sectionId: 'sec_1', folderId: null } },
    },
    [0],
  );
  const sampleDiskBook = {
    name: 'Eldoria',
    fileName: 'Eldoria.json',
    entries: baseEntries,
    rawBookExtra: baseExtra,
    organization: extractWorldBookOrganization(baseExtra, [0]),
  };

  await t.test('round-trips entry and organization edits across reloads/restarts without mutating disk book', () => {
    const cleanSnapshot = serializeWorldBookComparable(sampleDiskBook);

    const editedEntries = [
      {
        ...sampleDiskBook.entries[0],
        content: 'Edited lore text stored in session draft.',
        disable: true,
      },
    ];
    const editedExtra = mergeWorldBookOrganizationIntoExtra(
      sampleDiskBook.rawBookExtra,
      {
        sections: [
          { id: 'sec_1', title: 'Regions', collapsed: false },
          { id: 'sec_2', title: 'Factions', collapsed: false },
        ],
      },
      [0],
    );
    const editedBook = {
      ...sampleDiskBook,
      entries: editedEntries,
      rawBookExtra: editedExtra,
      organization: extractWorldBookOrganization(editedExtra, [0]),
    };

    const persistedDraft = buildCompactWorldDraft(editedBook, 1700000050000);
    assert.equal(sampleDiskBook.entries[0].content, 'Original disk description of Eldoria.');
    assert.equal(sampleDiskBook.entries[0].disable, false);

    // Simulate full server restart (localStorage empty, restored from server session.json)
    const afterRestart = resolveAuthoritativeWorldDraft({
      localRecord: null,
      serverDraft: persistedDraft,
      serverDraftUpdatedAtMs: persistedDraft.updatedAtMs,
    });
    assert.equal(afterRestart.source, 'server');
    assert.equal(afterRestart.needsLocalSync, true);

    const hydratedBook = applyWorldDraftToDiskBook(sampleDiskBook, afterRestart.draft);
    assert.equal(hydratedBook.entries[0].content, 'Edited lore text stored in session draft.');
    assert.equal(hydratedBook.entries[0].disable, true);
    assert.equal(hydratedBook.organization.sections.length, 2);
    assert.equal(hydratedBook.organization.libraryFolder, 'Fantasy', 'Preserves disk library metadata');
    assert.notEqual(serializeWorldBookComparable(hydratedBook), cleanSnapshot, 'Remains dirty so Revert is available');
  });

  await t.test('ignores UI-only collapse toggles in dirty comparison', () => {
    const cleanSnapshot = serializeWorldBookComparable(sampleDiskBook);
    const collapsedExtra = mergeWorldBookOrganizationIntoExtra(
      sampleDiskBook.rawBookExtra,
      {
        sections: [{ id: 'sec_1', title: 'Regions', collapsed: true }],
      },
      [0],
    );
    const collapsedBook = {
      ...sampleDiskBook,
      rawBookExtra: collapsedExtra,
      organization: extractWorldBookOrganization(collapsedExtra, [0]),
    };
    assert.equal(serializeWorldBookComparable(collapsedBook), cleanSnapshot);
  });

  await t.test('prevents stale drafts from resurrecting after Revert or Save tombstone', () => {
    const staleDraft = {
      bookName: 'Eldoria',
      entries: [],
      organization: {},
      updatedAtMs: 1000,
    };

    const revertedLocally = resolveAuthoritativeWorldDraft({
      localRecord: { cleared: true, updatedAtMs: 2000 },
      serverDraft: staleDraft,
      serverDraftUpdatedAtMs: 1000,
    });
    assert.equal(revertedLocally.draft, null);
    assert.equal(revertedLocally.needsServerSync, true);

    const revertedOnServer = resolveAuthoritativeWorldDraft({
      localRecord: staleDraft,
      serverDraft: null,
      serverDraftUpdatedAtMs: 3000,
    });
    assert.equal(revertedOnServer.draft, null);
    assert.equal(revertedOnServer.needsLocalSync, true);
  });

  await t.test('wires floating creation buttons on JournalHubView and Save/Revert/UnsavedChangesModal on open lorebook', () => {
    const hub = read('src/features/worlds/JournalHubView.jsx');
    const hubCss = read('src/features/worlds/JournalTomePanel.css');
    const bookView = read('src/features/worlds/JournalBookView.jsx');
    const tome = read('src/features/worlds/JournalTomePanel.jsx');

    const footerStart = hub.indexOf('<div className="bb-journal-hub__footer"');
    assert.ok(footerStart > 0);
    const footer = hub.slice(footerStart, hub.indexOf('{dragState &&', footerStart));
    assert.match(footer, /icon="folderPlus"[\s\S]*?aria-label="Create folder"/);
    assert.match(footer, /emphasis="filled"[\s\S]*?icon="plusSquare"[\s\S]*?aria-label="Create a new lorebook"/);
    assert.ok(footer.indexOf('icon="folderPlus"') < footer.indexOf('icon="plusSquare"'));
    assert.match(hubCss, /\.bb-journal-hub__footer\s*\{[^}]*position: sticky;[^}]*bottom: 0;[^}]*margin-top: auto;/);

    assert.match(bookView, /aria-label="Revert unsaved edits"/);
    assert.match(bookView, /icon="save"/);
    assert.match(bookView, /subtitle=\{isDirty \? 'Unsaved edits' : ''\}/);
    assert.match(tome, /<UnsavedChangesModal[\s\S]*?title="Unsaved Lorebook Changes"/);
  });
});
