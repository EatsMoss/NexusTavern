import { test } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, existsSync } from 'node:fs';
import { CHAT_PORTRAIT_SCALE, normalizeChatPortraitScale } from '../src/core/chats/chatPortraitPresentation.js';
import { DEFAULT_CUSTOMIZATION_CONFIG, normalizeCustomizationConfig } from '../src/core/customization/customizationDefaults.js';
import { matchSettingsQuery } from '../src/features/customization/settingsNavigationMeta.js';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

test('saved chat portrait size defaults to 85%, stays bounded and is idempotent', () => {
  assert.deepEqual(CHAT_PORTRAIT_SCALE, { min: 50, max: 100, step: 5, defaultValue: 85 });
  assert.equal(DEFAULT_CUSTOMIZATION_CONFIG.chatPortraitScale, 85);
  for (const invalid of [NaN, Infinity, -Infinity, null, undefined, '50', {}, true]) {
    assert.equal(normalizeChatPortraitScale(invalid), 85);
    assert.equal(normalizeCustomizationConfig({ chatPortraitScale: invalid }).chatPortraitScale, 85);
  }
  for (let value = -25; value <= 125; value += 0.5) {
    const scale = normalizeChatPortraitScale(value);
    assert.ok(scale >= 50 && scale <= 100);
    assert.equal(scale % 5, 0);
    assert.equal(normalizeChatPortraitScale(scale), scale);
    const saved = JSON.parse(JSON.stringify(normalizeCustomizationConfig({ chatPortraitScale: value })));
    assert.equal(normalizeCustomizationConfig(saved).chatPortraitScale, scale);
  }
});

test('personalization uses the shared slider, saved config and precise settings search', () => {
  const settings = read('features/customization/sections/ChatAndAiSection.jsx');
  assert.match(settings, /show\('chat-portrait-scale'\)/);
  assert.match(settings, /<Slider\s+variant="row"\s+label="Chat Portrait Size"/);
  assert.match(settings, /value=\{config.chatPortraitScale\}[\s\S]*?\{\.\.\.CHAT_PORTRAIT_SCALE\}/);
  assert.match(settings, /onChange=\{\(chatPortraitScale\) => updateConfig\(\{ chatPortraitScale \}\)\}/);
  for (const query of ['chat portrait size', 'portrait scale', 'persona percentage', '2:3']) {
    assert.equal(matchSettingsQuery(query).keys.has('chat-portrait-scale'), true);
  }
  assert.doesNotMatch(read('features/customization/sections/LayoutAndSurfacesSection.jsx'), /title="Chat Layout"|config.chatLayout|cardless/);
});

test('old design settings cannot restore the removed chat presentation', () => {
  for (const chatLayout of ['header', 'classic', 'overlapping']) {
    const config = normalizeCustomizationConfig({ chatLayout, chatPortraitScale: 70 });
    assert.equal(config.chatPortraitScale, 70);
    assert.equal(Object.hasOwn(config, 'chatLayout'), false);
  }
  const viewport = read('features/chat/ChatViewport.jsx');
  assert.match(viewport, /const portraitScale = useChatPortraitScale\(resolvedStreamRef\)/);
  assert.match(viewport, /portraitScale=\{portraitScale\}/);
  assert.match(viewport, /variant=\{isLatest \? 'last-message' : 'message'\}/);
  assert.doesNotMatch(viewport, /ChatStylePreview|isCommittedStyle|chatLayoutOverride|controlsPlacement|controlsSize|characterPortraitShape|shrinkHistoryPortraits/);
  for (const path of ['features/chat/ChatStylePreview.jsx', 'features/chat/ChatStylePreview.css', 'features/chat/useChatStylePreview.js']) {
    assert.equal(existsSync(new URL(`../src/${path}`, import.meta.url)), false);
  }
  const showcase = read('ui/tokens/OrganismsShowcase.jsx');
  assert.match(showcase, /useState\(CHAT_PORTRAIT_SCALE.defaultValue\)/);
  assert.match(showcase, /portraitScale=\{demoPortraitScale\}/);
  assert.doesNotMatch(showcase, /demoPortraitShape|demoPortraitLayout|demoShrinkHistoryPortraits|demoControlsPlacement|demoMessagePresentation/);
});