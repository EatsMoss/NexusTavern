import assert from 'node:assert/strict';
import test from 'node:test';
import {
  WI_SELECTIVE_LOGIC,
  WI_POSITION,
} from '../src/core/worlds/worldInfoModel.js';
import {
  parseWorldBookDocument,
  serializeWorldBookDocument,
} from '../src/core/worlds/worldInfoSerializer.js';
import {
  matchWorldInfoKey,
  runWorldInfoEngine,
} from '../src/core/worlds/worldInfoEngine.js';
import {
  extractWorldBookOrganization,
  mergeWorldBookOrganizationIntoExtra,
  groupWorldsByLibraryFolder,
  buildWorldEntryHierarchy,
} from '../src/core/worlds/worldBookOrganization.js';

test('lossless ST world document round-trip preserves unknown extension fields', () => {
  const rawSt = {
    originalData: { author: 'STUser' },
    entries: {
      '0': {
        uid: 0,
        key: ['spire', 'observatory'],
        keysecondary: ['night'],
        comment: 'Astral Spire',
        content: 'The spire hums at midnight.',
        constant: false,
        selective: true,
        selectiveLogic: WI_SELECTIVE_LOGIC.AND_ANY,
        order: 80,
        position: WI_POSITION.AT_DEPTH,
        depth: 3,
        role: 0,
        customThirdPartyField: { foo: 42 },
      },
    },
  };

  const parsed = parseWorldBookDocument(rawSt);
  assert.equal(parsed.entries.length, 1);
  assert.deepEqual(parsed.entries[0].rawExtra, { customThirdPartyField: { foo: 42 } });

  const reserialized = serializeWorldBookDocument(parsed.entries, parsed.rawBookExtra);
  assert.deepEqual(reserialized.originalData, { author: 'STUser' });
  assert.deepEqual(reserialized.entries['0'].customThirdPartyField, { foo: 42 });
  assert.equal(reserialized.entries['0'].depth, 3);
  assert.equal(reserialized.entries['0'].position, WI_POSITION.AT_DEPTH);
});

test('matchWorldInfoKey handles Cyrillic/Unicode whole words and regex keys cleanly', () => {
  assert.equal(
    matchWorldInfoKey('Мы вошли в замок на рассвете.', 'замок', { matchWholeWords: true }),
    true,
  );
  assert.equal(
    matchWorldInfoKey('Старый замочек висел на двери.', 'замок', { matchWholeWords: true }),
    false,
  );
  assert.equal(
    matchWorldInfoKey('Vault 13 opened.', '/vault\\s+\\d+/i', { matchWholeWords: true }),
    true,
  );
});

test('runWorldInfoEngine resolves secondary logic, multi-step recursion, and inclusion groups', () => {
  const books = [
    {
      name: 'Eldoria',
      source: 'global',
      entries: [
        {
          uid: 1,
          comment: 'Crimson Seal',
          key: ['crimson seal'],
          keysecondary: ['broken'],
          selective: true,
          selectiveLogic: WI_SELECTIVE_LOGIC.NOT_ANY,
          content: 'The Crimson Seal guards the Archmage Vault.',
          order: 50,
        },
        {
          uid: 2,
          comment: 'Archmage Vault (Triggered by recursion)',
          key: ['archmage vault'],
          content: 'Inside the vault lies the Starlight Crown.',
          order: 60,
        },
        {
          uid: 3,
          comment: 'Weather A',
          key: ['crown'],
          group: 'weather',
          groupOverride: false,
          groupWeight: 10,
          content: 'Rain falls softly.',
          order: 70,
        },
        {
          uid: 4,
          comment: 'Weather B (Prioritized)',
          key: ['starlight crown'],
          group: 'weather',
          groupOverride: true,
          groupWeight: 10,
          content: 'Aurora fills the sky.',
          order: 90,
        },
      ],
    },
  ];

  // Blocked by NOT_ANY when "broken" is present
  const blockedScan = runWorldInfoEngine({
    books,
    scanSettings: { scanDepth: 4, recursive: true, maxRecursionSteps: 3 },
    messages: ['They found the crimson seal, but it was already broken.'],
  });
  assert.equal(blockedScan.activated.length, 0);

  // Fires entry #1 -> recursion step 1 fires #2 -> recursion step 2 fires group "weather" (#4 wins override)
  const chainScan = runWorldInfoEngine({
    books,
    scanSettings: { scanDepth: 4, recursive: true, maxRecursionSteps: 3 },
    messages: ['She touched the intact crimson seal on the door.'],
  });
  assert.deepEqual(
    chainScan.activated.map((x) => x.entry.uid),
    [1, 2, 4],
  );
  assert.equal(chainScan.activated[1].recursionStep, 1);
  assert.equal(chainScan.activated[2].recursionStep, 2);
});

test('runWorldInfoEngine enforces delay, sticky, and cooldown across chat turns', () => {
  const books = [
    {
      name: 'Timers',
      entries: [
        {
          uid: 10,
          comment: 'Berserk Aura',
          key: ['berserk'],
          sticky: 2,
          cooldown: 1,
          delay: 2,
          content: 'Berserk state active!',
        },
      ],
    },
  ];

  // Turn 1 (< delay 2): blocked
  assert.equal(
    runWorldInfoEngine({ books, scanSettings: { scanDepth: 1 }, messages: ['berserk'] }).activated
      .length,
    0,
  );

  // Turn 2: triggers on keyword (turn index 1)
  assert.equal(
    runWorldInfoEngine({
      books,
      scanSettings: { scanDepth: 1 },
      messages: ['hello', 'berserk'],
    }).activated.length,
    1,
  );

  // Turn 3 & 4: stays active via Sticky=2 even without keyword in scanDepth=1
  const stickyTurn = runWorldInfoEngine({
    books,
    scanSettings: { scanDepth: 1 },
    messages: ['hello', 'berserk', 'calm breath', 'looking around'],
  });
  assert.equal(stickyTurn.activated.length, 1);
  assert.equal(stickyTurn.activated[0].triggerReason, 'sticky');

  // Turn 5 (cooldown=1 after sticky ends): blocked even if keyword is repeated!
  const cooldownTurn = runWorldInfoEngine({
    books,
    scanSettings: { scanDepth: 1 },
    messages: ['hello', 'berserk', 'calm breath', 'looking around', 'berserk again!'],
  });
  assert.equal(cooldownTurn.activated.length, 0);
});

test('worldBookOrganization stores coverImage, libraryFolder, sections & nested folders inside ST JSON losslessly', () => {
  const baseRaw = {
    originalData: { author: 'STUser' },
    extensions: { thirdPartyPlugin: { keepMe: true } },
    entries: {
      '0': { uid: 0, comment: 'Hero A', key: ['hero'], content: 'Main protagonist.' },
      '1': { uid: 1, comment: 'Tavern', key: ['tavern'], content: 'Old inn.' },
      '2': { uid: 2, comment: 'Prologue Note', key: ['prologue'], content: 'Chapter intro.' },
    },
  };

  const parsed = parseWorldBookDocument(baseRaw);
  const mergedExtra = mergeWorldBookOrganizationIntoExtra(
    parsed.rawBookExtra,
    {
      libraryFolder: 'Dark Fantasy',
      coverImage: 'data:image/webp;base64,UklGRh4AAABXRUJQVlA4TBEAAAAvAAAAAAfQ//73v/+BiOh/AAA=',
      sections: [{ id: 'sec_ch1', title: 'Chapter 1', collapsed: false }],
      folders: [
        { id: 'fld_heroes', title: 'Main Heroes', sectionId: 'sec_ch1', collapsed: false },
        { id: 'fld_locs', title: 'Locations', sectionId: null, collapsed: true },
      ],
      entryPlacement: {
        '0': { sectionId: 'sec_ch1', folderId: 'fld_heroes' },
        '1': { sectionId: null, folderId: 'fld_locs' },
        '2': { sectionId: 'sec_ch1', folderId: null },
        '999': { sectionId: 'sec_ch1', folderId: 'fld_heroes' }, // orphan uid -> auto-pruned
      },
    },
    parsed.entries.map((e) => e.uid),
  );

  const stJson = serializeWorldBookDocument(parsed.entries, mergedExtra);
  assert.deepEqual(stJson.originalData, { author: 'STUser' });
  assert.deepEqual(stJson.extensions.thirdPartyPlugin, { keepMe: true });
  assert.equal(stJson.extensions.nexustavern.libraryFolder, 'Dark Fantasy');
  assert.equal(stJson.extensions.nexustavern.entryPlacement['999'], undefined);

  const reparsed = parseWorldBookDocument(stJson);
  const org = extractWorldBookOrganization(
    reparsed.rawBookExtra,
    reparsed.entries.map((e) => e.uid),
  );
  const tree = buildWorldEntryHierarchy(reparsed.entries, org);

  assert.equal(tree.sections.length, 1);
  assert.equal(tree.sections[0].title, 'Chapter 1');
  assert.equal(tree.sections[0].folders.length, 1);
  assert.equal(tree.sections[0].folders[0].entries[0].comment, 'Hero A');
  assert.equal(tree.sections[0].entries[0].comment, 'Prologue Note');
  assert.equal(tree.rootFolders.length, 1);
  assert.equal(tree.rootFolders[0].entries[0].comment, 'Tavern');
  assert.equal(tree.rootEntries.length, 0);

  const libGroups = groupWorldsByLibraryFolder(
    [{ name: 'Eldoria', libraryFolder: org.libraryFolder }, { name: 'LooseWorld', libraryFolder: '' }],
    ['Empty Sci-Fi'],
  );
  assert.deepEqual(
    libGroups.folders.map((f) => f.name),
    ['Dark Fantasy', 'Empty Sci-Fi'],
  );
  assert.equal(libGroups.rootWorlds.length, 1);
});
