import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const source = (file) => readFileSync(new URL(`../src/features/characters/CharacterSheet/${file}`, import.meta.url), 'utf8');

describe('character portraits disclosure', () => {
  it('starts collapsed on every mount while retaining manual expansion', () => {
    const gallery = source('AvatarGalleryStrip.jsx');
    assert.match(gallery, /const \[collapsed, setCollapsed\] = useState\(true\)/);
    assert.match(gallery, /aria-expanded=\{!collapsed\}/);
    assert.match(gallery, /onClick=\{\(\) => setCollapsed\(\(v\) => !v\)\}/);
    assert.match(gallery, /\{!collapsed && \(/);
  });

  it('resets the gallery on character switches rather than portrait or field updates', () => {
    const sheet = source('CharacterSheet.jsx');
    assert.match(sheet, /const cardKey = String\(card\?\.avatar \|\| card\?\.id \|\| card\?\.name \|\| ''\)/);
    assert.match(sheet, /<AvatarGalleryStrip\s+key=\{cardKey\}/);
  });
});