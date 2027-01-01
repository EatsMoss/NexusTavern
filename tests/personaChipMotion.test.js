import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';

const chip = readFileSync(new URL('../src/ui/molecules/PersonaChip/PersonaChip.jsx', import.meta.url), 'utf8');
const css = readFileSync(new URL('../src/ui/molecules/PersonaChip/PersonaChip.css', import.meta.url), 'utf8');
const hook = readFileSync(new URL('../src/features/chat/usePersonaSwitchTransition.js', import.meta.url), 'utf8');

describe('composer persona chip quick M3 motion', () => {
  it('crossfades name and avatar in 300ms using the standard M3 easing', () => {
    assert.match(css, /animation: bb-persona-chip-fade-out 300ms var\(--md-sys-motion-easing-standard/);
    assert.match(css, /animation: bb-persona-chip-fade-in 300ms var\(--md-sys-motion-easing-standard/);
    assert.doesNotMatch(css, /transform:|radial-gradient|drawer|pulse-ring|is-persona-collapsing/);
    assert.doesNotMatch(chip, /switch-prefix|trail-drawer|pulse-ring|isCollapsing/);
  });

  it('dismisses the transition after the crossfade without hold/collapse phases', () => {
    assert.match(hook, /const INLINE_SWITCH_MS = 300;/);
    assert.match(hook, /dispatch\(\{ type: 'DISMISS', key: activeKey \}\)/);
    assert.match(hook, /return \(\) => clearTimeout\(timer\)/);
    assert.doesNotMatch(hook, /collapsing|INLINE_HOLD_MS|INLINE_COLLAPSE_MS/);
  });

  it('keeps the outgoing name out of layout and respects both reduced motion settings', () => {
    assert.match(css, /\.bb-persona-chip__label--outgoing\s*\{\s*position: absolute;/);
    assert.match(css, /@media \(prefers-reduced-motion: reduce\)/);
    assert.match(css, /\[data-reduced-motion='true'\]/);
    assert.match(css, /animation: none;/);
    assert.match(css, /display: none;/);
  });
});