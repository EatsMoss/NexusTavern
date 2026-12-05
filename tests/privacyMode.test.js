import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { normalizePrivacyMode, nextPrivacyMode, PRIVACY_STORAGE_KEY } from '../src/core/session/privacyMode.js';
import { bootPrivacyModeEarly, setPrivacyMode } from '../src/core/session/privacyStore.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('privacy mode', () => {
  it('cycles through exactly three modes and rejects invalid stored values', () => {
    assert.equal(nextPrivacyMode('off'), 'messages');
    assert.equal(nextPrivacyMode('messages'), 'all');
    assert.equal(nextPrivacyMode('all'), 'off');
    for (const value of [null, undefined, '', 'invalid', 2]) {
      assert.equal(normalizePrivacyMode(value), 'off');
    }
  });

  it('restores before paint, persists changes and synchronizes browser tabs', () => {
    const oldWindow = globalThis.window;
    const oldDocument = globalThis.document;
    const storage = new Map([[PRIVACY_STORAGE_KEY, 'messages']]);
    let storageListener;
    const localStorage = {
      getItem: (key) => storage.get(key) ?? null,
      setItem: (key, value) => storage.set(key, value),
    };
    globalThis.window = { localStorage, addEventListener: (_name, fn) => { storageListener = fn; } };
    globalThis.document = { documentElement: { dataset: {} } };
    try {
      bootPrivacyModeEarly();
      assert.equal(globalThis.document.documentElement.dataset.privacyMode, 'messages');
      setPrivacyMode('all');
      assert.equal(storage.get(PRIVACY_STORAGE_KEY), 'all');
      assert.equal(globalThis.document.documentElement.dataset.privacyMode, 'all');
      storage.set(PRIVACY_STORAGE_KEY, 'off');
      storageListener({ storageArea: localStorage, key: PRIVACY_STORAGE_KEY });
      assert.equal(globalThis.document.documentElement.dataset.privacyMode, 'off');
      localStorage.getItem = () => { throw new Error('Storage blocked'); };
      localStorage.setItem = () => { throw new Error('Storage blocked'); };
      bootPrivacyModeEarly();
      setPrivacyMode('messages');
      assert.equal(globalThis.document.documentElement.dataset.privacyMode, 'messages');
    } finally {
      setPrivacyMode('off');
      if (oldWindow === undefined) delete globalThis.window;
      else globalThis.window = oldWindow;
      if (oldDocument === undefined) delete globalThis.document;
      else globalThis.document = oldDocument;
    }
  });

  it('marks only opted-in images as portraits', () => {
    const image = read('src/ui/atoms/SafeImage/SafeImage.jsx');
    assert.match(image, /portrait = false/);
    assert.match(image, /data-portrait=\{portrait \? 'true' : undefined\}/);
    for (const path of [
      'src/ui/molecules/CharacterCardTile/CharacterCardTile.jsx',
      'src/ui/molecules/CharacterCardRow/CharacterCardRow.jsx',
      'src/ui/molecules/FolderTile/FolderTile.jsx',
      'src/ui/molecules/PersonaPicker/PersonaPicker.jsx',
      'src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx',
    ]) {
      assert.match(read(path), /<SafeImage portrait/);
    }
    assert.doesNotMatch(read('src/ui/molecules/BackgroundTileCard/BackgroundTileCard.jsx'), /<SafeImage portrait/);
    assert.doesNotMatch(read('src/ui/molecules/LorebookCard/LorebookCard.jsx'), /<SafeImage portrait/);
  });

  it('scopes snippet blur to All and distinguishes intros from messages', () => {
    const css = read('src/styles/privacy.css');
    assert.match(css, /\[data-privacy-mode='messages'\] \[data-privacy-snippets='all'\] \[data-snippet-kind='message'\]/);
    assert.match(css, /\[data-privacy-mode='all'\] \[data-privacy-snippets='all'\] \[data-snippet-kind\]/);
    assert.match(css, /\[data-privacy-mode='all'\] \[data-portrait='true'\]/);
    assert.doesNotMatch(css, /\bimg\s*\{/);
    assert.match(read('src/ui/molecules/CharacterCardRow/CharacterCardRow.jsx'), /isIntro \? 'intro' : 'message'/);
  });

  it('places the reusable cycle button in All header actions including split view', () => {
    const gallery = read('src/features/characters/CharacterGallery.jsx');
    assert.match(gallery, /entityFilter === 'characters' && \(/);
    assert.match(gallery, /<PrivacyModeButton value=\{privacyMode\} onChange=\{setPrivacyMode\}/);
    assert.match(gallery, /\{!isSplitMode && \(\s*<CharacterGalleryHeaderActions/);
    assert.match(read('src/features/characters/CharacterTome.jsx'), /headerActions=\{\s*isSplitMode \? \(\s*<CharacterGalleryHeaderActions/);
    assert.match(read('src/ui/tokens/AtomsMoleculesShowcase.jsx'), /<PrivacyModeButton/);
    assert.match(read('src/main.jsx'), /bootPrivacyModeEarly\(\);/);
  });

  it('uses opaque darker rounded snippet matte and frosted portrait glass', () => {
    const filter = read('src/ui/atoms/PrivacyMaskFilter/PrivacyMaskFilter.jsx');
    const css = read('src/styles/privacy.css');
    assert.match(filter, /<feFlood[^>]*result="surface"/);
    assert.match(filter, /<feTurbulence[^>]*seed="12"/);
    assert.match(filter, /<feBlend in2="surface" mode="soft-light"/);
    const matte = filter.slice(filter.indexOf('<filter id="bb-privacy-matte"'), filter.indexOf('<filter id="bb-privacy-glass"'));
    assert.doesNotMatch(matte, /SourceGraphic|SourceAlpha|<animate/);
    assert.match(filter, /<feGaussianBlur in="SourceGraphic" stdDeviation="14"/);
    assert.match(filter, /<feComposite in="tint" in2="portrait" operator="over"/);
    assert.doesNotMatch(filter, /<animate/);
    assert.match(css, /flood-opacity: 1;/);
    assert.match(css, /var\(--md-sys-color-surface-container-high\)/);
    assert.match(css, /var\(--bb-privacy-matte-surface\) 62\.5%, #000000 37\.5%/);
    assert.match(css, /clip-path: inset\(0 round var\(--bb-control-radius, 8px\)\)/);
    assert.match(css, /filter: url\('#bb-privacy-glass'\)/);
    assert.match(css, /var\(--bb-char-row-selected-bg\) 92%, #ffffff 8%/);
    assert.match(css, /\.bb-char-row\.is-selected \[data-snippet-kind\][^}]*filter: url\('#bb-privacy-matte-selected'\)/);
    assert.match(filter, /id="bb-privacy-matte-selected"/);
    assert.doesNotMatch(css, /blur\(/);
    assert.match(read('src/main.jsx'), /<PrivacyMaskFilter \/>/);
  });
});