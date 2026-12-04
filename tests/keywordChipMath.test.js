import assert from 'node:assert/strict';
import test from 'node:test';
import {
  inspectKeywordToken,
  splitKeywordInputTokens,
  mergeUniqueKeywords,
  shouldCommitDraftOnComma,
} from '../src/ui/molecules/KeywordChipInput/keywordChipMath.js';
import { resolveLoreEntryDisplayTitle } from '../src/ui/molecules/LoreEntryRow/loreEntryRowMath.js';

test('inspectKeywordToken distinguishes plain keywords, valid regex, and broken regex', () => {
  const plain = inspectKeywordToken('Silver Keep');
  assert.equal(plain.isRegex, false);
  assert.equal(plain.valid, true);

  const validRx = inspectKeywordToken('/\\bsilver\\s+keep\\b/iu');
  assert.equal(validRx.isRegex, true);
  assert.equal(validRx.valid, true);
  assert.equal(validRx.pattern, '\\bsilver\\s+keep\\b');
  assert.equal(validRx.flags, 'iu');

  const brokenRx = inspectKeywordToken('/([a-z+/i');
  assert.equal(brokenRx.isRegex, true);
  assert.equal(brokenRx.valid, false);
  assert.ok(brokenRx.error.length > 0);

  // Slash paths without valid flags are treated as normal plain strings
  const slashPath = inspectKeywordToken('/usr/local/bin');
  assert.equal(slashPath.isRegex, false);
  assert.equal(slashPath.valid, true);
});

test('splitKeywordInputTokens splits commas and newlines while keeping regex quantifier commas intact', () => {
  const tokens = splitKeywordInputTokens(
    'eldoria, /\\bchapter\\s+\\d{1,3}\\b/i, "high tower"\ncrimson seal',
  );
  assert.deepEqual(tokens, [
    'eldoria',
    '/\\bchapter\\s+\\d{1,3}\\b/i',
    '"high tower"',
    'crimson seal',
  ]);
});

test('shouldCommitDraftOnComma waits inside unclosed regex quantifiers and commits otherwise', () => {
  assert.equal(shouldCommitDraftOnComma('dragon,'), true);
  assert.equal(shouldCommitDraftOnComma('/\\d{1,'), false);
  assert.equal(shouldCommitDraftOnComma('/\\d{1,3}/i,'), true);
  assert.equal(shouldCommitDraftOnComma('escaped\\,'), false);
});

test('mergeUniqueKeywords deduplicates preserving insertion order', () => {
  const res = mergeUniqueKeywords(['Eldoria', 'Vane'], 'Vane, Astral Spire, Eldoria');
  assert.deepEqual(res.values, ['Eldoria', 'Vane', 'Astral Spire']);
  assert.equal(res.addedCount, 1);
});

test('resolveLoreEntryDisplayTitle falls back to primary keys when ST comment is blank', () => {
  assert.deepEqual(
    resolveLoreEntryDisplayTitle({ title: 'The Astral Observatory', keys: ['observatory'] }),
    { text: 'The Astral Observatory', fromKeys: false },
  );
  assert.deepEqual(
    resolveLoreEntryDisplayTitle({ title: '   ', keys: ['observatory', 'starlight', 'telescope'] }),
    { text: 'observatory, starlight +1', fromKeys: true },
  );
  assert.deepEqual(
    resolveLoreEntryDisplayTitle({ title: '', keys: [], fallbackIndex: 4 }),
    { text: 'Untitled Entry #5', fromKeys: true },
  );
});
