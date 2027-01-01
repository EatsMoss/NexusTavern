import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

describe('library secondary tabs', () => {
  it('reuses count badges in split Starred and All section headers without parentheses', () => {
    const pinned = readFileSync(new URL('../src/features/characters/PinnedSection.jsx', import.meta.url), 'utf8');
    const gallery = readFileSync(new URL('../src/features/characters/CharacterGallery.jsx', import.meta.url), 'utf8');
    assert.match(pinned, /<Badge counter size="sm" mono>\s*\{displayedEntries.length !== entries.length/);
    assert.match(gallery, /<Badge counter size="sm" mono>\{countReadout\}<\/Badge>/);
    assert.doesNotMatch(pinned, /bb-char-section-count/);
    assert.doesNotMatch(gallery, /bb-char-gallery__section-count/);
  });

  it('reuses the Definitions tab component while retaining library actions and drop targets', () => {
    const tome = readFileSync(new URL('../src/features/characters/CharacterTome.jsx', import.meta.url), 'utf8');
    const tabs = tome.slice(tome.indexOf('<BookmarkRibbons'), tome.indexOf("{gallery.entityFilter === 'tags' && newTagBarOpen"));
    assert.match(tabs, /variant="secondary"/);
    assert.match(tabs, /activeId=\{gallery.entityFilter\}/);
    assert.match(tabs, /gallery\.setEntityFilter\(nextId\)/);
    assert.match(tabs, /setTagPickerOpen\(false\)/);
    for (const label of ['All', 'Starred', 'Groups', 'Tags']) {
      assert.ok(tabs.includes(`label: '${label}'`));
    }
    assert.match(tabs, /!isSplitMode &&/);
    assert.match(tabs, /highlighted: pinnedDropHovered/);
    assert.match(tabs, /'data-bb-pin-drop-tab': 'true'/);
    assert.match(tabs, /count: matchingTagsCount/);
    assert.doesNotMatch(tome, /FilterChipStrip/);
  });

  it('supports optional counts and drop highlighting without altering plain secondary tabs', () => {
    const component = readFileSync(new URL('../src/ui/molecules/BookmarkRibbons/BookmarkRibbons.jsx', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../src/ui/molecules/BookmarkRibbons/BookmarkRibbons.css', import.meta.url), 'utf8');
    assert.match(component, /Number\.isFinite\(tab.count\) && \(compact \? tab.count >= 0 : tab.count > 0\)/);
    assert.match(component, /\{showCount &&/);
    assert.match(component, /tab\.dataAttrs/);
    assert.match(component, /tab\.highlighted/);
    assert.match(component, /'aria-label': ariaLabel/);
    assert.match(css, /\.bb-m3-tabs--secondary \.bb-m3-tab--with-icon\s*\{\s*flex-direction: row;/);
    assert.match(css, /font-variant-numeric: tabular-nums/);
  });

  it('uses muted plain counters and smaller icons without changing tab height', () => {
    const component = readFileSync(new URL('../src/ui/molecules/BookmarkRibbons/BookmarkRibbons.jsx', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../src/ui/molecules/BookmarkRibbons/BookmarkRibbons.css', import.meta.url), 'utf8');
    assert.match(component, /<Badge counter\s+ref=\{countRef\}\s+variant="neutral"\s+size="sm"\s+mono/);
    assert.match(component, /className=\{`bb-m3-tab__count/);
    assert.match(component, /size=\{variant === 'secondary' \? 16 : 18\}/);
    assert.match(css, /\.bb-m3-badge\.bb-m3-tab__count\s*\{[^}]*height: 22px;[^}]*color: var\(--bb-ink-muted\);/);
    assert.doesNotMatch(css, /\.bb-m3-badge\.bb-m3-tab__count\s*\{[^}]*(?:background|padding|border-radius):/);
    assert.match(css, /\.bb-m3-tab\s*\{[^}]*min-height: 46px;/);
    assert.match(css, /@media \(max-width: 640px\)\s*\{\s*\.bb-m3-tab\s*\{\s*min-height: 50px;/);
  });
  it('centers the icon and title independently of the trailing count', () => {
    const component = readFileSync(new URL('../src/ui/molecules/BookmarkRibbons/BookmarkRibbons.jsx', import.meta.url), 'utf8');
    const css = readFileSync(new URL('../src/ui/molecules/BookmarkRibbons/BookmarkRibbons.css', import.meta.url), 'utf8');
    assert.match(component, /className="bb-m3-tab__content"/);
    assert.match(css, /\.bb-m3-tab__content\s*\{\s*position: relative;/);
    assert.match(css, /\.bb-m3-tabs--secondary \.bb-m3-tab__count\s*\{\s*position: absolute;\s*left: calc\(100% \+ 4px\);/);
  });
});