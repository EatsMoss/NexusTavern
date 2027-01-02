import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { SETTINGS_CATEGORY_SECTIONS, findSettingsDestinations } from '../src/features/customization/settingsNavigationMeta.js';

const read = (path) => readFileSync(new URL(`../${path}`, import.meta.url), 'utf8');

describe('Prompt preset settings migration', () => {
  it('groups preset settings in one searchable Settings category', () => {
    assert.equal(SETTINGS_CATEGORY_SECTIONS.prompts.length, 1);
    for (const query of ['continue postfix', 'scenario', 'request body', 'промпты']) {
      assert.ok(findSettingsDestinations(query).some((item) => item.categoryId === 'prompts' && item.id === 'configuration'), query);
      assert.ok(findSettingsDestinations(query, true, false).every((item) => item.categoryId !== 'prompts'));
    }
    const workspace = read('src/app/AppShell/SettingsWorkspace.jsx');
    assert.match(workspace, /promptsSettingsContent=.*<LazyPromptsSettingsContent presets=\{promptsProps.presets\}/);
    assert.match(workspace, /activeModelMeta=\{promptsProps.apiHub\?\.activeModelMeta\}/);
    assert.ok(findSettingsDestinations('temperature').every((item) => item.categoryId !== 'prompts'));
    const panel = read('src/features/customization/SettingsTomePanel.jsx');
    assert.match(panel, /categoryId === 'prompts' && promptsSettingsContent/);
    assert.match(panel, /id === 'prompts' \? 'configuration' : null/);
  });

  it('keeps only flat samplers in the composer and restores other controls to application settings', () => {
    const content = read('src/app/AppShell/PromptsSettingsContent.jsx');
    assert.match(content, /Sampling controls are available above the chat composer/);
    assert.doesNotMatch(content, /[\u0400-\u04ff]/);
    assert.match(content, /showSampling=\{false\}/);
    assert.match(content, /<PresetSamplersTab/);
    assert.match(content, /title="Load sampler values when switching presets"/);
    const page = read('src/ui/organisms/PresetVaultInspector/PresetVaultInspector.jsx');
    assert.match(page, /<CharacterBindingBar\s+inline/);
    assert.doesNotMatch(page, /<SettingsGroup title="Scope"/);
    assert.doesNotMatch(page, /PresetSamplersCard/);
    const generation = read('src/features/chat/ChatGenerationSettings.jsx');
    assert.match(generation, /<PresetSamplersCard[\s\S]*activeModelMeta=\{activeModelMeta\} flat showScope=\{false\}/);
    assert.doesNotMatch(generation, /<SettingsGroup|<SettingsCard|<PresetSamplersTab|info-banner/);
    const sheets = read('src/app/AppShell/CenterWorkspaceSheets.jsx');
    assert.match(sheets, /generationSettings=\{presets.generationSettings\}/);
    assert.match(sheets, /onPatchGenerationSettings=\{presets.handlePatchGenerationSettings\}/);
    assert.match(sheets, /activeModelMeta=\{apiHub.activeModelMeta\}/);
    const viewport = read('src/features/chat/ChatViewport.jsx');
    for (const prop of ['generationSettings', 'onPatchGenerationSettings', 'activeModelMeta']) {
      assert.ok(viewport.includes(`${prop}={${prop}}`), prop);
    }
    assert.doesNotMatch(content, /Select a prompt preset|activeOpenaiDoc/);
    assert.doesNotMatch(content, /updateConfig|localStorage/);
  });

  it('removes only the settings UI for Use System Prompt and removes page subtabs', () => {
    const samplers = read('src/ui/organisms/PresetVaultInspector/PresetSamplersTab.jsx');
    assert.doesNotMatch(samplers, /Use System Prompt|resolveEffectiveUseSysprompt|use_sysprompt:/);
    for (const title of ['Squash Consecutive System Messages', 'Prompt Post-Processing', 'Character Names Behavior', 'Continue Postfix', 'Continue Prefill', 'Inline Image Quality', 'Additional Parameters']) {
      assert.ok(samplers.includes(`title="${title}"`), title);
    }
    const page = read('src/ui/organisms/PresetVaultInspector/PresetVaultInspector.jsx');
    assert.doesNotMatch(page, /BookmarkRibbons|PRESET_SUB_TABS|aiSubTab|<PresetSamplersTab/);
    assert.match(page, /<CharacterBindingBar/);
    assert.match(page, /<PromptManager/);
    assert.match(read('src/features/chat/ChatComposer.jsx'), /label: 'Use System Prompt'/);
  });

  it('joins the preset header and prompt manager with one divider and no layout gap', () => {
    const page = read('src/ui/organisms/PresetVaultInspector/PresetVaultInspector.jsx');
    const content = page.split('<div className="bb-preset-content">')[1].split('<PresetManageModals')[0];
    assert.equal((content.match(/<Divider fullBleed/g) || []).length, 1);
    assert.match(content, /<\/section>\s*<Divider fullBleed \/>\s*<div className="bb-preset-prompts-stage">/);
    assert.match(read('src/ui/organisms/PresetVaultInspector/PresetVaultInspector.css'), /\.bb-preset-content\s*\{[^}]*gap: 0;/);
    const manager = read('src/ui/organisms/PromptManager/PromptManager.jsx');
    assert.doesNotMatch(manager, /<Divider/);
  });
});