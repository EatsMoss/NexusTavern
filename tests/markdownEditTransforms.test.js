import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { toggleInlineWrap } from '../src/ui/organisms/MarkdownEditor/markdownEditTransforms.js';
import { renderLiveMarkdownHtml } from '../src/ui/organisms/MarkdownEditor/liveMarkdownModel.js';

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

  it('highlights unlimited-length speech, guillemets, apostrophes, nested spans, and multiline quotes in LiveMD while preserving exact line text offsets', () => {
    const stripTags = (html) =>
      html
        .replace(/<[^>]+>/g, '')
        .replace(/&lt;/g, '<')
        .replace(/&gt;/g, '>')
        .replace(/&amp;/g, '&');

    // 1. Speech > 2,000 chars (well past the former 400-char cap) + {{char}}'s possessive safety
    const longQuoteBody = 'Every word of this monologue stays highlighted without cutoffs, '.repeat(35);
    assert.ok(longQuoteBody.length > 2000);
    const sampleLong = `{{char}}'s voice echoed: "${longQuoteBody}until the very end."`;
    const renderedLong = renderLiveMarkdownHtml(sampleLong);
    assert.ok(renderedLong.includes('class="bb-md-syn-quote"'));
    assert.equal(renderedLong.includes('class="bb-md-syn-apostrophe"'), false);
    assert.equal(stripTags(renderedLong), sampleLong);

    // 2. Bidirectional nesting, guillemets, curly quotes, apostrophes, underline & strike
    const nestedSample =
      `*She leaned in, whispering "I *never* doubted **{{user}}**!" in the dark.* «Жди здесь» 'Don't look back, I'm right behind you.' __vow__ ~~lie~~`;
    const renderedNested = renderLiveMarkdownHtml(nestedSample);
    assert.ok(
      renderedNested.includes(
        '<span class="bb-md-syn-quote"><span class="bb-md-syn-marker">"</span>I <span class="bb-md-syn-italic"><span class="bb-md-syn-marker">*</span>never<span class="bb-md-syn-marker">*</span></span>',
      ),
    );
    assert.ok(renderedNested.includes('<span class="bb-md-syn-quote"><span class="bb-md-syn-marker">«</span>Жди здесь<span class="bb-md-syn-marker">»</span></span>'));
    assert.ok(renderedNested.includes('class="bb-md-syn-apostrophe"'));
    assert.ok(renderedNested.includes('class="bb-md-syn-underline"'));
    assert.ok(renderedNested.includes('class="bb-md-syn-strike"'));
    assert.equal(stripTags(renderedNested), nestedSample);

    // 3. Multiline speech across .bb-md-line elements & multi-paragraph literary dialogue
    const multiLineDoc = [
      '"First line of a multiline quote with *italic',
      'spanning across* the second line."',
      '',
      '"Opening paragraph of a multi-paragraph monologue without closing quote.',
      '',
      '"Second paragraph finishes the monologue."',
    ].join('\n');

    const renderedMulti = renderLiveMarkdownHtml(multiLineDoc);
    const lineDivs = [...renderedMulti.matchAll(/<div class="bb-md-line[^"]*">([\s\S]*?)<\/div>/g)].map(
      (m) => m[1],
    );
    const rawLines = multiLineDoc.split('\n');
    assert.equal(lineDivs.length, rawLines.length);

    // Every non-empty line in the multiline & multi-paragraph dialogue carries balanced <span> tags and exact textContent
    lineDivs.forEach((innerHtml, idx) => {
      const openSpans = (innerHtml.match(/<span\b/g) || []).length;
      const closeSpans = (innerHtml.match(/<\/span>/g) || []).length;
      assert.equal(openSpans, closeSpans, `Unbalanced spans on line ${idx}`);
      if (rawLines[idx]) {
        assert.ok(innerHtml.includes('bb-md-syn-quote'), `Expected quote highlight on line ${idx}`);
        assert.equal(stripTags(innerHtml), rawLines[idx]);
      }
    });
  });
});
