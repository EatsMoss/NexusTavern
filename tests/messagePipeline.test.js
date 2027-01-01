import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { prepareMessageHtml } from '../src/core/messages/messageMarkup.js';
import {
  scopeCssStylesheet,
  sanitizeMessageHtml,
} from '../src/core/messages/messageHtml.js';
import {
  extractThinkingAndCleanBody,
  extractRecapAndCleanBody,
  replaceRecapBlockInRawText,
  decorateInlineText,
  tokenizeStreamingInline,
  applyTextFormattingRules,
  stripNonHtmlXmlTags,
  hasHtmlMarkup,
  decoratorStyles,
} from '../src/core/messages/messageDecorator.js';

describe('messageHtml & messageDecorator — CSS sandbox, sanitization & tag extraction', () => {
  it('preserves SVG shapes, gradients, filters and labels when stripping preset wrappers', () => {
    const svg = '<svg viewBox="0 0 20 20"><defs><linearGradient id="g"><stop offset="0%" /></linearGradient><filter id="f"><feGaussianBlur stdDeviation="2" /></filter></defs><g><path d="M0 0L20 20" /><text><tspan>Map</tspan></text></g></svg>';
    assert.equal(stripNonHtmlXmlTags(`<story>${svg}</story>`), svg);
    assert.equal(hasHtmlMarkup(svg), true);
    assert.equal(hasHtmlMarkup('```html\n<div>literal</div>\n```'), false);
    assert.equal(hasHtmlMarkup('`<svg>literal</svg>`'), false);
  });

  it('renders fenced and inline code in HTML cells before sanitizing literal tags', () => {
    const source = '<table><tr><td>```html\n<script>alert("x")</script>\n<div>**literal**</div>\n```\n`<story>literal</story>`</td></tr></table>';
    const prepared = prepareMessageHtml(source);
    assert.match(prepared, /<td><pre class="bb-decorator-codeblock__pre"><code class="language-html">/);
    assert.match(prepared, /&lt;script&gt;alert\(&quot;x&quot;\)&lt;\/script&gt;/);
    assert.match(prepared, /<\/code><\/pre>/);
    assert.match(prepared, /<code class="bb-decorator-inline-code">&lt;story&gt;literal&lt;\/story&gt;<\/code>/);
    assert.equal(sanitizeMessageHtml(prepared).includes('<script>'), false);
  });

  it('supports longer fences, tilde fences, CRLF and unfinished streaming fences', () => {
    assert.match(prepareMessageHtml('<td>````text\n```literal```\n````</td>'), /<code class="language-text">```literal```<\/code>/);
    assert.match(prepareMessageHtml('<td>~~~js\r\nconst x = 1;\r\n~~~</td>'), /const x = 1;<\/code><\/pre><\/td>/);
    assert.match(prepareMessageHtml('<td>```html\n<div>'), /&lt;div&gt;<\/code><\/pre>$/);
  });

  it('does not rewrite backticks in attributes or native code, CSS and SVG regions', () => {
    const source = '<div title="`literal`"><style>.x::after { content: "`raw`"; }</style><pre><code>```\nraw\n```</code></pre><svg><text>`label`</text></svg></div>';
    assert.equal(prepareMessageHtml(source), source);
  });

  it('strictly scopes :root, html, body, @media, and functional pseudos to .bb-decorator-body', () => {
    const rawCss = `
      @import url("https://evil.example.com/leak.css");
      :root { --card-accent: #ff5500; }
      html, body { background: #111; color: #eee; }
      html > body .status-panel { padding: 12px; }
      :is(body, .wrapper) > .badge { border-radius: 8px; }
      @keyframes pulseGlow {
        from { opacity: 0.4; }
        to { opacity: 1; }
      }
      @media (max-width: 600px) {
        body .status-panel { padding: 6px; }
      }
    `;

    const scoped = scopeCssStylesheet(rawCss, { allowExternalMedia: true });

    assert.equal(scoped.includes('@import'), false);
    assert.equal(scoped.includes(':root'), false);
    assert.match(scoped, /\.bb-decorator-body\s*\{\s*--card-accent:\s*#ff5500;\s*\}/);
    assert.match(scoped, /\.bb-decorator-body,\s*\.bb-decorator-body\s*\{\s*background:\s*#111;/);
    assert.match(scoped, /\.bb-decorator-body\s+\.status-panel\s*\{\s*padding:\s*12px;\s*\}/);
    assert.match(scoped, /:is\(\.bb-decorator-body,\s*\.wrapper\)\s*>\s*\.badge/);
    assert.match(scoped, /@keyframes pulseGlow\s*\{\s*from\s*\{\s*opacity:\s*0\.4;\s*\}/);
    assert.match(
      scoped,
      /@media\s*\(max-width:\s*600px\)\s*\{\s*\.bb-decorator-body\s+\.status-panel\s*\{\s*padding:\s*6px;\s*\}\s*\}/,
    );
  });

  it('blocks external url(...) in CSS when allowExternalMedia is disabled', () => {
    const css = `.card { color: #fff; background-image: url("https://tracker.example/pixel.png"); }`;
    const blocked = scopeCssStylesheet(css, { allowExternalMedia: false });
    assert.equal(blocked.includes('tracker.example'), false);
    assert.equal(blocked.includes('color: #fff'), true);
  });

  it('sanitizes scripts, event handlers, and javascript: URLs while preserving rich RP HTML & scoped <style>', () => {
    const dirty = [
      '<style>:root { --hp: 90%; } .bar { width: var(--hp); }</style>',
      '<div class="bar" onclick="alert(1)" data-secret="123">HP 90%</div>',
      '<details open><summary>Inventory</summary><p>Silver key</p></details>',
      '<a href="https://example.com/lore" target="_self">Lore</a>',
      '<a href="javascript:alert(2)">Bad Link</a>',
      '<script>window.pwned = true;</script>',
      '<iframe src="https://evil.example"></iframe>',
    ].join('\n');

    const clean = sanitizeMessageHtml(dirty);

    assert.equal(clean.includes('<script'), false);
    assert.equal(clean.includes('<iframe'), false);
    assert.equal(clean.includes('onclick'), false);
    assert.equal(clean.includes('data-secret'), false);
    assert.equal(clean.includes('javascript:'), false);
    assert.equal(clean.includes('<details open'), true);
    assert.match(clean, /<style>\.bb-decorator-body\{[^}]*--hp:\s*90%/);
    assert.match(clean, /target="_blank"/);
    assert.match(clean, /rel="noopener noreferrer"/);
  });

  it('extracts closed and live-streaming <think> and <recap> blocks cleanly', () => {
    const completedMsg =
      '<think>Step 1: Evaluate tone.</think>\n\n*She smiles.*\n\n<recap><details><summary>Recap</summary>Aria greeted the user warmly.</details></recap>';

    const thought = extractThinkingAndCleanBody(completedMsg, '');
    assert.equal(thought.reasoningText, 'Step 1: Evaluate tone.');

    const recap = extractRecapAndCleanBody(thought.cleanBody, { isStreaming: false });
    assert.equal(recap.recapText, 'Aria greeted the user warmly.');
    assert.equal(recap.cleanBody, '*She smiles.*');
    assert.equal(recap.isRecapStreaming, false);

    const streamThought = extractThinkingAndCleanBody('<thinking>Drafting line...', '', {
      isStreaming: true,
    });
    assert.equal(streamThought.reasoningText, 'Drafting line...');
    assert.equal(streamThought.cleanBody, '');

    const streamRecap = extractRecapAndCleanBody('Story.\n<recap>Entered the vault', {
      isStreaming: true,
    });
    assert.equal(streamRecap.isRecapStreaming, true);
    assert.equal(streamRecap.recapText, 'Entered the vault');
    assert.equal(streamRecap.cleanBody, 'Story.');

    const updatedRaw = replaceRecapBlockInRawText(
      '<story> Main scene. </story>\n\n<recap>Old summary</recap>',
      'Updated concise summary.',
    );
    assert.equal(
      updatedRaw,
      '<story> Main scene. </story>\n\n<recap>\nUpdated concise summary.\n</recap>',
    );
  });

  it('message links and images cannot override the no-referrer policy', () => {
    const clean = sanitizeMessageHtml('<img src="/user-data/file?auth=synthetic" referrerpolicy="unsafe-url"><a href="https://example.test" referrerpolicy="origin">Lore</a>');
    assert.equal(clean.includes('unsafe-url'), false);
    assert.equal(clean.includes('referrerpolicy="origin"'), false);
    assert.equal((clean.match(/referrerpolicy="no-referrer"/g) || []).length, 2);
    assert.ok(clean.includes('/user-data/file?auth=synthetic'));
    assert.ok(clean.includes('rel="noopener noreferrer"'));
  });

  it('decorates inline RP tokens and strips transparent XML wrappers outside code spans', () => {
    const decorated = decorateInlineText('*quiet sigh* "Watch out!" **BANG** `0x2A`');
    assert.match(decorated, /<em class="bb-decorator-thought">quiet sigh<\/em>/);
    assert.match(decorated, /<span class="bb-decorator-quote">&quot;Watch out!&quot;<\/span>/);
    assert.match(decorated, /<strong class="bb-decorator-bold">BANG<\/strong>/);
    assert.match(decorated, /<code class="bb-decorator-inline-code">0x2A<\/code>/);

    const tokens = tokenizeStreamingInline('She whispered, "Never look back');
    assert.equal(tokens.length, 2);
    assert.equal(tokens[1].kind, 'quote');

    const xmlCleaned = stripNonHtmlXmlTags(
      '<story><div class="card">Hello</div> `<story>kept</story>`</story>',
    );
    assert.equal(xmlCleaned, '<div class="card">Hello</div> `<story>kept</story>`');
  });

  it('forbids <u> formatting in chat messages while keeping inner text, code spans, and <ul> lists', () => {
    const strippedPlain = stripNonHtmlXmlTags(
      'She murmured <u class="em">never again</u> beside `<u>literal</u>`.',
    );
    assert.equal(strippedPlain, 'She murmured never again beside `<u>literal</u>`.');
    assert.equal(hasHtmlMarkup('<u>underlined</u>'), false);
    assert.equal(hasHtmlMarkup('<ul><li>item</li></ul>'), true);

    const sanitizedRich = sanitizeMessageHtml(
      '<div><u> Plain text </u><ul><li>Keep list</li></ul></div>',
    );
    assert.equal(sanitizedRich.includes('<u '), false);
    assert.equal(sanitizedRich.includes('<u>'), false);
    assert.equal(sanitizedRich.includes('</u>'), false);
    assert.equal(sanitizedRich.includes('Plain text'), true);
    assert.equal(sanitizedRich.includes('<ul><li>Keep list</li></ul>'), true);
  });

  it('decorates multi-thousand-character speech, multi-line quotes, nested emphasis, and inch marks without limits', () => {
    const longClause = "I'm still holding Elowen's seal until dawn, ";
    const hugeSingleQuote = `'${longClause.repeat(30)}don't waver.'`;
    assert.ok(hugeSingleQuote.length > 1200);
    const singleDecorated = decorateInlineText(`She didn't flinch. ${hugeSingleQuote}`);
    assert.match(singleDecorated, /^She didn&#39;t flinch\. <span class="bb-decorator-apostrophe">/);
    assert.ok(singleDecorated.endsWith('don&#39;t waver.&#39;</span>'));

    const hugeSpeech = `"${'Listen carefully to every word,\n'.repeat(80)}never turn back!"`;
    assert.ok(hugeSpeech.length > 2400);
    const speechDecorated = decorateInlineText(hugeSpeech);
    assert.ok(speechDecorated.startsWith('<span class="bb-decorator-quote">&quot;'));
    assert.ok(speechDecorated.endsWith('never turn back!&quot;</span>'));

    // Bidirectional nesting + inch mark safety (`6'2"`) + low-high quotes `„...“` + nested `«...»`
    const complex =
      `He stood 6'2" tall. *She leaned closer, whispering "I *never* trusted **him**!" in the dark.* „Правда?“ «Он ответил: «Идём» — и шагнул.»`;
    const complexHtml = decorateInlineText(complex);
    assert.ok(complexHtml.includes('He stood 6&#39;2&quot; tall.'));
    assert.ok(
      complexHtml.includes(
        '<em class="bb-decorator-thought">She leaned closer, whispering <span class="bb-decorator-quote">&quot;I <em class="bb-decorator-thought">never</em> trusted <strong class="bb-decorator-bold">him</strong>!&quot;</span> in the dark.</em>',
      ),
    );
    assert.ok(complexHtml.includes('<span class="bb-decorator-quote">„Правда?“</span>'));
    assert.ok(
      complexHtml.includes('<span class="bb-decorator-quote">«Он ответил: «Идём» — и шагнул.»</span>'),
    );

    // Multi-paragraph literary speech continuation & multi-line speech in autoFixMarkdown
    const multiParaDialogue =
      '"First paragraph of a long monologue without closing quote.\n\n"Second paragraph concludes the monologue."';
    assert.equal(applyTextFormattingRules(multiParaDialogue), multiParaDialogue);
    assert.ok(
      decorateInlineText(
        '"First paragraph of a long monologue without closing quote.',
        { allowTrailingOpenQuote: true },
      ).startsWith('<span class="bb-decorator-quote">'),
    );

    const multilineSpeech = '"Line one of speech,\nline two of the same speech."';
    assert.equal(applyTextFormattingRules(multilineSpeech), multilineSpeech);
  });

  it('enforces word wrap on chat code blocks and inline code so tables and cards never overflow horizontally', () => {
    const cssText = fs.readFileSync(
      new URL('../src/ui/molecules/MessageDecorator/MessageDecorator.css', import.meta.url),
      'utf8',
    );
    const runtimeCss = decoratorStyles();

    for (const sheet of [cssText, runtimeCss]) {
      assert.match(sheet, /\.bb-decorator-codeblock__pre[\s\S]*?white-space:\s*pre-wrap/);
      assert.match(sheet, /\.bb-decorator-codeblock__pre[\s\S]*?overflow-wrap:\s*anywhere/);
      assert.match(sheet, /\.bb-decorator-codeblock__pre[\s\S]*?word-break:\s*break-word/);
      assert.match(sheet, /\.bb-decorator-inline-code[\s\S]*?white-space:\s*pre-wrap/);
    }
  });
});
