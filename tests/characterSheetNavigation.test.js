import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import vm from 'node:vm';
import React from 'react';
import { transformWithEsbuild } from 'vite';
import { sanitizeUiState } from '../src/core/session/sessionApi.js';
import { resolveMobileBackAction } from '../src/core/hooks/mobileShellMath.js';
import { buildCharacterSheetSharedProps } from '../src/app/AppShell/buildCharacterSheetSharedProps.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
const source = read('src/features/characters/CharacterSheet/CharacterSheet.jsx');
const { code } = await transformWithEsbuild(source.slice(source.indexOf('export function CharacterSheet(')), 'character-sheet.jsx', {
  loader: 'jsx', format: 'cjs', jsx: 'transform',
});

function mount(props) {
  const states = [];
  let index = 0;
  const module = { exports: {} };
  const components = Object.fromEntries([
    'Badge', 'BookmarkRibbons', 'Button', 'EmptyState', 'MarkdownEditor', 'ProgressIndicator',
    'ScrollIndicator', 'UnsavedChangesBar', 'ViewTransitionStage', 'CharacterSheetHeader',
    'AvatarGalleryStrip', 'DescriptionTab', 'IntrosTab', 'LinksBindingsTab', 'LazyAdvancedDefinitionsPanel',
  ].map((name) => [name, () => null]));
  vm.runInNewContext(code, {
    module, exports: module.exports, React, ...components, Suspense: React.Suspense,
    useState(initial) {
      const slot = index++;
      if (!(slot in states)) states[slot] = typeof initial === 'function' ? initial() : initial;
      return [states[slot], (value) => { states[slot] = typeof value === 'function' ? value(states[slot]) : value; }];
    },
    useRef: (initial) => ({ current: initial }), useMemo: (callback) => callback(), useEffect() {},
    serializeCardEditableSnapshot: JSON.stringify,
  });
  return {
    components,
    render() { index = 0; return module.exports.CharacterSheet(props); },
  };
}

function find(node, type) {
  if (!React.isValidElement(node)) return null;
  if (node.type === type) return node;
  for (const child of React.Children.toArray(node.props.children)) {
    const result = find(child, type);
    if (result) return result;
  }
  return null;
}

test('Advanced and Back keep the same profile subtree and selected tab in sidebar and expanded layouts', () => {
  for (const editorLayout of [false, true]) {
    const mounted = mount({ card: { avatar: 'Synthetic.png' }, activeTab: 'notes', editorLayout });
    const { CharacterSheetHeader, LazyAdvancedDefinitionsPanel, BookmarkRibbons } = mounted.components;
    const before = mounted.render();
    assert.equal(before.props.children[0].props.hidden, false);
    assert.equal(find(before, BookmarkRibbons).props.activeId, 'notes');
    find(before, CharacterSheetHeader).props.onOpenAdvanced();
    const advanced = mounted.render();
    assert.equal(advanced.props.children[0].type, before.props.children[0].type);
    assert.equal(advanced.props.children[0].props.hidden, true);
    assert.equal(find(advanced, BookmarkRibbons).props.activeId, 'notes');
    const panel = find(advanced, LazyAdvancedDefinitionsPanel);
    assert.ok(panel);
    assert.equal(Boolean(panel.props.headerActions), editorLayout);
    panel.props.onBack();
    const restored = mounted.render();
    assert.equal(restored.props.children[0].props.hidden, false);
    assert.equal(find(restored, BookmarkRibbons).props.activeId, 'notes');
    assert.equal(find(restored, LazyAdvancedDefinitionsPanel), null);
  }
});

test('controlled screen navigation never changes the content tab or saves the shared draft', () => {
  const screenChanges = [];
  const props = {
    card: { avatar: 'Synthetic.png', description: 'Unsaved text' }, activeTab: 'intros',
    activeScreen: 'definitions', onChangeScreen: (screen) => screenChanges.push(screen),
    onChangeTab: () => assert.fail('Navigation must retain the content tab'),
    onSaveCard: () => assert.fail('Navigation must not save'),
  };
  const mounted = mount(props);
  find(mounted.render(), mounted.components.CharacterSheetHeader).props.onOpenAdvanced();
  props.activeScreen = 'advanced';
  const panel = find(mounted.render(), mounted.components.LazyAdvancedDefinitionsPanel);
  assert.equal(panel.props.card, props.card);
  panel.props.onBack();
  assert.deepEqual(screenChanges, ['advanced', 'definitions']);
});

test('old Advanced destinations restore Definitions and all four valid content tabs persist', () => {
  for (const activeSheetTab of ['description', 'intros', 'notes', 'links']) {
    const restored = sanitizeUiState({ rightTab: 'advanced', activeSheetTab });
    assert.equal(restored.rightTab, 'selected');
    assert.equal(restored.activeSheetTab, activeSheetTab);
    assert.deepEqual(sanitizeUiState(restored), restored);
  }
  assert.equal(sanitizeUiState({ activeSheetTab: 'advanced' }).activeSheetTab, 'description');
  for (const path of ['src/core/session/sessionApi.js', 'server/services/sessionStore.js']) {
    assert.match(read(path), /VALID_SHEET_TABS = new Set\(\['description', 'intros', 'notes', 'links'\]\)/);
  }
});

test('shared props carry screen navigation separately from tabs and retain draft callbacks', () => {
  const draft = { avatar: 'Synthetic.png', description: 'Unsaved text' };
  const onChangeScreen = () => {};
  const patches = [];
  const props = buildCharacterSheetSharedProps({
    characterWs: { matchedActiveCardFull: draft, setActiveCardFull: (update) => patches.push(update(draft)) },
    personasWs: { personas: [] }, presets: { presetCategoryMeta: { openai: {} } }, chat: {},
    activeSheetTab: 'notes', activeSheetScreen: 'advanced', setActiveSheetScreen: onChangeScreen,
  });
  assert.equal(props.card, draft);
  assert.equal(props.activeTab, 'notes');
  assert.equal(props.activeScreen, 'advanced');
  assert.equal(props.onChangeScreen, onChangeScreen);
  props.onChangeCardField({ personality: 'New personality' });
  assert.deepEqual(patches, [{ ...draft, personality: 'New personality' }]);
});

test('mobile Back exits Advanced before the card, respecting higher-priority overlays and editors', () => {
  const settings = { mobileTab: 'card', activeSheetScreen: 'advanced' };
  assert.equal(resolveMobileBackAction(settings), 'exit-card-advanced');
  assert.equal(resolveMobileBackAction({ ...settings, activeSheetScreen: 'definitions' }), 'return-to-chat');
  assert.equal(resolveMobileBackAction({ ...settings, mobileDrawerOpen: true }), 'close-drawer');
  assert.equal(resolveMobileBackAction({ ...settings, activeWorkspaceSheetKind: 'intro' }), 'close-workspace-sheet');
  const nav = read('src/app/AppShell/useMobileNavigation.js');
  assert.match(nav, /case 'exit-card-advanced':\s*h\.setActiveSheetScreen\?\.\('definitions'\)/);
  assert.doesNotMatch(nav, /setActiveSheetTab|activeSheetTab/);
});

test('hidden Definitions editors stay mounted and character changes reset the nested screen', () => {
  assert.match(source, /<div\s*hidden=\{isAdvancedView\}/);
  assert.match(read('src/features/characters/CharacterSheet/CharacterSheet.css'), /\.bb-character-sheet\[hidden\]\s*\{\s*display: none;/);
  assert.doesNotMatch(source, /setSheetTab\('advanced'\)|setSheetTab\('description'\)/);
  assert.match(read('src/app/AppShell/AppShell.jsx'), /setActiveSheetScreen\('definitions'\);\s*\}, \[characterWs.selectedCardId\]\)/);
});