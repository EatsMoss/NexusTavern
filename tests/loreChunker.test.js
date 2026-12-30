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
    respectStructuralBreaks: true,
  });
  assert.deepEqual(normalizeChunkerConfig({ targetTokens: 1, maxTokens: 999999 }), {
    targetTokens: 32,
    maxTokens: 8000,
    respectStructuralBreaks: true,
  });
  assert.deepEqual(normalizeChunkerConfig({ targetTokens: 'abc' }), DEFAULT_CHUNKER_CONFIG);
  assert.equal(normalizeChunkerConfig({ respectStructuralBreaks: false }).respectStructuralBreaks, false);
  assert.equal(normalizeChunkerConfig({ respectStructuralBreaks: 'false' }).respectStructuralBreaks, true);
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

test('structural sections keep XML wrappers and never merge adjacent chapter bodies', () => {
  const content = 'Preface.\n<CHAPTER_4>\nNoelle lived here.\n</CHAPTER_4>\n<CHAPTER_5>\nSusie worked there.\n</CHAPTER_5>\nEpilogue.';
  const passages = chunkLoreEntry({ content });
  assert.deepEqual(passages.map((passage) => passage.text), [
    'Preface.', '<CHAPTER_4>\nNoelle lived here.\n</CHAPTER_4>',
    '<CHAPTER_5>\nSusie worked there.\n</CHAPTER_5>', 'Epilogue.',
  ]);
  assert.equal(collapse(passages.map((passage) => passage.text).join(' ')), collapse(content));
  assert.deepEqual(passages.map((passage) => passage.position), [0, 1, 2, 3]);
  assert.equal(chunkLoreEntry({ content }, { respectStructuralBreaks: false }).length, 1);
});

test('Markdown headings and every supported rule begin independent structural sections', () => {
  for (const marker of ['# Section', '### Section', '###### Section', '===', '---', '***', '  <ns:CHAPTER_4+part>  ']) {
    const content = `First section.\n${marker}\nSecond section.`;
    const passages = chunkLoreEntry({ content });
    assert.deepEqual(passages.map((passage) => passage.text), ['First section.', `${marker.trimStart()}\nSecond section.`]);
    assert.equal(collapse(passages.map((passage) => passage.text).join(' ')), collapse(content));
  }
});

test('inline tags, attributed tags, list items and invalid headings are not structural boundaries', () => {
  for (const line of ['Text <CHAPTER_4> here.', '<CHAPTER_4 id="4">', '<CHAPTER_4/>',
    '- List item', '--', '**', '==', '#NoSpace', '####### Too many', '<4_CHAPTER>']) {
    const content = `First section.\n${line}\nSecond section.`;
    assert.deepEqual(chunkLoreEntry({ content }).map((passage) => passage.text), [content]);
  }
});

test('structural slicing is CRLF-equivalent and preserves consecutive or empty sections', () => {
  const content = '\n\n### One\n### Two\n<EMPTY>\n</EMPTY>\n---\n***\n\n### Three\nFinal.';
  const passages = chunkLoreEntry({ content });
  assert.deepEqual(chunkLoreEntry({ content: content.replaceAll('\n', '\r\n') }), passages);
  assert.deepEqual(passages.map((passage) => passage.text), [
    '### One', '### Two', '<EMPTY>\n</EMPTY>', '---', '***', '### Three\nFinal.',
  ]);
  assert.equal(collapse(passages.map((passage) => passage.text).join(' ')), collapse(content));
});

test('large structural sections retain the hard ceiling, source order and facet metadata', () => {
  const content = ['### First', 'Noelle lived here. '.repeat(250), '### Second',
    'Она работала здесь. '.repeat(250)].join('\n');
  const chunks = chunkWorldBook({ name: 'Monolith', entries: [{ uid: 7, content }] }, {
    targetTokens: 64, maxTokens: 128,
  });
  assert.ok(chunks.length > 2);
  assert.ok(chunks.every((chunk) => chunk.tokens <= 128 && chunk.facets));
  assert.ok(chunks.every((chunk) => !(chunk.text.includes('lived') && chunk.text.includes('работала'))));
  assert.equal(collapse(chunks.map((chunk) => chunk.text).join(' ')), collapse(content));
  assert.deepEqual(chunks.map((chunk) => chunk.id), chunks.map((_, index) => `c${index}`));
  assert.deepEqual(chunks.map((chunk) => chunk.position), chunks.map((_, index) => index));
});

test('plain entries keep identical passages with structural boundaries on or off', () => {
  const content = Array.from({ length: 12 }, (_, index) => paragraph(index)).join('\n\n');
  const config = { targetTokens: 64, maxTokens: 128 };
  assert.deepEqual(chunkLoreEntry({ content }, config), chunkLoreEntry({ content }, {
    ...config, respectStructuralBreaks: false,
  }));
});