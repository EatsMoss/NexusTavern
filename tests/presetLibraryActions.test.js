import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import {
  createEmptyRpPresetByName,
  exportCategoryPresetsZip,
  listCategoryPresets,
  exportPresetByName,
  OAI_CONNECTION_SETTING_KEYS,
} from '../server/services/presetStore.js';
import { extractZipEntries } from '../server/utils/zipBuilder.js';

test('new preset rejects empty, reserved, path-like and existing names without writing', async () => {
  for (const name of ['', ' ', '.', '..', '../escape', 'CON', 'name?', 'trailing.']) {
    await assert.rejects(createEmptyRpPresetByName(name), /valid preset name/);
  }
  const existing = listCategoryPresets('openai').presets[0];
  if (existing) {
    await assert.rejects(createEmptyRpPresetByName(existing.name.toUpperCase()), /already exists/);
  }
});

test('bulk preset ZIP uses clean canonical JSON exports and excludes connection settings', () => {
  const list = listCategoryPresets('openai').presets;
  const archive = exportCategoryPresetsZip('openai');
  const entries = extractZipEntries(archive.buffer);
  assert.equal(archive.count, list.length);
  assert.equal(entries.length, list.length);
  for (const entry of entries) {
    const data = JSON.parse(entry.buffer.toString('utf8'));
    const expected = exportPresetByName('openai', entry.fileName);
    assert.deepEqual(data, expected.data);
    for (const key of OAI_CONNECTION_SETTING_KEYS) assert.equal(key in data, false);
  }
});

test('new preset modal awaits creation, retains errors and uses the existing unsaved-switch flow', () => {
  const modal = readFileSync(new URL('../src/ui/organisms/PresetVaultInspector/PresetManageModals.jsx', import.meta.url), 'utf8');
  const inspector = readFileSync(new URL('../src/ui/organisms/PresetVaultInspector/PresetVaultInspector.jsx', import.meta.url), 'utf8');
  assert.match(modal, /await onCreateEmptyPreset\(clean\)/);
  assert.match(modal, /setCreateError\(err.message/);
  assert.match(modal, /if \(creatingPreset\) return/);
  assert.match(inspector, /onCreatedPreset=\{\(preset\) => handleRequestSwitchPreset\(preset.name\)\}/);
});