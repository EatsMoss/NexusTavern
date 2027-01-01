import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const component = readFileSync(new URL('../src/ui/organisms/PromptManager/PromptManager.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/ui/organisms/PromptManager/PromptManager.css', import.meta.url), 'utf8');

describe('Prompt Manager compact layout', () => {
  it('pins the existing footer to the page scroll viewport without replacing its actions', () => {
    assert.match(css, /\.bb-pm-footer\s*\{[^}]*position: sticky;[^}]*bottom: 0;[^}]*z-index: 2;/);
    assert.match(css, /\.bb-pm-footer\s*\{[^}]*margin-top: auto;[^}]*background: var\(--bb-list-surface-bg/);
    assert.match(css, /\.bb-pm-root\s*\{[^}]*flex: 1 0 auto;/);
    const presetCss = readFileSync(new URL('../src/ui/organisms/PresetVaultInspector/PresetVaultInspector.css', import.meta.url), 'utf8');
    assert.match(presetCss, /\.bb-aiconfig-root\s*\{[^}]*flex: 1 0 auto;[^}]*min-height: 100%;/);
    assert.match(presetCss, /\.bb-preset-prompts-stage\s*\{[^}]*flex: 1 0 auto;/);
    assert.doesNotMatch(css, /\.bb-pm-footer\s*\{[^}]*position: fixed/);
  });

  it('reuses Definitions secondary tabs and retains every filter', () => {
    const tabs = component.slice(component.indexOf('<BookmarkRibbons'), component.indexOf('<div ref={rootListRef}'));
    assert.match(tabs, /variant="secondary"/);
    assert.match(tabs, /activeId=\{filterMode\}/);
    assert.match(tabs, /onChange=\{setFilterMode\}/);
    assert.doesNotMatch(tabs, /scrollable/);
    for (const id of ['all', 'enabled', 'depth', 'system', 'user', 'assistant']) {
      assert.ok(tabs.includes(`id: '${id}'`));
    }
    assert.doesNotMatch(component, /FilterChipStrip/);
  });

  it('keeps compact creation actions and uses Characters divider tokens', () => {
    const footer = component.slice(component.indexOf('<div className="bb-pm-footer">'), component.indexOf('{dragState?.active &&', component.indexOf('<div className="bb-pm-footer">')));
    assert.match(footer, /onClick=\{handleCreateNewPrompt\}\s*>\s*New\s*<\/Button>/);
    assert.match(footer, /icon="folderPlus"[\s\S]*?aria-label="Create folder"\s*className="bb-pm-footer-btn"\s*onClick=\{handleCreateNewGroup\}\s*\/>/);
    assert.ok(footer.indexOf('onClick={handleCreateNewGroup}') < footer.indexOf('onClick={handleCreateNewPrompt}'));
    assert.doesNotMatch(footer, /Add Group|Add New/);
    assert.match(component, /<Divider fullBleed \/>\s*<div className="bb-pm-header">/);
    const presetCss = readFileSync(new URL('../src/ui/organisms/PresetVaultInspector/PresetVaultInspector.css', import.meta.url), 'utf8');
    const presetComponent = readFileSync(new URL('../src/ui/organisms/PresetVaultInspector/PresetVaultInspector.jsx', import.meta.url), 'utf8');
    assert.match(presetComponent, /<Divider fullBleed \/>/);
    assert.doesNotMatch(presetComponent, /BookmarkRibbons|PRESET_SUB_TABS|aiSubTab|<PresetSamplersTab/);
    assert.doesNotMatch(presetCss, /\.bb-tome:has\(\.bb-aiconfig-root\)/);
    assert.match(presetCss, /\.bb-tome__body:has\(\.bb-aiconfig-root\)\s*\{[^}]*--bb-divider-inset: 12px;[^}]*width: calc\(100% \+ 2 \* var\(--bb-divider-inset\)\);[^}]*margin-inline: calc\(-1 \* var\(--bb-divider-inset\)\);[^}]*padding-inline: var\(--bb-divider-inset\);/);
    assert.doesNotMatch(presetCss, /:has\(> \.bb-aiconfig-root\)/);
    const dividerCss = readFileSync(new URL('../src/ui/atoms/Divider/Divider.css', import.meta.url), 'utf8');
    assert.match(dividerCss, /border-top: 1px solid var\(--md-sys-color-outline-variant\);/);
    assert.match(dividerCss, /margin-inline: calc\(-1 \* var\(--bb-divider-inset, 0px\)\);/);
  });

  it('appends new prompts and folders while retaining automatic editor selection', () => {
    const creation = component.slice(component.indexOf('const handleCreateNewPrompt'), component.indexOf('const moveTreeNode'));
    assert.match(creation, /const nextOrdered = \[\.\.\.orderedPrompts, created\];/);
    assert.match(creation, /const nextOrdered = \[\.\.\.orderedPrompts, openPrompt, closePrompt\];/);
    assert.match(creation, /onChangeEditorSelection\?\.\(\{ mode: 'prompt', id: created.identifier \}\)/);
    assert.match(creation, /onChangeEditorSelection\?\.\(\{ mode: 'group', id: groupId \}\)/);
    assert.doesNotMatch(creation, /\[created, \.\.\.orderedPrompts\]|\[openPrompt, closePrompt, \.\.\.orderedPrompts\]/);
  });

  it('removes folder item counts without removing tokens or group controls', () => {
    const group = component.slice(component.indexOf('const renderGroupNode'), component.indexOf('const rootDropIndicator'));
    assert.doesNotMatch(group, /enabledChildrenCount|node\.children\.length/);
    assert.match(group, /formatCompactTokens\(node.tokens\)/);
    assert.match(group, /handleToggleGroupEnabled/);
    assert.match(group, /handleToggleCollapseGroup/);
    assert.match(group, /handleUngroupFolder/);
  });

  it('moves Chat History and its fixed User Message child as one measured folder slot', () => {
    const history = component.slice(component.indexOf('<React.Fragment key={p.identifier}>'), component.indexOf('const renderGroupNode'));
    assert.match(history, /data-pm-slot=\{idx\}[\s\S]*bb-pm-history-folder[\s\S]*\{rowSlotNode\}[\s\S]*bb-pm-group-body bb-pm-user-message/);
    const child = history.slice(history.indexOf('id="bb-pm-chat-history-body"'));
    assert.doesNotMatch(child, /data-pm-slot|onPointerDown|handleStartPointerDrag|groupBodyRefs|group-tag-chip/);
    assert.match(child, /handleOpenEditPrompt\(userMessagePrompt\)/);
    assert.match(component, /data-pm-slot=\{isChatHistory \? undefined : idx\}/);
    assert.match(component, /className=\{isChatHistory \? 'bb-pm-history-header-slot'/);
    assert.match(component, /handleToggleCollapseGroup\('chatHistory'\)/);
    assert.match(component, /aria-expanded=\{!isHistoryCollapsed\}/);
    assert.match(component, /const selfVisible = !isFilterActive \|\| matchesFilter\(p\) \|\| userMessageVisible/);
  });

  it('places the shared help icon immediately after the User Message title and before its role', () => {
    const child = component.slice(component.indexOf('id="bb-pm-chat-history-body"'), component.indexOf('const renderGroupNode'));
    assert.match(child, /<\/button>\s*<HelpTooltip\s+content="Configure the prefix and postfix for the user message here\."/);
    assert.match(child, /ariaLabel="User Message prefix and postfix help"/);
    assert.match(child, /className="bb-pm-user-message__edit"/);
    assert.match(child, /<span className="bb-pm-name">User Message<\/span>\s*<\/button>\s*<HelpTooltip/);
    assert.match(child, /size=\{14\}\s*\/>\s*\{renderRoleIndicator\(false, 'user'\)\}/);
    assert.match(css, /\.bb-pm-row\.bb-pm-user-message__row\s*\{\s*justify-content: flex-start;/);
    assert.match(css, /\.bb-pm-user-message__edit\s*\{[^}]*flex: 0 1 auto;/);
    assert.doesNotMatch(child.slice(child.indexOf('<button'), child.indexOf('</button>')), /HelpTooltip/);
  });

  it('provides a standalone affix switch with the shared code icon on its left', () => {
    const child = component.slice(component.indexOf('id="bb-pm-chat-history-body"'), component.indexOf('const renderGroupNode'));
    assert.match(child, /<Icon name="code" size=\{16\} \/>\s*<\/Tooltip>\s*<Switch\s+bare\s+size="sm"/);
    assert.match(child, /checked=\{readUserMessageTemplate\(oaiData \|\| \{\}\)\.affixesEnabled\}/);
    assert.match(child, /title=\{readUserMessageTemplate\(oaiData \|\| \{\}\)\.affixesEnabled\s*\? 'Disable user message prefix and postfix'\s*: 'Enable user message prefix and postfix'\}/);
    assert.match(child, /writeUserMessageTemplate\(oaiData \|\| \{\}, \{ \.\.\.template, affixesEnabled \}\)/);
    assert.doesNotMatch(child.slice(child.indexOf('<button'), child.indexOf('</button>')), /<Switch/);
  });

  it('reserves existing action columns while keeping keyboard, touch and raw token access', () => {
    assert.match(css, /--bb-pm-copy-width: 0px;/);
    assert.match(css, /--bb-pm-unlink-width: 0px;/);
    assert.match(css, /\n\.bb-pm-cols:has\(\.bb-pm-act-btn:not\(\.is-danger\)\)\s*\{\s*--bb-pm-copy-width: var\(--bb-pm-action-size\);/);
    assert.match(css, /\n\.bb-pm-cols:has\(\.bb-pm-act-btn\.is-danger\)\s*\{\s*--bb-pm-unlink-width: var\(--bb-pm-action-size\);/);
    for (const rule of css.matchAll(/([^{}]+)\{([^{}]*)\}/g)) {
      if (/:hover|:focus/.test(rule[1])) {
        assert.doesNotMatch(rule[2], /--bb-pm-(?:copy|unlink)-width:/);
      }
    }
    assert.match(css, /\.bb-pm-act-btn\s*\{[^}]*opacity: 0;[^}]*pointer-events: none;[^}]*transition: opacity 0\.12s ease/);
    assert.match(css, /\.bb-pm-row:focus-within \.bb-pm-act-btn/);
    assert.match(css, /\.bb-pm-group-header:focus-within \.bb-pm-act-btn/);
    assert.match(css, /@media \(hover: none\), \(pointer: coarse\)/);
    assert.match(css, /--bb-pm-action-size: 32px;/);
    assert.match(css, /\.bb-pm-cols:has\(\.bb-pm-tokens-raw\)\s*\{\s*grid-template-columns: max-content max-content 36px;/);
    assert.match(css, /\.bb-pm-group-tag-chip\s*\{\s*display: block;[^}]*text-overflow: ellipsis;/);
    for (const selector of ['.bb-pm-row', '.bb-pm-group-header']) {
      const block = css.slice(css.indexOf(`\n${selector} {`)).split('}')[0];
      assert.match(block, /min-height: var\(--bb-list-row-height, 42px\)/);
    }
  });
});