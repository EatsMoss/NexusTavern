import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import { normalizeWorldScanSettings } from '../src/core/worlds/worldInfoModel.js';

test('group scoring uses the canonical setting in both directions', () => {
  for (const enabled of [true, false]) {
    const current = normalizeWorldScanSettings({ world_info_use_group_scoring: !enabled });
    const patched = normalizeWorldScanSettings({
      world_info: { ...current, useGroupScoring: enabled },
    });
    assert.equal(patched.useGroupScoring, enabled);
    const reloaded = normalizeWorldScanSettings({
      world_info_use_group_scoring: patched.useGroupScoring,
    });
    assert.equal(reloaded.useGroupScoring, enabled);
  }
});

test('scan settings switch reads and patches the same group scoring field as the server', () => {
  const page = readFileSync(new URL('../src/features/worlds/JournalScanSettingsView.jsx', import.meta.url), 'utf8');
  const mutations = readFileSync(new URL('../server/services/worldMutations.js', import.meta.url), 'utf8');
  assert.match(page, /checked=\{Boolean\(cfg\.useGroupScoring\)\}/);
  assert.match(page, /onToggle=\{\(val\) => onPatchScanSettings\?\.\(\{ useGroupScoring: val \}\)\}/);
  assert.doesNotMatch(page, /cfg\.groupScoring|\{ groupScoring:/);
  assert.match(mutations, /settings\.world_info_use_group_scoring = next\.useGroupScoring/);
});