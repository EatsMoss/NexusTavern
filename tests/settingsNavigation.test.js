import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  SETTINGS_SCREEN_ORDER,
  SETTINGS_SCREEN_META,
  SETTINGS_SEARCH_INDEX,
  getSettingsKeysForScreen,
  matchSettingsQuery,
} from '../src/features/customization/settingsNavigationMeta.js';

describe('settingsNavigationMeta — 5-screen M3 hub & granular search index', () => {
  it('finds frame opacity independently of window content and background effects', () => {
    for (const query of ['workspace frame', 'frame opacity', 'outer borders', 'desktop gaps']) {
      const matches = matchSettingsQuery(query);
      assert.deepEqual(Array.from(matches.keys), ['stage-workspace-frame']);
      assert.deepEqual(Array.from(matches.screenIds), ['stage-layout-fonts']);
    }
    assert.equal(getSettingsKeysForScreen('stage-layout-fonts').has('stage-workspace-frame'), true);
  });

  it('exposes exactly 5 top-level screens without nested secondary tabs', () => {
    assert.equal(SETTINGS_SCREEN_ORDER.length, 5);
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
