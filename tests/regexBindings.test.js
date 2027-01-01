import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import {
  normalizeRegexBinding,
  toggleRegexBinding,
  matchesRegexBinding,
  resolveBoundRegexScripts,
} from '../src/core/regex/regexBindings.js';

describe('Regex bindings', () => {
  it('normalizes targets without duplicates or invalid values', () => {
    assert.deepEqual(normalizeRegexBinding({
      characters: [' Alice.png ', 'Alice.png', '', null, 3],
      presets: ['Prose', 'Prose', ' '],
    }), { characters: ['Alice.png'], presets: ['Prose'] });
    assert.deepEqual(normalizeRegexBinding(null), { characters: [], presets: [] });
  });

  it('treats unbound rules as global', () => {
    assert.equal(matchesRegexBinding(undefined), true);
    assert.equal(matchesRegexBinding({}, { cardAvatar: 'Alice.png' }), true);
  });

  it('matches any linked character OR any linked preset', () => {
    const binding = { characters: ['Alice.png', 'Bob.png'], presets: ['Prose', 'Roleplay'] };
    assert.equal(matchesRegexBinding(binding, { cardAvatar: 'Bob.png' }), true);
    assert.equal(matchesRegexBinding(binding, { presetName: 'Roleplay' }), true);
    assert.equal(matchesRegexBinding(binding, {
      cardAvatar: 'Other.png', presetName: 'Other',
    }), false);
    assert.equal(matchesRegexBinding(binding), false);
  });

  it('links and unlinks individual targets without mutating existing bindings', () => {
    const original = { characters: ['Alice.png'], presets: ['Prose'] };
    const linked = toggleRegexBinding(original, 'presets', 'Roleplay');
    assert.deepEqual(linked.presets, ['Prose', 'Roleplay']);
    assert.deepEqual(original.presets, ['Prose']);
    assert.deepEqual(toggleRegexBinding(linked, 'presets', 'Roleplay'), original);
    assert.deepEqual(toggleRegexBinding(original, 'characters', 'Alice.png').characters, []);
    assert.deepEqual(toggleRegexBinding(original, 'characters', ''), original);
    assert.throws(() => toggleRegexBinding(original, 'unknown', 'Alice.png'));
  });

  it('preserves pipeline order and includes a dual match only once', () => {
    const scripts = [{ id: 'global' }, { id: 'linked' }, { id: 'other' }];
    const bindings = {
      linked: { characters: ['Alice.png'], presets: ['Prose'] },
      other: { characters: ['Bob.png'] },
    };
    assert.deepEqual(resolveBoundRegexScripts(scripts, bindings, {
      cardAvatar: 'Alice.png', presetName: 'Prose',
    }), scripts.slice(0, 2));
    assert.deepEqual(resolveBoundRegexScripts(scripts, bindings), [scripts[0]]);
  });
});