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
    assert.match(workspace, /promptsSettingsContent=.*<LazyPromptsSettingsContent presets=\{promptsProps.presets\} \/>/);
    assert.ok(findSettingsDestinations('temperature').every((item) => item.categoryId !== 'prompts'));
    const panel = read('src/features/customization/SettingsTomePanel.jsx');
    assert.match(panel, /categoryId === 'prompts' && promptsSettingsContent/);
    assert.match(panel, /id === 'prompts' \? 'configuration' : null/);
  });

  it('reuses the current preset draft while keeping preset management and samplers on the page', () => {
    const content = read('src/app/AppShell/PromptsSettingsContent.jsx');
    assert.match(content, /title="Load sampler values when switching presets"/);
    assert.doesNotMatch(content, /[\u0400-\u04ff]/);
    assert.match(content, /presets\?\.generationSettings/);
    assert.match(content, /presets\?\.handlePatchGenerationSettings/);
    assert.doesNotMatch(content, /Active Prompt Preset|PresetSamplersCard|Save preset|handleSavePresetDoc/);
    const page = read('src/ui/organisms/PresetVaultInspector/PresetVaultInspector.jsx');
    assert.match(page, /<SettingsGroup title="Scope & Samplers" icon="sliders">/);
    assert.match(page, /<PresetSamplersCard[\s\S]*activeModelMeta=\{activeModelMeta\}/);
    assert.match(read('src/app/AppShell/PromptsTomeContent.jsx'), /activeModelMeta=\{apiHub\?\.activeModelMeta\}/);
    assert.match(content, /<PresetSamplersTab/);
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
});