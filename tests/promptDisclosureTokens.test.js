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
  assert.match(css, /\.bb-settings-card__row\s*\{\s*padding-inline: 57px 40px;/);
});