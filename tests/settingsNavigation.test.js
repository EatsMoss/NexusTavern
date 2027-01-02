import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { settingsRowIconNames } from '../src/ui/molecules/SettingsCard/settingsRowIcons.js';
import {
  SETTINGS_SCREEN_ORDER,
  SETTINGS_SCREEN_META,
  SETTINGS_SEARCH_INDEX,
  SETTINGS_SUBCATEGORIES,
  SETTINGS_CATEGORY_ORDER,
  SETTINGS_CATEGORY_META,
  SETTINGS_CATEGORY_SECTIONS,
  findSettingsDestinations,
  SETTINGS_RELATED_GROUPS,
  getRelatedSettingsDestinations,
  getSettingsKeysForScreen,
  matchSettingsQuery,
} from '../src/features/customization/settingsNavigationMeta.js';

describe('settingsNavigationMeta — M3 hub & granular search index', () => {
  it('uses registered filled icons without repetition in category and related lists', () => {
    const icons = readFileSync(new URL('../src/ui/atoms/Icon/Icon.jsx', import.meta.url), 'utf8');
    for (const name of settingsRowIconNames) assert.match(icons, new RegExp(`\\b${name}:`));
    for (const categoryId of SETTINGS_CATEGORY_ORDER) {
      const sections = SETTINGS_CATEGORY_SECTIONS[categoryId];
      assert.equal(new Set(sections.map((item) => item.icon)).size, sections.length);
      for (const item of sections) {
        assert.notEqual(item.icon, SETTINGS_CATEGORY_META[categoryId].icon);
        assert.match(icons, new RegExp(`\\b${item.icon}:`));
        const related = getRelatedSettingsDestinations(categoryId, item.id);
        assert.equal(new Set(related.map((target) => target.icon)).size, related.length,
          `Repeated related icon for ${categoryId}:${item.id}`);
      }
    }
    for (const name of ['themeSwatches', 'surfaceLayout', 'stageGlow', 'textCleanup', 'reasoningFlow',
      'loreInspect', 'pairedDevices', 'motionGauge', 'backupArchive', 'promptCache',
      'bell', 'colorDrop', 'gradientFill', 'cssBraces', 'networkLan', 'tunnelShield',
      'squashStack', 'roleFlow', 'nameTag', 'continueTail', 'templateBrackets', 'nudgeChat']) {
      const block = icons.slice(icons.indexOf(`  ${name}:`)).split('\n  ),')[0];
      assert.ok(block.includes('<path'), `Missing <path for ${name}`);
      assert.ok(!block.includes('stroke=') && !block.includes('fill="none"'), `Icon ${name} must be filled`);
    }
    const expander = readFileSync(new URL('../src/ui/molecules/SettingsCard/SettingsExpander.jsx', import.meta.url), 'utf8');
    assert.match(expander, /getSettingsRowIcon\(title\)/);
    const settingsCss = readFileSync(new URL('../src/features/customization/SettingsTomePanel.css', import.meta.url), 'utf8');
    assert.doesNotMatch(settingsCss, /\.bb-settings-expander__header \.bb-settings-card__icon\s*\{\s*display:\s*none/);
  });
  it('groups related appearance, motion and data controls without separate tiny destinations', () => {
    const section = (category, id) => SETTINGS_CATEGORY_SECTIONS[category].find((item) => item.id === id);
    assert.deepEqual(section('personalization', 'themes').keys, SETTINGS_SUBCATEGORIES['themes-palette'].flatMap((item) => item.keys));
    assert.ok(section('personalization', 'fonts').keys.includes('stage-custom-css'));
    assert.ok(section('system', 'performance').keys.includes('sys-reduced-motion'));
    assert.deepEqual(section('system', 'backup').keys, ['sys-backup', 'sys-onboarding-reset']);
    assert.deepEqual(SETTINGS_CATEGORY_SECTIONS.personalization.map((item) => item.id), ['themes', 'background', 'layout', 'fonts', 'effects']);
    assert.deepEqual(findSettingsDestinations('theme presets').map((item) => item.id), ['themes']);
    assert.deepEqual(findSettingsDestinations('custom css').map((item) => item.id), ['fonts']);
  });

  it('provides valid, unique related destinations for every subsection', () => {
    const ids = new Set(SETTINGS_CATEGORY_ORDER.flatMap((categoryId) =>
      SETTINGS_CATEGORY_SECTIONS[categoryId].map((item) => `${categoryId}:${item.id}`)));
    for (const group of SETTINGS_RELATED_GROUPS) {
      for (const id of group) assert.ok(ids.has(id), `Unknown related destination: ${id}`);
    }
    for (const current of ids) {
      const [categoryId, sectionId] = current.split(':');
      const related = getRelatedSettingsDestinations(categoryId, sectionId);
      assert.ok(related.length > 0, `No related settings for ${current}`);
      const targets = related.map((item) => `${item.categoryId}:${item.id}`);
      assert.equal(new Set(targets).size, targets.length);
      assert.ok(!targets.includes(current));
      for (const item of related) assert.ok(item.title && item.categoryTitle && item.keys.length);
    }
    assert.ok(getRelatedSettingsDestinations('ai', 'caching', false).every((item) => item.categoryId !== 'lorebooks'));
    assert.deepEqual(getRelatedSettingsDestinations('unknown', 'unknown'), []);
  });

  it('uses concise copy, sans-serif navigation and card headings without decorative group icons', () => {
    const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
    const panel = read('src/features/customization/SettingsTomePanel.jsx');
    assert.doesNotMatch(panel, /Your preferences|sidebar-note/);
    assert.match(panel, /aria-label="Related settings"/);
    const css = read('src/features/customization/SettingsTomePanel.css');
    assert.match(css, /\.bb-settings-tome__header h2,[\s\S]*?\.bb-settings-tome__category > span > span,[\s\S]*?\.bb-settings-controls \.bb-section-heading \{ font-family: var\(--bb-font-body\); \}/);
    assert.doesNotMatch(css, /font-family: var\(--bb-font-heading\)/);
    assert.match(read('src/ui/molecules/TextColorCard/TextColorCard.css'), /\.bb-text-color-card__title \{\s*font-family: var\(--bb-font-body\);/);
    for (const file of ['ChatAndAiSection', 'ColorSchemeSection', 'LayoutAndSurfacesSection', 'StageBackdropSection',
      'SystemSection', 'ThemePresetsSection', 'TypographyAndCssSection']) {
      assert.doesNotMatch(read(`src/features/customization/sections/${file}.jsx`), /<SettingsGroup\b[^>]*\bicon=/);
    }
    for (const category of Object.values(SETTINGS_CATEGORY_META)) assert.ok(category.description.length <= 60);
    for (const sections of Object.values(SETTINGS_CATEGORY_SECTIONS)) {
      for (const item of sections) assert.ok(item.description.length <= 65, item.id);
    }
  });

  it('covers every existing control exactly once in task-oriented destinations', () => {
    assert.deepEqual(SETTINGS_CATEGORY_ORDER.map((id) => SETTINGS_CATEGORY_META[id].title),
      ['Personalization', 'Chat', 'AI', 'Prompts', 'Group Chats & LiquidJS', 'Lorebooks', 'Network', 'System & Data']);
    const keys = SETTINGS_CATEGORY_ORDER.flatMap((id) => SETTINGS_CATEGORY_SECTIONS[id].flatMap((item) => item.keys));
    assert.equal(new Set(keys).size, keys.length);
    for (const item of SETTINGS_SEARCH_INDEX) assert.ok(keys.includes(item.key), `Lost setting: ${item.key}`);
    assert.deepEqual(SETTINGS_CATEGORY_SECTIONS.network.flatMap((item) => item.keys), ['sys-network']);
    assert.ok(SETTINGS_CATEGORY_SECTIONS.system.find((item) => item.id === 'startup').keys.includes('sys-auto-browser'));
  });
  it('searches new category names, descriptions and precise legacy setting keywords', () => {
    assert.equal(findSettingsDestinations('персонализация').length, SETTINGS_CATEGORY_SECTIONS.personalization.length);
    assert.deepEqual(findSettingsDestinations('maximum retries').map((item) => [item.categoryId, item.id]), [['chat', 'streaming']]);
    assert.deepEqual(findSettingsDestinations('reduced motion').map((item) => [item.categoryId, item.id]), [['system', 'performance']]);
    assert.ok(findSettingsDestinations('inspector').some((item) => item.id === 'inspector'));
    assert.equal(findSettingsDestinations('lore', false).length, 0);
    assert.deepEqual(findSettingsDestinations(''), []);
    assert.deepEqual(findSettingsDestinations('thisdoesnotexist'), []);
  });
  it('finds lore settings and composes the existing workspace only through app', () => {
    for (const query of ['scan budget', 'lore inspector', 'min similarity', 'бюджет']) {
      const matches = matchSettingsQuery(query);
      assert.equal(matches.screenIds.has('lore-scan-budget'), true);
    }
    const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
    assert.match(read('src/app/AppShell/SettingsWorkspace.jsx'), /loreSettingsContent=\{worldsWs && <LoreSettingsContent/);
    const composition = read('src/app/AppShell/LoreSettingsContent.jsx');
    assert.match(composition, /onPatchScanSettings=\{worldsWs.handlePatchScanSettings\}/);
    assert.match(composition, /handleOpenInspectorEntry\(item, onOpenBeforeLoreEditor\)/);
    assert.match(composition, /usePromptPreview/);
    assert.doesNotMatch(read('src/features/worlds/JournalHubView.jsx'), /Scan & Budget Rules|onOpenScanSettings/);
    assert.doesNotMatch(read('src/features/worlds/JournalTomePanel.jsx'), /JournalScanSettingsView|subScreen/);
    assert.doesNotMatch(read('src/app/AppShell/JournalTomeContent.jsx'), /usePromptPreview/);
  });

  it('assigns each setting to exactly one subcategory and uses the prompt modal shell', () => {
    for (const id of SETTINGS_SCREEN_ORDER) {
      const keys = SETTINGS_SUBCATEGORIES[id].flatMap((item) => item.keys);
      assert.equal(new Set(keys).size, keys.length);
      assert.deepEqual(new Set(keys), getSettingsKeysForScreen(id));
    }
    const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');
    assert.match(read('src/app/AppShell/SettingsWorkspace.jsx'), /<CategoryWorkspaceModal open=\{open\} title="Application settings" widthStorageKey="settings"/);
    const shell = read('src/app/AppShell/AppShell.jsx');
    assert.match(shell, /id === 'usersettings' && layoutMode !== 'compact'/);
    assert.match(shell, /<SettingsWorkspace modal open=\{settingsOpen\}/);
    assert.match(read('src/features/customization/SettingsTomePanel.jsx'), /aria-label="Settings categories"/);
  });
  it('finds the streaming timeout group and each setting independently in Chat Experience', () => {
    const keys = [
      'chat-stream-initial-wait',
      'chat-stream-retry-countdown',
      'chat-stream-max-retries',
      'chat-stream-inactivity-timeout',
    ];
    for (const query of ['timeout settings', 'streaming timeouts & retries']) {
      const result = matchSettingsQuery(query);
      assert.deepEqual(Array.from(result.keys), keys);
      assert.deepEqual(Array.from(result.screenIds), ['chat-experience']);
      assert.equal(result.count, 4);
    }
    for (const [query, key] of [
      ['initial wait', keys[0]], ['first token', keys[0]],
      ['retry countdown', keys[1]], ['maximum retries', keys[2]],
      ['disable automatic', keys[2]], ['stream inactivity timeout', keys[3]],
      ['preserve partial', keys[3]],
    ]) {
      assert.deepEqual(Array.from(matchSettingsQuery(query).keys), [key]);
    }
    for (const key of keys) {
      assert.equal(getSettingsKeysForScreen('chat-experience').has(key), true);
      assert.equal(getSettingsKeysForScreen('ai-context-reasoning').has(key), false);
    }
    assert.match(SETTINGS_SCREEN_META['chat-experience'].subtitle, /streaming timeouts & retries/);
  });

  it('finds frame opacity independently of window content and background effects', () => {
    for (const query of ['workspace frame', 'frame opacity', 'outer borders', 'desktop gaps']) {
      const matches = matchSettingsQuery(query);
      assert.deepEqual(Array.from(matches.keys), ['stage-workspace-frame']);
      assert.deepEqual(Array.from(matches.screenIds), ['stage-layout-fonts']);
    }
    assert.equal(getSettingsKeysForScreen('stage-layout-fonts').has('stage-workspace-frame'), true);
  });

  it('exposes exactly 6 top-level screens without nested secondary tabs', () => {
    assert.equal(SETTINGS_SCREEN_ORDER.length, 6);
    for (const screenId of SETTINGS_SCREEN_ORDER) {
      const meta = SETTINGS_SCREEN_META[screenId];
      assert.ok(meta, `Missing screen meta for ${screenId}`);
      assert.equal(meta.tabs, undefined, `Screen ${screenId} must not use nested sub-tabs`);
      assert.ok(getSettingsKeysForScreen(screenId).size > 0);
    }
  });

  it('places RP Text Colors inside Themes & Color Palette and avoids duplicate keys', () => {
    const seen = new Set();
    for (const item of SETTINGS_SEARCH_INDEX) {
      assert.equal(seen.has(item.key), false, `Duplicate search key: ${item.key}`);
      seen.add(item.key);
      assert.ok(SETTINGS_SCREEN_META[item.screenId], `Unknown screenId: ${item.screenId}`);
    }
    const themeKeys = getSettingsKeysForScreen('themes-palette');
    assert.equal(themeKeys.has('theme-rp-text-colors'), true);

    const motionMatches = matchSettingsQuery('reduced motion');
    assert.deepEqual(Array.from(motionMatches.keys), ['sys-reduced-motion']);
  });

  it('filters individual settings precisely without pulling unrelated section neighbors', () => {
    const chime = matchSettingsQuery('chime');
    assert.equal(chime.count, 2);
    assert.equal(chime.keys.has('chat-chime'), true);
    assert.equal(chime.keys.has('chat-error-chime'), true);
    assert.deepEqual(Array.from(matchSettingsQuery('error chime').keys), ['chat-error-chime']);
    assert.deepEqual(Array.from(matchSettingsQuery('completion chime').keys), ['chat-chime']);
    assert.equal(chime.keys.has('ai-reasoning'), false);

    const empty = matchSettingsQuery('   ');
    assert.equal(empty.count, 0);
    assert.equal(empty.keys, null);

    const overlay = matchSettingsQuery('overlay blend');
    assert.equal(overlay.keys.has('stage-bg-overlay'), true);
    assert.equal(overlay.screenIds.has('stage-layout-fonts'), true);

    const gif = matchSettingsQuery('animated gif');
    assert.equal(gif.keys.has('stage-bg-gif'), true);

    const autoBg = matchSettingsQuery('auto theme wallpaper');
    assert.equal(autoBg.keys.has('stage-bg-auto-palette'), true);
    assert.equal(autoBg.keys.has('theme-auto-portrait'), true);

    const gradSearch = matchSettingsQuery('gradient spread');
    assert.equal(gradSearch.keys.has('stage-bg-gradient'), true);

    const branchNotifyMatches = matchSettingsQuery('branch notification compact');
    assert.equal(branchNotifyMatches.keys.has('chat-character-enter'), false);

    const characterEnterMatches = matchSettingsQuery('character portrait flight');
    assert.equal(characterEnterMatches.keys.has('chat-character-enter'), true);
    assert.equal(characterEnterMatches.screenIds.has('chat-experience'), true);

    const floatingAvatarMatches = matchSettingsQuery('floating avatar');
    assert.deepEqual(Array.from(floatingAvatarMatches.keys), ['chat-floating-avatar']);
    assert.equal(floatingAvatarMatches.screenIds.has('chat-experience'), true);
  });
});
