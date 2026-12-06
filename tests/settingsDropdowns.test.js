import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync, readdirSync } from 'node:fs';

const sectionsUrl = new URL('../src/features/customization/sections/', import.meta.url);
const readSection = (name) => readFileSync(new URL(name, sectionsUrl), 'utf8');

describe('settings choice dropdowns', () => {
  it('retains Dark/Light as the only segmented choice in settings', () => {
    for (const name of readdirSync(sectionsUrl).filter((name) => name.endsWith('.jsx'))) {
      const source = readSection(name);
      const groups = source.match(/<ToggleGroup\b[\s\S]*?\/>/g) || [];
      assert.equal(groups.length, name === 'ColorSchemeSection.jsx' ? 1 : 0, name);
      assert.doesNotMatch(source, /<(?:SegmentedGroup|IconToggleGroup)\b/, name);
      if (groups.length) {
        assert.match(groups[0], /value=\{config\.themeMode\}/);
        assert.match(groups[0], /value: 'dark'/);
        assert.match(groups[0], /value: 'light'/);
      }
    }
  });

  it('uses simple UI-kit dropdowns for all converted settings choices', () => {
    const choices = {
      'AmbientStageLightsExpander.jsx': ['config.ambientLightsStyle'],
      'ColorSchemeSection.jsx': ['config.colorScheme'],
      'LayoutAndSurfacesSection.jsx': ["config.shaderStyle === 'off' ? 'caustics' : config.shaderStyle"],
      'StageBackdropSection.jsx': ['config.backdropMode'],
      'SystemSection.jsx': ['String(ai.tailLoadCount || 20)'],
      'ChatAndAiSection.jsx': [
        'ai.enterToSend',
        "ai.characterEnterPortraitMode === 'fast' ? 'fast' : 'full'",
        "ai.characterEnterBranchStyle === 'compact' ? 'compact' : 'map'",
        'ai.exampleMessagesBehavior',
        'cache.ttl',
      ],
    };
    for (const [name, values] of Object.entries(choices)) {
      const source = readSection(name);
      const dropdowns = source.match(/<Dropdown\b[\s\S]*?\/>/g) || [];
      for (const value of values) {
        const dropdown = dropdowns.find((block) => block.includes(`value={${value}}`));
        assert.ok(dropdown, `${name}: ${value}`);
        assert.match(dropdown, /searchable=\{false\}/);
        assert.match(dropdown, /allowStars=\{false\}/);
        assert.match(dropdown, /onChange=/);
        assert.match(dropdown, /options=/);
      }
    }
  });

  it('preserves numeric history conversion, ambient activation and disabled cache TTL', () => {
    assert.match(readSection('SystemSection.jsx'), /patchAi\(\{ tailLoadCount: Number\(val\) \}\)/);
    assert.match(readSection('AmbientStageLightsExpander.jsx'), /updateConfig\(\{ ambientLightsEnabled: true, ambientLightsStyle \}\)/);
    const ttl = readSection('ChatAndAiSection.jsx')
      .match(/<Dropdown\b[\s\S]*?\/>/g)
      .find((block) => block.includes('value={cache.ttl}'));
    assert.match(ttl, /disabled=\{!cache\.enabled\}/);
  });
});