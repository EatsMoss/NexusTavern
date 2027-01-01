import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { computePortraitFlightTransform } from '../src/ui/organisms/CharacterEnterStage/characterEnterMath.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

it('defines equal corner axes at fifteen percent of a 2:3 portrait width', () => {
  const tokens = read('src/styles/tokens.css');
  assert.match(tokens, /--bb-portrait-corner-ratio: 0\.15;/);
  assert.match(tokens, /--bb-portrait-corner-percent: 15%;/);
  assert.match(tokens, /--bb-portrait-radius: var\(--bb-portrait-corner-percent\) \/ calc\(var\(--bb-portrait-corner-percent\) \* 2 \/ 3\);/);
  for (const width of [40, 52, 80, 120, 160, 320]) {
    const height = width * 3 / 2;
    assert.ok(Math.abs(width * 0.15 - height * 0.15 * 2 / 3) < 0.0001);
  }
});

it('reuses the portrait shape for gallery, editors, chat, intro thumbnails and skeletons', () => {
  for (const path of [
    'src/ui/molecules/CharacterCardTile/CharacterCardTile.css',
    'src/ui/molecules/CharacterCardRow/CharacterCardRow.css',
    'src/ui/molecules/FolderTile/FolderTile.css',
    'src/ui/molecules/IntroCard/IntroCard.css',
    'src/features/characters/CharacterSheet/CharacterSheet.css',
    'src/features/characters/CreateCharacterSheet.css',
    'src/features/personas/PersonaSheet.css',
    'src/ui/organisms/ChatMessageCard/ChatMessageCard.css',
    'src/ui/organisms/TimelineTree/TimelineTree.css',
    'src/ui/organisms/CharacterEnterStage/CharacterEnterStage.css',
    'src/ui/atoms/Skeleton/Skeleton.css',
  ]) {
    assert.ok(read(path).includes('border-radius: var(--bb-portrait-radius);'), path);
  }
});

it('resolves the gallery aspect on each tile and folder cell, not on the root', () => {
  for (const path of [
    'src/ui/molecules/CharacterCardTile/CharacterCardTile.css',
    'src/ui/molecules/FolderTile/FolderTile.css',
  ]) {
    assert.ok(read(path).includes('--bb-portrait-aspect: var(--bb-char-aspect, 2 / 3);'));
    assert.ok(read(path).includes('* var(--bb-portrait-aspect));'));
  }
});

it('scales floating portrait corners by their actual shorter side in either orientation', () => {
  assert.ok(read('src/ui/molecules/FloatingPortraitCard/FloatingPortraitCard.jsx').includes(
    "'--bb-portrait-short-side': `${Math.min(box.width, box.height)}px`",
  ));
  assert.ok(read('src/ui/molecules/FloatingPortraitCard/FloatingPortraitCard.css').includes(
    'border-radius: calc(var(--bb-portrait-short-side) * var(--bb-portrait-corner-ratio));',
  ));
});

it('keeps FLIP corner geometry proportional on desktop and mobile without magic radii', () => {
  for (const [width, height] of [[80, 120], [36, 36]]) {
    const source = { left: 0, top: 0, width: 132, height: 198 };
    const target = { left: 20, top: 50, width, height };
    const flight = computePortraitFlightTransform(source, target);
    assert.equal(flight.fromBorderRadius, '19.8px');
    const scale = Math.max(width / source.width, height / source.height);
    assert.ok(Math.abs(parseFloat(flight.toBorderRadius) * scale - Math.min(width, height) * 0.15) < 0.001);
  }
  for (const path of [
    'src/features/chat/useCharacterEnterTransition.js',
    'src/ui/tokens/CharacterEnterShowcase.jsx',
  ]) {
    assert.doesNotMatch(read(path), /sourceRadiusPx: 12|targetRadius(?:Px)? = [79]/);
  }
  assert.equal(computePortraitFlightTransform(null, null), null);
});

it('clips folder previews without letting intrinsic image sizes expand grid cells', () => {
  const css = read('src/ui/molecules/FolderTile/FolderTile.css');
  const block = (selector) => css.slice(css.indexOf(`${selector} {`)).split('}')[0];
  assert.ok(block('.bb-folder-tile').includes('border-radius: var(--bb-portrait-radius);'));
  assert.ok(block('.bb-folder-tile').includes('overflow: hidden;'));
  const cell = block('.bb-folder-tile__cell');
  for (const rule of ['min-width: 0;', 'min-height: 0;', 'overflow: hidden;']) {
    assert.ok(cell.includes(rule));
  }
  const image = block('.bb-folder-tile__img');
  for (const rule of ['position: absolute;', 'inset: 0;', 'object-fit: cover;', 'border-radius: inherit;']) {
    assert.ok(image.includes(rule));
  }
});

it('uses full circular geometry for persona picker portraits and switch previews', () => {
  const css = read('src/ui/molecules/PersonaPicker/PersonaPicker.css');
  for (const selector of ['.bb-persona-picker__avatar', '.bb-persona-picker__swap-fallback']) {
    const block = css.slice(css.indexOf(`${selector} {`)).split('}')[0];
    assert.ok(block.includes('border-radius: var(--md-sys-shape-corner-full);'));
  }
  const chat = read('src/ui/organisms/ChatMessageCard/ChatMessageCard.css');
  assert.match(chat.slice(chat.indexOf('/* Inline 2:3')), /\.bb-chat-msg-card__inline-avatar\s*\{[^}]*border-radius: var\(--bb-portrait-radius\)/);
  assert.doesNotMatch(chat, /\.bb-chat-msg-card--user \.bb-chat-msg-card__inline-avatar/);
});

it('marks persona participants explicitly so mobile avatar stacks preserve character shapes', () => {
  const jsx = read('src/ui/molecules/AvatarStack/AvatarStack.jsx');
  assert.ok(jsx.includes("item.kind === 'persona' ? ' is-persona' : ''"));
  const css = read('src/ui/molecules/AvatarStack/AvatarStack.css');
  assert.match(css, /\.bb-avatar-stack__item\.is-persona\s*\{\s*border-radius: var\(--md-sys-shape-corner-full\);/);
  for (const path of [
    'src/app/AppShell/AppShell.jsx',
    'src/ui/organisms/TopBar/TopBar.jsx',
    'src/ui/organisms/TimelineTree/TimelineTree.jsx',
    'src/ui/organisms/TimelineBranchList/TimelineLeafRow.jsx',
  ]) {
    assert.ok(read(path).includes("kind: 'persona'"), path);
  }
  assert.match(read('src/features/personas/PersonaSheet.css'),
    /\.bb-persona-sheet__portrait-box\s*\{[^}]*border-radius: var\(--bb-portrait-radius\);/);
});