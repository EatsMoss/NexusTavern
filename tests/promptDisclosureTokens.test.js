import { it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const read = (path) => readFileSync(new URL(`../src/${path}`, import.meta.url), 'utf8');

it('gives iconless binding and sampler menus independent UI tokens with compact insets', () => {
  const tokens = read('styles/tokens.css');
  const bindingCss = read('ui/molecules/CharacterBindingBar/CharacterBindingBar.css');
  const presetCss = read('ui/organisms/PresetVaultInspector/PresetVaultInspector.css');
  for (const name of ['bound-characters-header-start', 'bound-characters-header-end', 'bound-characters-content-start',
    'bound-characters-content-end', 'samplers-context-header-start', 'samplers-context-header-end']) {
    assert.ok(tokens.includes(`--bb-${name}: 14px;`));
    assert.ok((name.startsWith('bound') ? bindingCss : presetCss).includes(`var(--bb-${name}, 14px)`));
  }
  assert.match(read('ui/organisms/PresetVaultInspector/PresetSamplersTab.jsx'), /title="Samplers & Context"\s*className="bb-samplers-context"/);
  const binding = read('ui/molecules/CharacterBindingBar/CharacterBindingBar.jsx');
  assert.match(binding, /className=\{`bb-char-bind-bar/);
  assert.doesNotMatch(binding.slice(binding.indexOf('<SettingsExpander'), binding.indexOf('badge={', binding.indexOf('<SettingsExpander'))), /\bicon=/);
});

it('keeps Settings geometry as the default and supports compact disclosure content without an icon slot', () => {
  const css = read('ui/molecules/SettingsCard/SettingsCard.css');
  assert.match(css, /padding-inline-start: var\(--bb-expander-header-start, 57px\);/);
  assert.match(css, /padding-inline-end: var\(--bb-expander-header-end, 14px\);/);
  assert.match(css, /padding-inline: var\(--bb-expander-header-start, 57px\) var\(--bb-expander-header-end, 40px\);/);
  assert.match(css, /padding-inline: var\(--bb-expander-content-start, 57px\) var\(--bb-expander-content-end, 40px\);/);
  assert.match(css, /\.bb-settings-card__row\s*\{\s*padding-inline: var\(--bb-settings-card-content-start, 57px\) var\(--bb-settings-card-content-end, 40px\);/);
  assert.match(css, /\.bb-settings-subrow\s*\{[\s\S]*?padding-inline: var\(--bb-settings-card-content-start, 57px\) var\(--bb-settings-card-content-end, 40px\);/);
  assert.match(read('ui/molecules/Slider/Slider.css'), /\.bb-m3-slider--row\s*\{[\s\S]*?padding-inline: var\(--bb-settings-card-content-start, 57px\) var\(--bb-settings-card-content-end, 40px\);/);
});

it('offers opt-in compact card tokens without changing Settings or Plugins defaults', () => {
  const tokens = read('styles/tokens.css');
  const css = read('ui/molecules/SettingsCard/SettingsCard.css');
  const component = read('ui/molecules/SettingsCard/SettingsCard.jsx');
  const presetCss = read('ui/organisms/PresetVaultInspector/PresetVaultInspector.css');
  for (const edge of ['start', 'end']) {
    assert.ok(tokens.includes(`--bb-card-compact-content-${edge}: 14px;`));
    assert.ok(css.includes(`--bb-settings-card-content-${edge}: var(--bb-card-compact-content-${edge}, 14px);`));
    assert.ok(css.includes(`--bb-expander-header-${edge}: var(--bb-card-compact-content-${edge}, 14px);`));
    assert.ok(css.includes(`--bb-expander-content-${edge}: var(--bb-card-compact-content-${edge}, 14px);`));
    assert.ok(presetCss.includes(`--bb-settings-card-content-${edge}: var(--bb-card-compact-content-${edge}, 14px);`));
  }
  assert.equal((component.match(/spacing = 'settings'/g) || []).length, 2);
  assert.equal((component.match(/spacing === 'compact' \? 'bb-settings-spacing--compact'/g) || []).length, 2);
  for (const path of [
    'features/api-hub/ApiHubModal.jsx',
    'ui/molecules/LibraryViewToolbar/LibraryViewToolbar.jsx',
    'ui/organisms/DeadEndCleanupModal/DeadEndCleanupModal.jsx',
    'ui/organisms/MergeBranchesModal/MergeBranchesModal.jsx',
    'ui/organisms/PromptManager/PromptEditorSheet.jsx',
    'ui/organisms/PromptTracePanel/PromptTracePanel.jsx',
    'features/characters/CharacterSheet/AdvancedDefinitionsPanel.jsx',
    'features/characters/CharacterSheet/LinksBindingsTab.jsx',
  ]) {
    assert.match(read(path), /<SettingsGroup[^>]*spacing="compact"/);
  }
  assert.match(read('features/worlds/LoreEntryAdvancedExpander.jsx'), /<SettingsCard[^>]*spacing="compact"/);
  assert.doesNotMatch(read('app/AppShell/PromptsSettingsContent.jsx'), /spacing="compact"/);
  assert.doesNotMatch(read('app/AppShell/PluginsTomeContent.jsx'), /spacing="compact"/);
});