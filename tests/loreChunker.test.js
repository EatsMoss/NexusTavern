import assert from 'node:assert/strict';
import test from 'node:test';
import {
  DEFAULT_CHUNKER_CONFIG,
  buildChunkIndexText,
  chunkLoreEntry,
  chunkWorldBook,
  chunkWorldBooks,
  normalizeChunkerConfig,
} from '../src/core/lore/chunker.js';
import { normalizeLoreToken, tokenizeLoreText } from '../src/core/lore/tokenizer.js';
import { estimateLoreTokens } from '../src/core/worlds/worldInfoModel.js';

const collapse = (text) => String(text).replace(/\s+/g, ' ').trim();

function paragraph(index, sentences = 4) {
  return Array.from({ length: sentences }, (_, i) => `Paragraph ${index} sentence ${i} describes the town.`).join(' ');
}

test('tokenizer folds diacritics and case while keeping cyrillic whole words', () => {
  assert.equal(normalizeLoreToken('Noëlle'), 'noelle');
  assert.equal(normalizeLoreToken('НОЭЛЬ'), 'ноэль');
  // Index terms additionally drop the common inflection endings, so `Ноэль` and `Ноэли`
  // share one term; both sides of a match go through the very same table.
  assert.deepEqual(tokenizeLoreText('Noëlle, Kris! Ноэль-Крис 42'), [
    'noelle',
    'kris',
    'ноэл',
    'крис',
    '42',
  ]);
  assert.deepEqual(tokenizeLoreText(''), []);
  assert.deepEqual(tokenizeLoreText('…!!??'), []);
});

test('chunker config is bounded and max never drops below target', () => {
  assert.deepEqual(normalizeChunkerConfig({}), DEFAULT_CHUNKER_CONFIG);
  assert.deepEqual(normalizeChunkerConfig({ targetTokens: 500, maxTokens: 100 }), {
    targetTokens: 500,
    maxTokens: 500,
  });
  assert.deepEqual(normalizeChunkerConfig({ targetTokens: 1, maxTokens: 999999 }), {
    targetTokens: 32,
    maxTokens: 8000,
  });
  assert.deepEqual(normalizeChunkerConfig({ targetTokens: 'abc' }), DEFAULT_CHUNKER_CONFIG);
});

test('long entries are sliced under the hard ceiling without losing text', () => {
  const content = Array.from({ length: 40 }, (_, i) => paragraph(i)).join('\n\n');
  const passages = chunkLoreEntry({ content }, { targetTokens: 150, maxTokens: 260 });

  assert.ok(passages.length > 1);
  for (const passage of passages) {
    assert.ok(estimateLoreTokens(passage.text) <= 260, 'passage exceeds maxTokens');
    assert.ok(passage.tokens === estimateLoreTokens(passage.text));
    assert.equal(passage.text, passage.text.trim());
  }
  assert.deepEqual(
    passages.map((p) => p.position),
    passages.map((_, index) => index),
  );
  assert.equal(collapse(passages.map((p) => p.text).join(' ')), collapse(content));
});

test('windows CRLF lorebooks are sliced on the same paragraph boundaries as LF', () => {
  const paragraphs = Array.from({ length: 6 }, (_, i) => `${paragraph(i)} P${i}`);
  const config = { targetTokens: 120, maxTokens: 300 };
  const lf = chunkLoreEntry({ content: paragraphs.join('\n\n') }, config);
  const crlf = chunkLoreEntry({ content: paragraphs.join('\r\n\r\n') }, config);

  assert.equal(crlf.length, lf.length);
  assert.deepEqual(
    crlf.map((p) => p.text.replace(/\r\n/g, '\n')),
    lf.map((p) => p.text),
  );
  for (const passage of crlf) {
    assert.equal(passage.text.includes('\r'), false, 'carriage returns must not leak into passages');
    assert.ok(estimateLoreTokens(passage.text) <= config.maxTokens);
  }
});

test('a single huge paragraph without punctuation still respects the ceiling', () => {
  const content = `word ${'blob '.repeat(6000)}`;
  const passages = chunkLoreEntry({ content }, { targetTokens: 200, maxTokens: 400 });
  assert.ok(passages.length > 1);
  for (const passage of passages) {
    assert.ok(estimateLoreTokens(passage.text) <= 400, 'hard cut exceeded maxTokens');
  }
  // A hard cut may fall inside a word, so exact whitespace is not preserved; no
  // character may be lost, and each passage must stay under the hard ceiling.
  assert.equal(
    passages.map((p) => p.text).join('').replace(/\s+/g, ''),
    content.replace(/\s+/g, ''),
  );
});

test('short entries stay a single passage and empty entries produce none', () => {
  assert.deepEqual(chunkLoreEntry({ content: 'Short note.' }), [
    { text: 'Short note.', tokens: estimateLoreTokens('Short note.'), position: 0 },
  ]);
  assert.deepEqual(chunkLoreEntry({ content: '   \n\n  ' }), []);
  assert.deepEqual(chunkLoreEntry(null), []);
});

test('world book chunking keeps anchors, skips disabled entries and numbers ids', () => {
  const book = {
    name: 'Deltarune',
    entries: [
      { uid: 7, comment: 'Noelle Holiday', content: 'Noelle is kind.', constant: true },
      { uid: 8, comment: 'Disabled', content: 'Should not appear.', disable: true },
      { uid: 9, comment: '', content: 'Nameless entry.', constant: false },
      { uid: 10, comment: 'Blank', content: '   ' },
    ],
  };
  const chunks = chunkWorldBook(book);

  assert.equal(chunks.length, 2);
  assert.equal(chunks[0].id, 'c0');
  assert.equal(chunks[1].id, 'c1');
  assert.equal(chunks[0].bookName, 'Deltarune');
  assert.equal(chunks[0].entryUid, 7);
  assert.equal(chunks[0].title, 'Noelle Holiday');
  assert.equal(chunks[0].isConstant, true);
  assert.equal(chunks[1].entryUid, 9);
  assert.equal(chunks[1].title, '');
  assert.equal(chunks[1].isConstant, false);
  assert.equal(buildChunkIndexText(chunks[0]), 'Noelle Holiday\nNoelle is kind.');
  assert.equal(buildChunkIndexText(chunks[1]), 'Nameless entry.');
});

test('several books share one flat, gap-free id space', () => {
  const chunks = chunkWorldBooks([
    { name: 'A', entries: [{ uid: 0, content: 'a' }, { uid: 1, content: 'b' }] },
    { name: 'B', entries: [{ uid: 0, content: 'c' }] },
  ]);
  assert.deepEqual(chunks.map((c) => c.id), ['c0', 'c1', 'c2']);
  assert.deepEqual(chunks.map((c) => c.bookName), ['A', 'A', 'B']);
});