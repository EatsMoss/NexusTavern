import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fetchConnectionModelsLive } from '../src/core/api/apiHubApi.js';
import { refreshDeadConnectionKeys, getOrderedCandidateKeys } from '../server/services/apiHubStore.js';

const readSource = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const picker = readSource('../src/ui/molecules/ConnectionModelPicker/ConnectionModelPicker.jsx');

describe('connection model picker', () => {
  it('positions both desktop panes before paint without waiting for passive effects', () => {
    assert.match(picker, /useLayoutEffect\(\(\) => \{\s+if \(openPane && !isMobile\) updatePosition\(\);\s+\}, \[openPane, isMobile, updatePosition\]\)/);
    const openEffect = picker.match(/useEffect\(\(\) => \{\s+if \(!openPane\) \{[\s\S]*?const onPointerDown/)?.[0];
    assert.ok(openEffect);
    assert.doesNotMatch(openEffect, /updatePosition\(\)/);
  });

  it('only expands the active connection and clears stale key editing state when it becomes inactive', () => {
    assert.match(picker, /const isKeysOpen = isSelected && expandedKeysConnId === conn.id/);
    assert.match(picker, /title="Keys & connection options"\s+disabled=\{!isSelected\}\s+aria-expanded=\{isKeysOpen\}/);
    assert.match(picker, /onClick=\{\(\) => \{\s+if \(!isSelected\) return;\s+setExpandedKeysConnId/);
    assert.match(picker, /if \(!expandedKeysConnId \|\| expandedKeysConnId === pickerConnectionId\) return;\s+setExpandedKeysConnId\(null\);\s+setReplacingKeyId\(null\);\s+setReplaceKeyDraft\(''\);\s+setNewBackupKeyDraft\(''\);\s+setConfirmDeleteKey\(null\);\s+\}, \[pickerConnectionId, expandedKeysConnId\]\)/);
    assert.match(picker, /\{isKeysOpen && \(\s+<div className="bb-conn-picker__keychain">/);
  });

  it('requests an uncached GET for every live catalog refresh and retains POST for pending changes', async (t) => {
    const requests = [];
    t.mock.method(globalThis, 'fetch', async (url, options) => {
      requests.push({ url, ...options });
      return { ok: true, json: async () => ({ ok: true, fetchedCount: requests.length }) };
    });

    assert.equal((await fetchConnectionModelsLive('connection/id')).fetchedCount, 1);
    assert.equal((await fetchConnectionModelsLive('connection/id')).fetchedCount, 2);
    for (const request of requests) {
      assert.equal(request.url, '/api/hub/connections/connection%2Fid/models');
      assert.equal(request.method, 'GET');
      assert.equal(request.cache, 'no-store');
      assert.equal(request.body, undefined);
    }

    await fetchConnectionModelsLive('connection/id', { baseUrl: 'https://example.com' });
    assert.equal(requests[2].method, 'POST');
    assert.equal(requests[2].url, '/api/hub/connections/connection%2Fid/fetch-models');
    assert.deepEqual(JSON.parse(requests[2].body), { baseUrl: 'https://example.com' });
  });

  it('routes GET to live discovery with no-store response headers', () => {
    const routes = readSource('../server/routes/apiHub.js');
    assert.match(routes, /apiHubRouter\.get\('\/connections\/:id\/models',[\s\S]*?res\.set\('Cache-Control', 'no-store'\);[\s\S]*?return handleFetchModels\(req, res\);/);
    assert.match(routes, /const result = await testAndFetchProviderModels\(connectionId\)/);
  });

  it('refreshes on model pane entry without depending on the returned catalog', () => {
    assert.match(picker, /if \(openPane !== 'model' \|\| !pickerConnectionId \|\| !onFetchConnectionModels\) return/);
    assert.match(picker, /onFetchConnectionModels\(pickerConnectionId\)/);
    assert.match(picker, /\[openPane, pickerConnectionId, onFetchConnectionModels\]/);
  });

  it('keeps filters per connection and restores scroll per connection, filter and search', () => {
    assert.match(picker, /filtersByConnection\[pickerConnectionId\] \|\| 'all'/);
    assert.match(picker, /JSON\.stringify\(\[pickerConnectionId, familyFilter, modelQuery\]\)/);
    assert.match(picker, /ref=\{restoreModelScroll\}/);
    assert.match(picker, /modelScrollPositions\.current\.set\(modelScrollKey, event\.currentTarget\.scrollTop\)/);
    assert.match(picker, /node\.scrollTop = modelScrollPositions\.current\.get\(modelScrollKey\) \|\| 0/);
    const closeReset = picker.match(/if \(!openPane\) \{[\s\S]*?return undefined;/)?.[0];
    assert.ok(closeReset);
    assert.doesNotMatch(closeReset, /setFamilyFilter/);
    assert.match(closeReset, /setModelQuery\(''\)/);
  });

  it('uses the existing icon-only M3 button with an accessible refresh tooltip', () => {
    const button = picker.match(/<Button\s+variant="b1"\s+size="sm"\s+emphasis="tonal"\s+icon=\{<Icon name="refresh"[\s\S]*?\n\s*\/>/)?.[0];
    assert.ok(button);
    assert.match(button, /title=\{`Refresh models from \$\{activeConn\.name\}`\}/);
    assert.match(button, /refreshingConnId === activeConn\.id/);
    assert.doesNotMatch(button, /\bSync\b/);
  });

  it('covers complete rows with native primary buttons while keeping secondary actions separate', () => {
    const css = readSource('../src/ui/molecules/ConnectionModelPicker/ConnectionModelPicker.css');
    for (const selector of ['prov-main', 'key-pick', 'model-btn']) {
      assert.ok(css.includes(`.bb-conn-picker__${selector}::after`));
    }
    assert.match(css, /inset: 0;/);
    assert.match(css, /\.bb-conn-picker__model-meta button,[\s\S]*?z-index: 1;/);
  });

  it('toggles selected connections without closing the list and copies proxy URLs', () => {
    const primary = picker.match(/className="bb-conn-picker__prov-main"[\s\S]*?<span/)?.[0];
    assert.match(primary, /if \(isSelected\)/);
    assert.match(primary, /setExpandedKeysConnId\(isKeysOpen \? null : conn.id\)/);
    assert.doesNotMatch(primary, /setOpenPane\(null\)/);
    assert.match(picker, /conn.type !== 'official_api' \? handleCopyUrl\(conn\) : handleCopyKey\(conn.id, ''\)/);
  });

  it('replaces provider model sync with key refresh and uses Starred terminology', () => {
    assert.match(picker, /refreshKeys: true/);
    assert.match(picker, /title="Refresh keys"/);
    assert.doesNotMatch(picker, /Sync Models|Pinned|Unpin|Pin to favorites/);
    assert.match(picker, /id: 'starred', label: 'Starred'/);
  });

  it('revives only dead keys without changing preferred key, secrets or healthy status', () => {
    const connection = {
      preferredKeyId: 'healthy',
      keys: [
        { id: 'dead', status: 'dead', statusReason: 'Unauthorized', lastErrorAt: 'yesterday', secretKey: 'secret', lastSuccessAt: 'earlier' },
        { id: 'healthy', status: 'alive', statusReason: '', lastSuccessAt: 'today' },
        { id: 'cooldown', status: 'cooldown', statusReason: 'Rate limited', lastErrorAt: 'today' },
      ],
    };
    const untouched = structuredClone(connection.keys.slice(1));
    refreshDeadConnectionKeys(connection);
    assert.deepEqual(connection.keys[0], { id: 'dead', status: 'untested', statusReason: '', lastErrorAt: null, secretKey: 'secret', lastSuccessAt: 'earlier' });
    assert.deepEqual(connection.keys.slice(1), untouched);
    assert.equal(connection.preferredKeyId, 'healthy');
    assert.doesNotThrow(() => refreshDeadConnectionKeys({}));
    assert.match(readSource('../server/services/apiHubStore.js'), /if \(patch.refreshKeys === true\) refreshDeadConnectionKeys\(conn\)/);
  });

  it('requires modal confirmation for key and connection deletion', () => {
    assert.match(picker, /<KebabMenu[\s\S]*?label: 'Delete connection'/);
    assert.match(picker, /onClick=\{\(\) => setConfirmDeleteKey/);
    assert.match(picker, /<Modal[\s\S]*?open=\{Boolean\(confirmDeleteConnId \|\| confirmDeleteKey\)\}/);
    assert.match(picker, /nestedOverlayOpenRef.current\) return/);
  });

  it('places add-key action inside a full-width shared input and showcases it', () => {
    const input = readSource('../src/ui/atoms/Input/Input.jsx');
    assert.match(input, /trailing = null/);
    assert.match(input, /bb-m3-input__trailing/);
    assert.match(picker, /placeholder="Add backup key\.\.\."[\s\S]*?trailing=\{/);
    assert.match(readSource('../src/ui/tokens/AtomsMoleculesShowcase.jsx'), /label="Input with trailing action"/);
  });

  it('defaults to failover but uses only the selected key in strict mode, including dead and cooldown', () => {
    const connection = {
      preferredKeyId: 'selected',
      keys: [
        { id: 'backup', secretKey: 'backupSecret', status: 'active' },
        { id: 'selected', secretKey: 'selectedSecret', status: 'untested' },
      ],
    };
    const secrets = { backupSecret: 'backup-value', selectedSecret: 'selected-value' };
    assert.deepEqual(getOrderedCandidateKeys(connection, secrets).map((item) => item.entry.id), ['selected', 'backup']);
    for (const status of ['untested', 'active', 'dead', 'cooldown']) {
      connection.keys[1].status = status;
      const candidates = getOrderedCandidateKeys(connection, secrets, false);
      assert.equal(candidates.length, 1);
      assert.equal(candidates[0].entry.id, 'selected');
      assert.equal(candidates[0].rawKey, 'selected-value');
    }
    assert.deepEqual(getOrderedCandidateKeys(connection, { backupSecret: 'backup-value' }, false), []);
    assert.deepEqual(getOrderedCandidateKeys({ ...connection, preferredKeyId: 'missing' }, secrets, false), []);
    assert.equal(getOrderedCandidateKeys({ ...connection, preferredKeyId: '' }, secrets, false)[0].entry.id, 'backup');
    assert.deepEqual(getOrderedCandidateKeys({}, secrets, false), []);
  });

  it('persists global key switching and threads it through every server key candidate call', () => {
    const store = readSource('../server/services/apiHubStore.js');
    assert.match(store, /autoSwitchKeys: parsed.autoSwitchKeys !== false/);
    assert.match(store, /store.autoSwitchKeys = patch.autoSwitchKeys/);
    assert.match(store, /autoSwitchKeys: store.autoSwitchKeys !== false/);
    const calls = store.match(/getOrderedCandidateKeys\(conn, rawSecrets[^)]*\)/g);
    assert.equal(calls.length, 6);
    for (const call of calls.slice(1)) assert.ok(call.includes('store.autoSwitchKeys'), call);
    assert.match(picker, /<IconToggleButton[\s\S]*?label="Auto Switch Keys"/);
    assert.match(readSource('../src/app/AppShell/MobileCompactStage.jsx'), /onUpdateSettings=\{apiHub.handleUpdateHubSettings\}/);
    assert.match(readSource('../src/features/chat/ChatComposer.jsx'), /onUpdateSettings=\{onUpdateHubSettings\}/);
  });

  it('uses a flat divided key section, icon-only refresh and no persistent options highlight', () => {
    const css = readSource('../src/ui/molecules/ConnectionModelPicker/ConnectionModelPicker.css');
    const keychain = css.match(/\.bb-conn-picker__keychain \{[^}]*\}/)?.[0];
    assert.match(keychain, /border-top: 1px solid/);
    assert.doesNotMatch(keychain, /background:|border-radius:/);
    assert.doesNotMatch(css, /prov-row:focus-within/);
    assert.match(picker, /title="Keys & connection options"\s+disabled=\{!isSelected\}\s+aria-expanded=\{isKeysOpen\}/);
    assert.match(picker, /<span className="bb-conn-picker__keys-title">Keys<\/span>/);
    assert.doesNotMatch(picker, /Copy URL|<span>Refresh Keys/);
  });

  it('updates the key switch immediately and blocks saving clicks without disabled dimming', () => {
    const toggleStart = picker.indexOf('<IconToggleButton');
    const toggleEnd = picker.indexOf('/>', picker.indexOf('onToggle=', toggleStart));
    const toggle = picker.slice(toggleStart, toggleEnd);
    assert.match(toggle, /variant="ghost"/);
    assert.match(toggle, /name="keyRotation"/);
    assert.match(picker.slice(toggleEnd, toggleEnd + 800), /onOpenAddConnection\?\.\(\)/);
    assert.match(readSource('../src/ui/molecules/ConnectionModelPicker/ConnectionModelPicker.css'), /\.bb-conn-picker__controls\s*\{[^}]*border-bottom: 1px solid var\(--md-sys-color-outline-variant\)/);
    assert.match(picker, /active=\{pendingAutoSwitchKeys \?\? autoSwitchKeys\}/);
    assert.match(picker, /busy=\{savingSettings\}/);
    assert.doesNotMatch(picker, /disabled=\{savingSettings\}/);
    assert.match(picker, /setPendingAutoSwitchKeys\(checked\)/);
    const switchSource = readSource('../src/ui/molecules/IconToggleGroup/IconToggleGroup.jsx');
    assert.match(switchSource, /if \(!disabled && !busy\) onToggle/);
    assert.match(switchSource, /aria-busy=\{busy \|\| undefined\}/);
  });

  it('uses shared B2 utility buttons for copy and options like the kebab trigger', () => {
    const actions = picker.match(/<div className="bb-conn-picker__prov-actions">[\s\S]*?<KebabMenu/)?.[0];
    assert.ok(actions);
    assert.equal((actions.match(/variant="b2"/g) || []).length, 2);
    assert.equal((actions.match(/size="sm"/g) || []).length, 2);
    assert.doesNotMatch(actions, /<button|bb-conn-picker__action-btn/);
  });

  it('shows health and latency only in the provider icon tooltip, retaining full-row selection', () => {
    const icon = picker.match(/<Tooltip content=\{conn.health\?\.state[\s\S]*?<\/Tooltip>/)?.[0];
    assert.match(icon, /latencyMs/);
    assert.match(icon, /bb-conn-picker__prov-icon/);
    const subtitle = picker.match(/<span className="bb-conn-picker__prov-sub">[\s\S]*?<\/button>/)?.[0];
    assert.doesNotMatch(subtitle, /Online|Offline|latencyMs/);
    assert.match(readSource('../src/ui/molecules/ConnectionModelPicker/ConnectionModelPicker.css'), /\.bb-conn-picker__prov-icon \{\s+position: relative;\s+z-index: 1;/);
  });

  it('uses uniform 16px icons throughout both picker menus without changing button sizes', () => {
    const icons = picker.match(/<Icon\b[\s\S]*?\/>/g) || [];
    assert.ok(icons.length > 15);
    for (const icon of icons) assert.match(icon, /size=\{16\}/, icon);
    const buttons = picker.match(/<Button\b[\s\S]*?(?:\/>|>)/g) || [];
    for (const button of buttons.filter((block) => /icon=(?!\{<Icon)/.test(block))) {
      assert.match(button, /iconSize=\{16\}/, button);
      assert.match(button, /size="sm"/, button);
    }
    assert.match(picker, /<KebabMenu\s+iconSize=\{16\}/);
    const buttonSource = readSource('../src/ui/atoms/Button/Button.jsx');
    assert.match(buttonSource, /iconSize: customIconSize/);
    assert.match(buttonSource, /customIconSize \?\? \(size === 'sm' \? 15 : size === 'lg' \? 21 : 17\)/);
    const kebabSource = readSource('../src/ui/molecules/KebabMenu/KebabMenu.jsx');
    assert.match(kebabSource, /iconSize=\{iconSize\}/);
    assert.match(kebabSource, /size=\{iconSize \?\? \(inSheet \? 18 : 16\)\}/);
  });

  it('outlines the selected connection with the same inset token as chat and character rows', () => {
    const css = readSource('../src/ui/molecules/ConnectionModelPicker/ConnectionModelPicker.css');
    const selected = css.match(/\.bb-conn-picker__prov-card\.is-selected \{[^}]*\}/)?.[0];
    assert.match(selected, /box-shadow: inset 0 0 0 1px var\(--bb-accent-border\)/);
    for (const path of [
      '../src/ui/molecules/CharacterCardRow/CharacterCardRow.css',
      '../src/ui/organisms/TimelineBranchList/TimelineBranchList.css',
    ]) assert.match(readSource(path), /box-shadow: inset 0 0 0 1px var\(--bb-accent-border\)/);
  });

  it('reuses Definitions secondary tabs for all model filters and keeps custom actions separate', () => {
    assert.match(picker, /<BookmarkRibbons\s+variant="secondary"\s+scrollable\s+tabs=\{modelFilterTabs\}/);
    assert.match(picker, /availableRoutes.map/);
    assert.match(picker, /availableFamilies.map/);
    assert.match(picker, /mergedCustomFamilies.map/);
    assert.match(picker, /removeCustomRoute: route.id/);
    assert.match(picker, /onDeleteCustomFamily\(family.id\)/);
    assert.doesNotMatch(picker, /bb-conn-picker__chip/);
    const tabs = readSource('../src/ui/molecules/BookmarkRibbons/BookmarkRibbons.jsx');
    assert.match(tabs, /tab.trailingAction \?/);
    assert.match(tabs, /scrollable \? ChipScrollStrip : 'nav'/);
    assert.match(tabs, /trackClassName: tabsClassName, role: 'tablist'/);
    assert.match(tabs, /<div className="bb-m3-tab__action">\{tab.trailingAction\}<\/div>/);
    assert.match(readSource('../src/features/characters/CharacterSheet/CharacterSheet.jsx'), /<BookmarkRibbons\s+variant="secondary"/);
    assert.doesNotMatch(readSource('../src/ui/molecules/ConnectionModelPicker/ConnectionModelPicker.css'), /bb-conn-picker__chip/);
  });

  it('fades model filters into the themed sheet surface without hardcoded strip colors', () => {
    const tabs = readSource('../src/ui/molecules/BookmarkRibbons/BookmarkRibbons.jsx');
    const stripCss = readSource('../src/ui/molecules/ChipScrollStrip/ChipScrollStrip.css');
    assert.match(tabs, /fadeBg: 'var\(--bb-sheet-bg, var\(--md-sys-color-surface-container\)\)'/);
    assert.doesNotMatch(stripCss, /#[\da-f]{3,8}\b|rgba?\(/i);
    assert.equal((stripCss.match(/color-mix\(in srgb, var\(--bb-chip-strip-fade-bg\) 0%, transparent\)/g) || []).length, 2);
    assert.match(stripCss, /box-shadow: var\(--md-sys-elevation-2\)/);
  });
});