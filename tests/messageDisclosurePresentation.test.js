import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  MESSAGE_DISCLOSURE_WIDTHS,
  normalizeMessageDisclosureWidth,
} from '../src/core/messages/messageDisclosurePresentation.js';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const rule = (css, selector) => {
  const start = css.indexOf(`${selector} {`);
  assert.notEqual(start, -1, selector);
  return css.slice(start, css.indexOf('}', start) + 1);
};

test('disclosure width accepts only the two explicit presentation values', () => {
  assert.deepEqual(MESSAGE_DISCLOSURE_WIDTHS, ['full-width', 'fit-content']);
  assert.ok(Object.isFrozen(MESSAGE_DISCLOSURE_WIDTHS));
  for (const width of MESSAGE_DISCLOSURE_WIDTHS) {
    assert.equal(normalizeMessageDisclosureWidth(width), width);
  }
  for (const invalid of [null, undefined, '', 'full', 'content', 'Fit content', 0, true, {}, []]) {
    assert.equal(normalizeMessageDisclosureWidth(invalid), null);
  }
});

test('explicit widths are scoped to shared disclosures and expanded blocks always stretch', () => {
  const css = read('ui/molecules/MessageRecapBox/MessageRecapBox.css');
  const fit = rule(css, ".bb-recap-box[data-collapsed-width='fit-content']:not(.bb-recap-box--open)");
  const full = rule(css, '.bb-recap-box[data-collapsed-width].bb-recap-box--open');
  assert.match(fit, /width: fit-content/);
  assert.match(fit, /align-self: flex-start/);
  assert.match(full, /width: 100%/);
  assert.match(full, /align-self: stretch/);
  assert.match(css, /data-collapsed-width='full-width'\]:not\(\.bb-recap-box--open\),/);
  assert.ok(css.indexOf(fit) > css.indexOf('.bb-recap-box.bb-recap-box--reading.bb-recap-box--open'));
  assert.doesNotMatch(`${fit}\n${full}`, /transform:|font-size:|padding:|min-height:|background:|!important/);
  assert.match(rule(css, '.bb-recap-box'), /max-width: 100%/);
});

test('chat fixes full-width boxed disclosures while shared consumers and image prompts keep their defaults', () => {
  const card = read('ui/organisms/ChatMessageCard/ChatMessageCard.jsx');
  const decorator = read('ui/molecules/MessageDecorator/MessageDecorator.jsx');
  const recap = read('ui/molecules/MessageRecapBox/MessageRecapBox.jsx');
  const imagePrompt = read('ui/molecules/ImagePromptBox/ImagePromptBox.jsx');
  assert.equal((card.match(/disclosureWidth="full-width"/g) || []).length, 3);
  assert.equal((card.match(/disclosureVariant="boxed"/g) || []).length, 3);
  assert.match(decorator, /disclosureWidth = null/);
  assert.match(decorator, /variant=\{resolvedDisclosureWidth \? disclosureVariant : 'boxed'\}/);
  assert.equal((decorator.match(/disclosureWidth=\{resolvedDisclosureWidth\}/g) || []).length, 2);
  assert.match(recap, /disclosureWidth = null/);
  assert.match(recap, /data-collapsed-width=\{normalizeMessageDisclosureWidth\(disclosureWidth\) \|\| undefined\}/);
  assert.doesNotMatch(imagePrompt, /disclosureWidth|data-collapsed-width/);
});

test('chat showcase uses the fixed card while molecule sandbox retains shared disclosure examples', () => {
  const showcase = read('ui/tokens/OrganismsShowcase.jsx');
  assert.doesNotMatch(showcase, /demoDisclosureWidth|demoMessagePresentation|History controls placement/);
  const molecules = read('ui/tokens/AtomsMoleculesShowcase.jsx');
  assert.match(molecules, /title="Reasoning and recap width"/);
  assert.match(molecules, /title="Disclosure presentation"/);
  assert.equal((molecules.match(/disclosureWidth=\{demoDisclosureWidth\}/g) || []).length, 6);
});