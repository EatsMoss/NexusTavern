import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { toggleInlineWrap } from '../src/ui/organisms/MarkdownEditor/markdownEditTransforms.js';

describe('markdownEditTransforms — Firefox Gecko double/triple-click selection safety', () => {
  it('excludes trailing spaces and newlines captured by Firefox double/triple-click across all inline markers', () => {
    // Firefox double-click on word ("magic ")
    const dblBold = toggleInlineWrap('Use magic here', 4, 10, '**', '**');
    assert.equal(dblBold.text, 'Use **magic** here');
    assert.equal(dblBold.text.slice(dblBold.start, dblBold.end), 'magic');

    // Firefox triple-click on paragraph ("First paragraph\n")
    const src = 'First paragraph\nSecond paragraph';
    const triBold = toggleInlineWrap(src, 0, 16, '**', '**');
    assert.equal(triBold.text, '**First paragraph**\nSecond paragraph');
    assert.equal(triBold.text.slice(triBold.start, triBold.end), 'First paragraph');

    const triItalic = toggleInlineWrap(src, 0, 16, '*', '*');
    assert.equal(triItalic.text, '*First paragraph*\nSecond paragraph');

    const triCode = toggleInlineWrap(src, 0, 16, '`', '`');
    assert.equal(triCode.text, '`First paragraph`\nSecond paragraph');

    const triStrike = toggleInlineWrap(src, 0, 16, '~~', '~~');
    assert.equal(triStrike.text, '~~First paragraph~~\nSecond paragraph');

    // Quotes also keep trailing newline outside ("First paragraph"\n)
    const triQuote = toggleInlineWrap(src, 0, 16, '"', '"');
    assert.equal(triQuote.text, '"First paragraph"\nSecond paragraph');
  });

  it('cleanly unwraps markers even when Firefox triple-click includes trailing newline', () => {
    const wrappedSrc = '**First paragraph**\nSecond paragraph';
    const unwrapped = toggleInlineWrap(wrappedSrc, 0, 20, '**', '**');
    assert.equal(unwrapped.text, 'First paragraph\nSecond paragraph');
    assert.equal(unwrapped.text.slice(unwrapped.start, unwrapped.end), 'First paragraph');

    // Re-toggling with selection inside the markers also unwraps cleanly
    const reToggled = toggleInlineWrap(wrappedSrc, 2, 17, '**', '**');
    assert.equal(reToggled.text, 'First paragraph\nSecond paragraph');
  });
});
