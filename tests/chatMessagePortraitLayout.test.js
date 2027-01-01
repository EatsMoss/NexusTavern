import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');
const css = read('ui/organisms/ChatMessageCard/ChatMessageCard.css');
const portraits = read('ui/organisms/ChatMessageCard/ChatMessageCardPortraits.css');
const boxed = read('ui/organisms/ChatMessageCard/ChatMessageCardBoxed.css');
const card = read('ui/organisms/ChatMessageCard/ChatMessageCard.jsx');
const rule = (source, selector) => {
  const start = source.indexOf(`${selector} {`);
  assert.notEqual(start, -1, selector);
  return source.slice(start, source.indexOf('}', start) + 1);
};

test('one Classic boxed message organism has fixed full-width disclosures and scalable portraits', () => {
  assert.equal((card.match(/<article\b/g) || []).length, 1);
  assert.match(card, /'bb-chat-msg-card--classic'/);
  assert.match(card, /'bb-chat-msg-card--boxed'/);
  assert.match(card, /portraitScale = CHAT_PORTRAIT_SCALE.defaultValue/);
  assert.match(card, /data-portrait-scale=\{resolvedPortraitScale\}/);
  assert.match(card, /'--bb-msg-portrait-scale': resolvedPortraitScale \/ 100/);
  assert.equal((card.match(/disclosureWidth="full-width"/g) || []).length, 3);
  assert.equal((card.match(/disclosureVariant="boxed"/g) || []).length, 3);
  assert.match(card, /prev.portraitScale === next.portraitScale/);
  assert.doesNotMatch(card, /isHeaderLayout|isClassicLayout|chatLayoutOverride|shrinkHistoryPortraits|characterPortraitShape|controlsSize|controlsPlacement|useMessageControlsLayout/);
});

test('all desktop and mobile portraits keep 2:3 geometry using real sizing, including personas', () => {
  assert.match(portraits, /--bb-msg-scaled-portrait-height: calc\(var\(--bb-msg-scaled-portrait-width\) \* 1\.5\)/);
  assert.match(portraits, /height: calc\(var\(--bb-msg-inline-portrait-width\) \* var\(--bb-msg-portrait-scale\) \* 1\.5\)/);
  const inline = rule(css.slice(css.indexOf('/* Inline 2:3')), '.bb-chat-msg-card__inline-avatar');
  assert.match(inline, /border-radius: var\(--bb-portrait-radius\)/);
  assert.match(inline, /height: calc\(var\(--bb-msg-inline-portrait-width, 36px\) \* 1\.5\)/);
  assert.doesNotMatch(`${portraits}\n${css}`, /data-character-portrait-shape|data-shrink-history|inline-history-scale|scale\(0\.75\)|bb-chat-msg-card--user \.bb-chat-msg-card__inline-avatar/);
  assert.doesNotMatch(portraits, /transform:|opacity:|__image\b|__ctrl-btn|__swipes|__footer/);
});

test('history never shrinks the portrait or its sticky rail; hiding portraits releases minimum height', () => {
  assert.match(rule(css, '.bb-chat-msg-card__avatar-rail'), /position: sticky/);
  assert.doesNotMatch(rule(css, '.bb-chat-msg-card--dimmed .bb-chat-msg-card__avatar'), /transform:|scale:/);
  assert.doesNotMatch(portraits, /--dimmed|--last|0\.75/);
  assert.doesNotMatch(read('ui/atoms/Skeleton/Skeleton.css'), /scale\(0\.75\)/);
  assert.match(portraits, /\[data-hide-chat-avatars='true'\][\s\S]*?min-height: 0/);
  const mobile = css.slice(css.indexOf('@media (max-width: 767px)'));
  assert.match(mobile, /\.bb-chat-msg-card__avatar-rail,\s*\.bb-chat-msg-card__avatar\s*\{\s*display: none/);
  assert.match(mobile, /\.bb-chat-msg-card__inline-avatar\s*\{\s*display: inline-flex/);
});

test('author and metadata share a centered text row independent of portrait size', () => {
  const header = rule(boxed, '.bb-chat-msg-card--boxed .bb-chat-msg-card__header');
  assert.match(header, /--bb-msg-author-row-height: max\(var\(--bb-space-6\), 1cap\)/);
  assert.match(header, /font-family: var\(--bb-font-heading\)/);
  assert.match(header, /font-size: var\(--bb-title-size, 16px\)/);
  assert.match(header, /font-weight: 700/);
  const authorLine = rule(boxed, '.bb-chat-msg-card--boxed .bb-chat-msg-card__author-line');
  assert.match(authorLine, /display: flex/);
  assert.match(authorLine, /align-items: center/);
  assert.match(authorLine, /min-height: var\(--bb-msg-author-row-height\)/);
  assert.match(authorLine, /flex-wrap: wrap/);
  assert.match(authorLine, /min-width: 0/);
  assert.match(rule(boxed, '.bb-chat-msg-card--boxed .bb-chat-msg-card__header > .bb-chat-msg-card__metadata'), /min-height: var\(--bb-msg-author-row-height\)/);
  assert.match(rule(boxed, '.bb-chat-msg-card--boxed .bb-chat-msg-card__header > .bb-chat-msg-card__metadata'), /font-weight: 400/, 'Metadata must not inherit the bold author font');
  assert.match(rule(css, '.bb-chat-msg-card__metadata'), /align-items: center/);
  assert.doesNotMatch(`${header}\n${authorLine}`, /portrait-scale|scaled-portrait-height/);
});

test('portraits follow the centered capital edge without pulling the author above metadata', () => {
  assert.match(rule(css, '.bb-chat-msg-card'), /align-items: flex-start/);
  assert.match(rule(read('ui/organisms/ChatMessageCard/ChatMessageCardClassic.css'), '.bb-chat-msg-card--classic .bb-chat-msg-card__avatar-rail'), /margin-block: 0/);
  for (const selector of ['.bb-chat-msg-card--boxed .bb-chat-msg-card__header', '.bb-chat-msg-card--boxed .bb-chat-msg-card__sender-wrap']) {
    assert.match(rule(boxed, selector), /align-items: flex-start/);
  }
  const sender = rule(boxed, '.bb-chat-msg-card--boxed .bb-chat-msg-card__sender');
  assert.match(sender, /text-box-trim: trim-both/);
  assert.match(sender, /text-box-edge: cap alphabetic/);
  assert.match(sender, /overflow: clip visible/, 'Accented capitals must not be clipped at the trimmed top edge');
  assert.doesNotMatch(sender, /portrait-scale|transform:|translate:|margin(?:-[\w-]+)?:|(?:^|;)\s*top:/);
  assert.doesNotMatch(boxed, /--(?:user|ai|last|dimmed) \.bb-chat-msg-card__(?:sender|sender-wrap|avatar|avatar-rail|inline-avatar)\s*\{/);
  const rail = rule(boxed, '.bb-chat-msg-card--boxed .bb-chat-msg-card__avatar-rail');
  assert.match(rail, /font-family: var\(--bb-font-heading\)/);
  assert.match(rail, /font-size: var\(--bb-title-size, 16px\)/);
  assert.match(rail, /font-weight: 700/);
  assert.match(rail, /margin-block-start: max\(0px, calc\(\(max\(var\(--bb-space-6\), 1cap\) - 1cap\) \/ 2\)\)/);
  assert.doesNotMatch(rail, /portrait-scale|scaled-portrait-height|transform:|translate:/);
  const mobile = boxed.slice(boxed.indexOf('@media (max-width: 767px)'));
  const inline = rule(mobile, '.bb-chat-msg-card--boxed .bb-chat-msg-card__inline-avatar');
  assert.match(inline, /font-size: var\(--bb-body-size\)/);
  assert.match(inline, /margin-block-start: max\(0px, calc\(\(max\(var\(--bb-space-6\), 1cap\) - 1cap\) \/ 2\)\)/);
  assert.doesNotMatch(inline, /portrait-scale|scaled-portrait-height|transform:|translate:/);
  assert.doesNotMatch(portraits, /align-items: center|margin-block|(?:^|;)\s*top:/);
  assert.match(css, /@keyframes bb-avatar-float\s*\{\s*0%,\s*100%\s*\{\s*transform: translate3d\(0, 0, 0\)/, 'Floating animation starts and ends at the aligned resting position');
});

test('mobile names stay beside portraits and release their space automatically when portraits are hidden', () => {
  assert.match(rule(boxed, '.bb-chat-msg-card--boxed .bb-chat-msg-card__sender-wrap'), /flex-wrap: nowrap/);
  const authorLine = rule(boxed, '.bb-chat-msg-card--boxed .bb-chat-msg-card__author-line');
  assert.match(authorLine, /flex: 1 1 auto/);
  assert.match(authorLine, /min-width: 0/);
  assert.match(authorLine, /max-width: 100%/);
  assert.doesNotMatch(boxed, /max-width: calc\(100% -/);
  assert.match(rule(css, '.bb-chat-msg-card__sender'), /min-width: 0/);
  assert.match(rule(css, '.bb-chat-msg-card__sender'), /white-space: nowrap/);
  assert.match(rule(css, '.bb-chat-msg-card__sender'), /text-overflow: ellipsis/);
  assert.match(rule(css.slice(css.indexOf('@media (max-width: 767px)')), '.bb-chat-msg-card__sender-wrap'), /gap: var\(--bb-space-2\)/);
  assert.match(css, /\[data-hide-chat-avatars='true'\] \.bb-chat-msg-card__inline-avatar\s*\{\s*display: none/);
});