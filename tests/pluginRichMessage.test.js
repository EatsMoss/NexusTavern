import test from 'node:test';
import assert from 'node:assert/strict';
import { validatePluginRichMessage, scopePluginRichCss, parsePluginRichAction,
  pluginRichMessageScope } from '../src/core/plugins/richMessageContracts.js';
import { sanitizePluginRichMessage } from '../src/app/plugins/richMessageHtml.js';
import { validatePluginSelectedMessage } from '../src/core/plugins/messageActionContracts.js';

const denied = { code: 'PLUGIN_MESSAGE_RENDER_INVALID' };

test('rich results are detached bounded HTML/CSS, not executable or identity-bearing objects', () => {
  const raw = { html: '<p>Hello</p>' };
  assert.deepEqual(validatePluginRichMessage(raw), { html: raw.html, css: '', mode: 'replace' });
  for (const value of [null, [], { html: 1 }, { html: '', pluginId: 'other' },
    { html: 'é'.repeat(131073) }, { html: '', css: 'x'.repeat(65537) }, { html: '', css: null }]) {
    assert.throws(() => validatePluginRichMessage(value), denied);
  }
  assert.notEqual(validatePluginRichMessage(raw), raw);
  assert.deepEqual(validatePluginRichMessage({ html: 'Fallback', island: true }), { html: 'Fallback', css: '', mode: 'replace', island: true });
  for (const value of [{ html: '', island: 'true' }, { html: '', get island() { throw new Error('accessor executed'); } }]) {
    assert.throws(() => validatePluginRichMessage(value), denied);
  }
});

test('rich CSS prefixes every selector and supports bounded local layout and theme variables', () => {
  assert.equal(pluginRichMessageScope('fixture.rich'), '[data-plugin-scope="fixture.rich"]');
  assert.equal(scopePluginRichCss('.card, button:hover { color:var(--text); padding:4px; }', 'fixture.rich'),
    '[data-plugin-scope="fixture.rich"] .card,[data-plugin-scope="fixture.rich"] button:hover{color:var(--text);padding:4px}');
  assert.equal(scopePluginRichCss('/* comment */ .card { --accent:#abc; color:var(--accent); }', 'fixture.rich'),
    '[data-plugin-scope="fixture.rich"] .card{--accent:#abc;color:var(--accent)}');
  assert.equal(scopePluginRichCss('', 'fixture.rich'), '');
});

test('rich CSS fails closed on selector escape, resource loads, global rules and overlay properties', () => {
  for (const css of [
    '@import "https://evil.test";', '@keyframes pulse { from { opacity:0; } }',
    '@font-face { font-family:evil; }', '@property --accent { syntax:"*"; }',
    ':root { color:red; }', '.card:has(body) { color:red; }', '.card, body + main { color:red; }',
    '.card { color:red!important; }', '.card { position:fixed; }', '.card { position:var(--position); --position:fixed; }',
    '.card { background-color:url(https://evil.test); }', '.card { --resource:url(/api/secret); }',
    '.card { color:v\\61r(--secret); }', '.card { color:attr(data-secret); }',
    '.card { color:expression(alert(1)); }', '.card { color:red; } garbage',
    '.card { color:red; nested { color:blue; } }', '.card { color:red', '/* unclosed',
  ]) assert.throws(() => scopePluginRichCss(css, 'fixture.rich'), denied, css);
  assert.throws(() => pluginRichMessageScope('bad"id'));
});

test('rich modes and aliases normalize without accepting ambiguous payloads or accessors', () => {
  for (const mode of ['replace', 'append', 'prepend']) {
    assert.deepEqual(validatePluginRichMessage({ html: 'Widget', mode }), { html: 'Widget', mode, css: '' });
  }
  assert.deepEqual(validatePluginRichMessage({ appendHtml: 'After' }), { html: 'After', mode: 'append', css: '' });
  assert.deepEqual(validatePluginRichMessage({ prependHtml: 'Before', css: '', island: true }),
    { html: 'Before', mode: 'prepend', css: '', island: true });
  for (const raw of [{ html: '', mode: 'invalid' }, { html: '', mode: null }, { html: '', appendHtml: '' },
    { appendHtml: '', prependHtml: '' }, { appendHtml: '', mode: 'replace' }, { prependHtml: '', mode: 'append' },
    { appendHtml: 42 }, { get appendHtml() { throw new Error('getter executed'); } },
    { html: '', get mode() { throw new Error('getter executed'); } }]) {
    assert.throws(() => validatePluginRichMessage(raw), denied);
  }
});

test('message and rich payload limits count UTF-8 bytes at the new exact boundaries', () => {
  const message = { id: 'message', role: 'assistant', variantId: 'variant', revision: 1, text: 'é'.repeat(131072) };
  assert.equal(validatePluginSelectedMessage(message).text, message.text);
  assert.throws(() => validatePluginSelectedMessage({ ...message, text: message.text + 'x' }), { code: 'PLUGIN_MESSAGE_ACTION_LIMIT' });
  assert.equal(validatePluginRichMessage({ html: message.text, css: 'é'.repeat(32768) }).html, message.text);
  assert.throws(() => validatePluginRichMessage({ appendHtml: message.text + 'x' }), denied);
  assert.throws(() => validatePluginRichMessage({ html: '', css: 'é'.repeat(32768) + 'x' }), denied);
});

test('widget CSS supports local positioning, child selectors, gradients, grid and transitions', () => {
  const css = `.card > button:active:first-child { position:absolute; inset:0; z-index:999;
    background:linear-gradient(90deg, red, blue); background-image:radial-gradient(red, blue);
    box-shadow:0 2px 4px rgba(0,0,0,.2); transform:translateX(10px) rotate(.5turn) scale(1.1);
    transition:transform 200ms cubic-bezier(0.2,0,0,1); filter:blur(1px) brightness(1.2);
    grid-template-columns:repeat(2, minmax(0, 1fr)); aspect-ratio:16/9; cursor:pointer; }
    li:nth-child(2n + 1):last-child { position:sticky; top:0; user-select:none; }`;
  const scoped = scopePluginRichCss(css, 'fixture.rich');
  assert.match(scoped, /\[data-plugin-scope="fixture.rich"\] \.card > button:active:first-child/);
  assert.match(scoped, /li:nth-child\(2n \+ 1\):last-child/);
  assert.match(scoped, /grid-template-columns:repeat\(2, minmax\(0, 1fr\)\)/);
  for (const selector of ['li:nth-child(odd)', 'li:nth-child(even)', 'li:nth-child(-n+3)', '.card>button', '.card > .item:hover']) {
    assert.ok(scopePluginRichCss(`${selector}{color:red}`, 'fixture.rich'));
  }
  for (const css of ['.card{background-image:image-set(red)}', '.card{background:url(/api/private)}',
    '.card{filter:url(#filter)}', '.card{background:linear-gradient(red, url(https://evil.test))}',
    '.card{position:Fixed}', '.card{position:inherit}', '.card{position:var(--external)}',
    '.card > body + main{color:red}', 'li:nth-child(2n of body){color:red}', '.card >> button{color:red}',
    '.card{background:paint(evil)}', '.card{background:var(--x,https://evil.test)}']) {
    assert.throws(() => scopePluginRichCss(css, 'fixture.rich'), denied, css);
  }
});

test('rich actions are bounded JSON with no prototype keys or unbounded nesting', () => {
  assert.deepEqual(parsePluginRichAction('inspect', '{"count":3}'), { action: 'inspect', payload: { count: 3 } });
  assert.deepEqual(parsePluginRichAction('inspect'), { action: 'inspect', payload: null });
  for (const [action, payload] of [['', '{}'], ['other:inspect', '{}'], ['inspect', '{'],
    ['inspect', '{"__proto__":{}}'], ['inspect', '{"nested":{"constructor":0}}'],
    ['inspect', '['.repeat(10) + '0' + ']'.repeat(10)], ['inspect', '"' + 'é'.repeat(2048) + '"']]) {
    assert.throws(() => parsePluginRichAction(action, payload), denied);
  }
});

test('rich HTML does not use a regex sanitizer or expose unsanitized output in headless mode', () => {
  assert.throws(() => sanitizePluginRichMessage({ html: '<script>alert(1)</script>' }, 'fixture.rich'),
    { code: 'PLUGIN_EXTENSION_UNAVAILABLE' });
});

test('rich CSS supports typography, quoted font-family, and ignores harmless unknown properties', () => {
  const scoped = scopePluginRichCss('.badge { font-family: "Inter", sans-serif; text-transform: uppercase; letter-spacing: 0.05em; -webkit-font-smoothing: antialiased; color: #fff; }', 'fixture.rich');
  assert.match(scoped, /font-family:"Inter", sans-serif/);
  assert.match(scoped, /text-transform:uppercase/);
  assert.match(scoped, /letter-spacing:0\.05em/);
  assert.match(scoped, /color:#fff/);
  assert.doesNotMatch(scoped, /-webkit-font-smoothing/);
});