import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { fetchConnectionModelsLive } from '../src/core/api/apiHubApi.js';
import { refreshDeadConnectionKeys, getOrderedCandidateKeys } from '../server/services/apiHubStore.js';

const readSource = (path) => readFileSync(new URL(path, import.meta.url), 'utf8');
const pickerUi = readSource('../src/ui/molecules/ConnectionModelPicker/ConnectionModelPicker.jsx');
// Preserve source invariants at their new owner; behavioral model tests cover the results.
const picker = `${pickerUi}\n${readSource('../src/core/api-hub/connectionPickerModel.js')}`;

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
    // Model Failover sits between the key switch and the Add button, so the Add action must
    // follow the last settings toggle rather than the first one.
    const failoverStart = picker.indexOf('label="Model Failover"');
    assert.ok(failoverStart > toggleEnd);
    const failoverEnd = picker.indexOf('/>', picker.indexOf('onToggle=', failoverStart));
    assert.match(picker.slice(failoverEnd, failoverEnd + 800), /onOpenAddConnection\?\.\(\)/);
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

  it('renders grouped models only inside their group and keeps starred members in the starred section', () => {
    // One row component for starred, regular and grouped models, so the markup cannot drift apart.
    assert.equal((picker.match(/function ModelRow\(/g) || []).length, 1);
    assert.equal((picker.match(/<ModelRow\b/g) || []).length, 3);
    assert.doesNotMatch(picker, /className=\{`bb-conn-picker__model-row \$\{isSel/);

    // Grouped members leave the flat list; the group renders them from its own member order.
    assert.match(picker, /const ungrouped = regular\.filter\(\(m\) => !groupedMemberIds\.has\(m\.id\)\)/);
    assert.match(picker, /regularActiveModels: familyFilter === 'groups' \? \[\] : ungrouped/);
    assert.match(picker, /const starred = currentList\.filter\(\(m\) => m\.starred\)/);

    // A group disappears instead of rendering an empty frame.
    assert.match(picker, /\.filter\(\(section\) => section\.models\.length > 0\)/);
    assert.match(picker, /groupSections\.length === 0 &&/);
  });

  it('gives groups their own tab between All and Starred and lists them above starred models', () => {
    const tabs = picker.match(/const modelFilterTabs = \[[\s\S]*?\n {2}\];/)?.[0];
    assert.ok(tabs);
    // The groups tab only exists while the connection actually has groups.
    assert.match(tabs, /\(activeConn\?\.modelGroups \|\| \[\]\)\.length > 0/);
    assert.match(tabs, /id: 'groups'/);
    // Groups are told apart from folders elsewhere in the app by the layers icon.
    assert.match(tabs, /label: `Groups \(\$\{\(activeConn\.modelGroups \|\| \[\]\)\.length\}\)`,/);
    assert.match(tabs, /icon: 'layers'/);
    assert.doesNotMatch(tabs, /icon: 'folder'/);
    assert.match(tabs, /id: 'starred', label: 'Starred'/);
    assert.ok(
      tabs.indexOf("id: 'all'") < tabs.indexOf("id: 'groups'") &&
        tabs.indexOf("id: 'groups'") < tabs.indexOf("id: 'starred'"),
    );

    // Groups sit above ★ Starred on the unfiltered list and are shown alone on their own tab.
    assert.match(picker, /const showGroups = familyFilter === 'all' \|\| familyFilter === 'groups'/);
    assert.match(picker, /starredActiveModels: familyFilter === 'groups' \? \[\] : starred/);
    assert.match(picker, /otherProviderMatches: familyFilter === 'groups' \? \[\] : others/);
  });

  it('keeps a group on screen while the search matches its name or one of its members', () => {
    // A matching group name brings its whole contents, a matching model name brings only that row.
    assert.match(
      picker,
      /const labelMatches = Boolean\(q\) && String\(group\.label \|\| ''\)\.toLowerCase\(\)\.includes\(q\)/,
    );
    assert.match(picker, /\.filter\(\(m\) => labelMatches \|\| matchingById\.has\(m\.id\)\)/);
    // Matching must be checked against the full catalog, not the already filtered list, so a group
    // whose name matches can still render members that the query itself does not match.
    assert.match(picker, /const allModelsById = new Map\(\(activeConn\?\.models \|\| \[\]\)\.map\(\(m\) => \[m\.id, m\]\)\)/);
  });

  it('selects a whole group as the target while a member click still selects one model', () => {
    assert.match(picker, /onSelect=\{\(\) => selectModelGroup\(group\)\}/);
    assert.match(picker, /selected=\{group\.id === activeModelGroupId\}/);
    assert.match(picker, /isSelected=\{m\.id === activeModelId && !activeModelGroupId\}/);

    // Selecting the group must be a target switch, not a group edit.
    assert.match(picker, /onSelectModelGroup\?\.\(activeConn\.id, group\.id\)/);

    // The group row carries no switch: it is used by clicking it, so the picker has no per-group
    // enable toggle left to call.
    assert.doesNotMatch(picker, /toggleModelGroupEnabled/);
    assert.doesNotMatch(
      readSource('../src/ui/molecules/ModelGroupFolder/ModelGroupFolder.jsx'),
      /onToggleEnabled|enableTooltip/,
    );
  });

  it('names the active group in the capsule with the layers icon instead of a member model', () => {
    const capsule = picker.match(/const activeGroupForTrigger =[\s\S]*?const displayModelLabel/)?.[0];
    assert.ok(capsule);
    assert.match(capsule, /activeModelGroupId/);
    assert.match(capsule, /activeConn\?\.modelGroups \|\| \[\]/);

    assert.match(picker, /<Icon name="layers" size=\{16\} \/>/);
    assert.match(picker, /\{activeGroupForTrigger\.label\}/);
    // A single model target keeps the plain model name.
    assert.match(picker, /<span className="bb-conn-picker__seg-text">\{displayModelLabel\}<\/span>/);
  });

  it('keeps group controls mounted while a group request is in flight', () => {
    const folder = readSource('../src/ui/molecules/ModelGroupFolder/ModelGroupFolder.jsx');
    assert.match(folder, /controlsDisabled=\{busy\}/);
    assert.doesNotMatch(folder, /busy \? \[\]/);

    const tree = readSource('../src/ui/molecules/CollapsibleTreeGroup/CollapsibleTreeGroup.jsx');
    assert.match(tree, /disabled=\{controlsDisabled\}/);
    assert.match(tree, /disabled=\{controlsDisabled\}/);
    // Without `onSelect` the header still only toggles, so existing consumers keep their behaviour.
    assert.match(
      tree,
      /if \(canSelect\) \{\s+onSelect\(\);\s+return;\s+\}\s+onToggleOpen\?\.\(!open\);/,
    );
  });

  it('never lets a group frame collapse inside the scrolling model list', () => {
    // The picker's scroll viewport is a flex column, and a group frame keeps `overflow: hidden`,
    // which zeroes its automatic minimum size. Without an explicit `flex-shrink: 0` the folder
    // crushes down to its 2px border on the crowded "All" tab while plain rows keep their height.
    const treeCss = readSource('../src/ui/molecules/CollapsibleTreeGroup/CollapsibleTreeGroup.css');
    const baseRule = treeCss.match(/^\.bb-tree-group \{[\s\S]*?\n\}/m)?.[0];
    assert.ok(baseRule);
    assert.match(baseRule, /flex-shrink: 0;/);
    assert.match(baseRule, /overflow: hidden;/);
    assert.match(picker, /viewportClassName="bb-conn-picker__scroll"/);
    const pickerCss = readSource('../src/ui/molecules/ConnectionModelPicker/ConnectionModelPicker.css');
    const scrollRule = pickerCss.match(/^\.bb-conn-picker__scroll \{[\s\S]*?\n\}/m)?.[0];
    assert.ok(scrollRule);
    assert.match(scrollRule, /flex-direction: column;/);
    assert.match(scrollRule, /overflow-y: auto;/);

    // Section labels and dividers are flex items of the same column; a 1px divider would be the
    // first thing flex-shrink eats, so both keep their intrinsic height too.
    const secLabelRule = pickerCss.match(/^\.bb-conn-picker__sec-label \{[\s\S]*?\n\}/m)?.[0];
    assert.ok(secLabelRule);
    assert.match(secLabelRule, /flex-shrink: 0;/);
    // The list renders the kit's `Divider` atom, so the picker's own rhythm rides on a compound
    // selector that also has to survive the shared `.bb-divider` rule.
    const dividerRule = pickerCss.match(/^\.bb-divider\.bb-conn-picker__divider \{[\s\S]*?\n\}/m)?.[0];
    assert.ok(dividerRule);
    assert.match(dividerRule, /flex-shrink: 0;/);
    assert.match(dividerRule, /margin: 6px 8px;/);
    assert.match(picker, /<Divider className="bb-conn-picker__divider" \/>/);
  });

  it('highlights selected models and groups without markers or reserved marker space', () => {
    // Both target types use selection styling without the shared marker.
    const indicator = readSource('../src/ui/atoms/SelectionIndicator/SelectionIndicator.jsx');
    assert.match(indicator, /selected = false/);
    assert.match(indicator, /aria-hidden="true"/);
    // The unselected marker renders nothing, so it contributes no width or flex gap.
    const indicatorCss = readSource('../src/ui/atoms/SelectionIndicator/SelectionIndicator.css');
    assert.match(indicator, /if \(!selected\) return null;/);
    assert.doesNotMatch(indicatorCss, /visibility: hidden/);
    assert.match(indicatorCss, /\.bb-m3-selection-indicator--sm \{\s+width: 16px;\s+height: 16px;/);
    assert.match(indicatorCss, /\.bb-m3-selection-indicator\.is-selected \{\s+border-color: var\(--bb-accent-color\);/);
    assert.match(indicator, /\{selected && <Icon name="check"/);
    assert.match(indicator, /bb-m3-selection-indicator/);
    assert.match(
      readSource('../src/ui/index.js'),
      /export \{ SelectionIndicator \} from '\.\/atoms\/SelectionIndicator\/SelectionIndicator\.jsx';/,
    );

    // Models reserve no marker space in either selection state.
    assert.doesNotMatch(picker, /SelectionIndicator/);
    assert.match(picker, /isSelected \? 'is-selected' : ''/);
    const pickerCss = readSource('../src/ui/molecules/ConnectionModelPicker/ConnectionModelPicker.css');
    assert.match(pickerCss, /\.bb-conn-picker__model-row\.is-selected \{\s+background: var\(--bb-sheet-item-selected, var\(--md-sys-color-primary-container\)\);/);
    assert.doesNotMatch(picker, /\{isSelected && <Icon name="check" size=\{16\} \/>\}/);

    // Group rows never pass an indicator, so the tree omits its wrapper slot.
    const folder = readSource('../src/ui/molecules/ModelGroupFolder/ModelGroupFolder.jsx');
    assert.doesNotMatch(folder, /SelectionIndicator|indicator=/);
    assert.match(folder, /selected=\{selected\}/);
    const tree = readSource('../src/ui/molecules/CollapsibleTreeGroup/CollapsibleTreeGroup.jsx');
    assert.match(tree, /\{indicator && <span className="bb-tree-group__indicator">\{indicator\}<\/span>\}/);
  });

  it('moves the retry hint into a help tooltip next to the Groups section title', () => {
    // The hint text lives in the tooltip, not in a second label row that pushed the list down.
    assert.doesNotMatch(picker, /<span>Click to use · retries until one responds<\/span>/);
    assert.match(
      picker,
      /Groups on \{activeConn\.name\}\s*<HelpTooltip\s+placement="top"\s+size=\{13\}\s+ariaLabel="How group selection works"\s+content="Click to use · retries until one responds"\s+\/>/,
    );
    const help = readSource('../src/ui/atoms/Tooltip/Tooltip.jsx');
    assert.match(help, /export function HelpTooltip\(/);
    assert.match(help, /<Icon name="helpCircle" size=\{size\} \/>/);
  });

  it('separates every model list section with the kit divider that keeps its side gutters', () => {
    // Sections are groups → starred → models → other providers; each boundary is a divider that
    // only renders when the previous section actually had content.
    assert.match(picker, /\{hasGroupSection && <Divider className="bb-conn-picker__divider" \/>\}/);
    assert.match(
      picker,
      /\{hasModelSection && \(hasGroupSection \|\| hasStarredSection\) && \(\s*<Divider className="bb-conn-picker__divider" \/>/,
    );
    assert.match(
      picker,
      /\{\(index > 0 \|\| hasGroupSection \|\| hasStarredSection \|\| hasModelSection\) && \(\s*<Divider className="bb-conn-picker__divider" \/>/,
    );
    // A plain `<div>` hairline would ignore the shared divider token and its full-bleed helpers.
    assert.doesNotMatch(picker, /<div className="bb-conn-picker__divider" \/>/);
    const dividerCss = readSource('../src/ui/atoms/Divider/Divider.css');
    assert.match(dividerCss, /border-top: 1px solid var\(--md-sys-color-outline-variant\);/);
    assert.match(dividerCss, /\.bb-divider--full-bleed/);
    // The picker keeps the rule inside the list gutter instead of touching the panel edges.
    assert.match(
      readSource('../src/ui/molecules/ConnectionModelPicker/ConnectionModelPicker.css'),
      /\.bb-divider\.bb-conn-picker__divider \{[^}]*margin: 6px 8px;/,
    );
  });

  it('reaches grouping from the model row and offers send-or-create in one pane', () => {
    const assign = readSource('../src/ui/molecules/ModelGroupAssign/ModelGroupAssign.jsx');

    // The pane is opened from the row that is being grouped, never from a separate menu.
    assert.match(picker, /const openAssignPane = \(modelId\) => \{\s+setAssignModelId\(modelId\);\s+setOpenPane\('assign'\);/);
    assert.equal((picker.match(/onAssignToGroup=\{\(\) => openAssignPane\(m\.id\)\}/g) || []).length, 3);
    assert.match(picker, /activeRenderedPane === 'assign'/);

    // Two choices only: send into an existing group, or create a new one from this model.
    assert.match(assign, /Send to an existing group/);
    assert.match(assign, /Or create a new group/);
    // The new group holds exactly the model the pane was opened for.
    assert.match(assign, /validateModelGroupMembers\(model\?\.id \? \[model\.id\] : \[\], \{ knownModelIds \}\)/);
    assert.match(picker, /members: \[\.\.\.\(group\.members \|\| \[\]\), assignModel\.id\]/);

    // One model belongs to one group, so an already-grouped model explains itself instead.
    assert.match(assign, /ownerGroup \? \(/);
    assert.match(assign, /A model lives in\s+one\s+group at a time/);

    // The separate Groups pane and its manager are gone; grouping lives on the model row.
    assert.doesNotMatch(picker, /ModelGroupManager/);
    assert.doesNotMatch(picker, /openPane === 'groups'/);
    assert.match(
      readSource('../src/ui/index.js'),
      /export \{ ModelGroupAssign \} from '\.\/molecules\/ModelGroupAssign\/ModelGroupAssign\.jsx';/,
    );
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
    assert.match(tabs, /fadeBg = 'var\(--bb-sheet-bg, var\(--md-sys-color-surface-container\)\)'/);
    assert.match(tabs, /trackClassName: tabsClassName, role: 'tablist', ariaLabel, fadeBg/);
    assert.doesNotMatch(stripCss, /#[\da-f]{3,8}\b|rgba?\(/i);
    assert.equal((stripCss.match(/color-mix\(in srgb, var\(--bb-chip-strip-fade-bg\) 0%, transparent\)/g) || []).length, 2);
    assert.match(stripCss, /box-shadow: var\(--md-sys-elevation-2\)/);
  });
});