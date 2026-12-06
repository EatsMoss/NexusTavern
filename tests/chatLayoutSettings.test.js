import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { DEFAULT_CUSTOMIZATION_CONFIG, normalizeCustomizationConfig } from '../src/core/customization/customizationDefaults.js';
import { applyCustomizationToDom } from '../src/core/customization/customizationDom.js';
import { getCustomizationRuntimeSnapshot } from '../src/core/customization/customizationRuntimeStore.js';
import { matchSettingsQuery } from '../src/features/customization/settingsNavigationMeta.js';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

describe('chat layout appearance setting', () => {
  it('defaults existing and invalid settings to Classic and preserves both valid choices', () => {
    assert.equal(DEFAULT_CUSTOMIZATION_CONFIG.chatLayout, 'classic');
    for (const value of [undefined, null, '', 'unknown', false, {}]) {
      assert.equal(normalizeCustomizationConfig({ chatLayout: value }).chatLayout, 'classic');
    }
    for (const chatLayout of ['classic', 'overlapping']) {
      const saved = JSON.parse(JSON.stringify(normalizeCustomizationConfig({ chatLayout })));
      assert.equal(normalizeCustomizationConfig(saved).chatLayout, chatLayout);
    }
  });

  it('applies and publishes both layouts immediately for CSS and message surface placement', () => {
    const originalDocument = Object.getOwnPropertyDescriptor(globalThis, 'document');
    const originalStorage = Object.getOwnPropertyDescriptor(globalThis, 'localStorage');
    const attrs = new Map();
    Object.defineProperty(globalThis, 'document', { configurable: true, value: {
      documentElement: { style: { setProperty() {} }, setAttribute: (key, value) => attrs.set(key, value) },
      head: { querySelectorAll: () => [], appendChild() {} },
      getElementById: () => null,
      createElement: () => ({}),
      querySelector: () => null,
    } });
    Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { setItem() {} } });
    try {
      for (const chatLayout of ['classic', 'overlapping', 'classic']) {
        applyCustomizationToDom({ chatLayout });
        assert.equal(attrs.get('data-chat-layout'), chatLayout);
        assert.equal(getCustomizationRuntimeSnapshot().chatLayout, chatLayout);
      }
    } finally {
      if (originalDocument) Object.defineProperty(globalThis, 'document', originalDocument);
      else delete globalThis.document;
      if (originalStorage) Object.defineProperty(globalThis, 'localStorage', originalStorage);
      else delete globalThis.localStorage;
    }
  });

  it('uses the existing M3 Dropdown and exposes both layouts through appearance search', () => {
    const settings = read('features/customization/sections/LayoutAndSurfacesSection.jsx');
    assert.match(settings, /title="Chat Layout"/);
    assert.match(settings, /value=\{config.chatLayout\}/);
    assert.match(settings, /onChange=\{\(chatLayout\) => updateConfig\(\{ chatLayout \}\)\}/);
    assert.match(settings, /value: 'classic', label: 'Classic'/);
    assert.match(settings, /value: 'overlapping', label: 'Overlapping Portraits'/);
    for (const query of ['classic', 'overlapping portraits', 'chat layout']) {
      assert.equal(matchSettingsQuery(query).keys.has('stage-chat-layout'), true);
    }
  });

  it('shares one message organism and places the shader around the appropriate surface', () => {
    const card = read('ui/organisms/ChatMessageCard/ChatMessageCard.jsx');
    assert.equal((card.match(/<article\b/g) || []).length, 1);
    assert.match(card, /const renderInnerSurface = isClassicLayout \? renderPlainContentSurface : renderContentSurface/);
    assert.match(card, /return isClassicLayout \? renderContentSurface\(cardElement, \{ isLast \}\) : cardElement/);
    assert.match(card, /getCustomizationRuntimeSnapshot\(\)\?\.chatLayout \|\| 'classic'/);
    const classic = read('ui/organisms/ChatMessageCard/ChatMessageCardClassic.css');
    assert.match(classic, /padding: 13px 24px/);
    assert.match(classic, /margin-block: 0/);
    assert.match(classic, /opacity: 0\.5/);
    assert.match(classic, /transform-origin: top left/);
    assert.match(classic, /opacity: 0\.78/);
    assert.match(read('styles/tokens.css'), /:root:not\(\[data-chat-layout='overlapping'\]\)\s*\{[^}]*--bb-chat-surface-width: min\(var\(--bb-chat-column-width\), var\(--bb-chat-column-max\)\)/);
  });
});