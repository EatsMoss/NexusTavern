import assert from 'node:assert/strict';
import test from 'node:test';
import {
  LORE_ACTIVATION_REASON,
  analyzeLoreEntryKeys,
  buildLoreActivationIndex,
  checkLorePhraseRequirement,
  evaluateLoreActivation,
  loreActivationKeyOf,
} from '../src/core/lore/activation.js';
import { tokenizeLoreText } from '../src/core/lore/tokenizer.js';

function baseEntry(overrides = {}) {
  return {
    uid: 1,
    comment: 'Piano room',
    key: ['piano'],
    content: 'An old upright piano stands in the corner.',
    ...overrides,
  };
}

test('policy B blocks disabled, empty, constant, probability and delayUntilRecursion entries', () => {
  assert.deepEqual(evaluateLoreActivation(null), {
    allowed: false,
    reason: LORE_ACTIVATION_REASON.EMPTY_CONTENT,
  });
  assert.deepEqual(evaluateLoreActivation(baseEntry({ disable: true })), {
    allowed: false,
    reason: LORE_ACTIVATION_REASON.DISABLED,
  });
  assert.deepEqual(evaluateLoreActivation(baseEntry({ enabled: false, disable: undefined })), {
    allowed: false,
    reason: LORE_ACTIVATION_REASON.DISABLED,
  });
  assert.deepEqual(evaluateLoreActivation(baseEntry({ content: '   ' })), {
    allowed: false,
    reason: LORE_ACTIVATION_REASON.EMPTY_CONTENT,
  });
  assert.deepEqual(evaluateLoreActivation(baseEntry({ constant: true })), {
    allowed: false,
    reason: LORE_ACTIVATION_REASON.CONSTANT,
  });
  assert.deepEqual(evaluateLoreActivation(baseEntry({ probability: 0 })), {
    allowed: false,
    reason: LORE_ACTIVATION_REASON.PROBABILITY,
  });
  assert.deepEqual(evaluateLoreActivation(baseEntry({ useProbability: true, probability: 75 })), {
    allowed: false,
    reason: LORE_ACTIVATION_REASON.PROBABILITY,
  });
  assert.deepEqual(
    evaluateLoreActivation(baseEntry({ useProbability: false, probability: 0 }), {
      queryTerms: ['piano'],
    }),
    { allowed: true, reason: '' },
  );
  assert.deepEqual(evaluateLoreActivation(baseEntry({ delayUntilRecursion: true })), {
    allowed: false,
    reason: LORE_ACTIVATION_REASON.DELAY,
  });
  assert.deepEqual(evaluateLoreActivation(baseEntry({ delayUntilRecursion: 2 })), {
    allowed: false,
    reason: LORE_ACTIVATION_REASON.DELAY,
  });
});

test('policy B delegates characterFilter and triggers to classic scanner rules', () => {
  const onlyNoelle = baseEntry({
    characterFilter: { isExclude: false, names: ['Noelle'], tags: [] },
  });
  assert.deepEqual(evaluateLoreActivation(onlyNoelle, { charName: 'Susie', queryTerms: ['piano'] }), {
    allowed: false,
    reason: LORE_ACTIVATION_REASON.FILTERED,
  });
  assert.deepEqual(evaluateLoreActivation(onlyNoelle, { charName: 'Noelle', queryTerms: ['piano'] }), {
    allowed: true,
    reason: '',
  });

  const swipeOnly = baseEntry({ triggers: ['swipe'] });
  assert.deepEqual(
    evaluateLoreActivation(swipeOnly, { generationType: 'normal', queryTerms: ['piano'] }),
    { allowed: false, reason: LORE_ACTIVATION_REASON.FILTERED },
  );
  assert.deepEqual(
    evaluateLoreActivation(swipeOnly, { generationType: 'swipe', queryTerms: ['piano'] }),
    { allowed: true, reason: '' },
  );
});

test('multiword keys require AND across every term so authorial traps do not invert', () => {
  const ritual = baseEntry({
    comment: 'Hidden ritual',
    key: ['piano chalk grave'],
    content: 'The hidden ritual under the piano.',
  });

  assert.deepEqual(analyzeLoreEntryKeys(ritual), {
    singleTerms: [],
    phrases: [['piano', 'chalk', 'grave']],
  });

  for (const partial of [
    'The piano stood in the corner',
    'She bought chalk and walked past the grave',
  ]) {
    const queryTerms = tokenizeLoreText(partial);
    assert.equal(checkLorePhraseRequirement(ritual, queryTerms).blocked, true);
    assert.deepEqual(evaluateLoreActivation(ritual, { queryTerms }), {
      allowed: false,
      reason: LORE_ACTIVATION_REASON.PHRASE,
    });
  }

  const fullTerms = tokenizeLoreText('She whispered piano chalk grave at midnight.');
  assert.equal(checkLorePhraseRequirement(ritual, fullTerms).blocked, false);
  assert.deepEqual(evaluateLoreActivation(ritual, { queryTerms: fullTerms }), {
    allowed: true,
    reason: '',
  });

  // Keyless entries and entries that also carry a single-word key are not phrase traps.
  assert.deepEqual(evaluateLoreActivation(baseEntry({ key: [] }), { queryTerms: ['corner'] }), {
    allowed: true,
    reason: '',
  });
  assert.deepEqual(
    evaluateLoreActivation(baseEntry({ key: ['piano', 'piano chalk grave'] }), {
      queryTerms: ['corner'],
    }),
    { allowed: true, reason: '' },
  );
});

test('activation index supports books, wrapped rows, bare entries and Maps', () => {
  const books = [
    {
      name: 'Delta',
      entries: [
        baseEntry({ uid: 10 }),
        baseEntry({ uid: 11, probability: 0 }),
      ],
    },
  ];
  const fromBooks = buildLoreActivationIndex(books, { queryTerms: ['piano'] });
  assert.equal(loreActivationKeyOf('Delta', 10), 'Delta::10');
  assert.equal(fromBooks.get('Delta::10')?.allowed, true);
  assert.equal(fromBooks.get('Delta::11')?.reason, LORE_ACTIVATION_REASON.PROBABILITY);

  const fromRows = buildLoreActivationIndex(
    [{ bookName: 'Aux', entry: baseEntry({ uid: 3, constant: true }) }],
    { queryTerms: ['piano'] },
  );
  assert.equal(fromRows.get('Aux::3')?.reason, LORE_ACTIVATION_REASON.CONSTANT);

  const fromMap = buildLoreActivationIndex(
    new Map([['Custom::7', baseEntry({ uid: 7 })]]),
    { queryTerms: ['piano'] },
  );
  assert.equal(fromMap.get('Custom::7')?.allowed, true);
});

test('selective secondary key logic blocks mismatched queries in activation gates', () => {
  const notAnySnowgrave = baseEntry({
    selective: true,
    selectiveLogic: 1, // NOT_ANY
    keysecondary: ['snowgrave'],
  });
  assert.deepEqual(
    evaluateLoreActivation(notAnySnowgrave, { queryTerms: ['piano'], queryText: 'normal piano scene' }),
    { allowed: true, reason: '' },
  );
  assert.deepEqual(
    evaluateLoreActivation(notAnySnowgrave, { queryTerms: ['piano', 'snowgrave'], queryText: 'snowgrave piano scene' }),
    { allowed: false, reason: LORE_ACTIVATION_REASON.SELECTIVE },
  );
});
