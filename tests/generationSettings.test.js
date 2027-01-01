import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import { ensureUserDirectories, NEXUSTAVERN_SESSION_FILE } from '../server/utils/paths.js';
import { readUserSettings, writeUserSettings } from '../server/services/cardStore.js';
import { initializeGlobalGenerationSettings, patchGlobalGenerationSettings } from '../server/services/generationSettingsStore.js';
import { savePresetByName, getPresetByName, exportPresetByName, importPresetsToCategory } from '../server/services/presetStore.js';
import { compileChatPrompt } from '../server/services/promptCompiler.js';
import { applyGenerationSettings, stripGlobalPresetSettings } from '../src/core/presets/generationSettings.js';
import { buildCompactOpenaiPresetDraft, serializeOpenaiComparable } from '../src/core/presets/presetDraftHelpers.js';
import express from 'express';
import { presetsRouter } from '../server/routes/presets.js';

test('one-time migration preserves the active preset and unsaved settings, including request overrides', async () => {
  ensureUserDirectories();
  const settings = readUserSettings();
  delete settings.nexustavern_generation_settings;
  await writeUserSettings(settings);
  fs.writeFileSync(NEXUSTAVERN_SESSION_FILE, JSON.stringify({ version: 3, presetDraft: {
    category: 'openai', presetName: 'Current', data: { temperature: 0.73, new_chat_prompt: '', custom_include_body: 'seed: 42' },
  } }));
  const current = { name: 'Current', data: { temperature: 1.9, openai_max_context: 32000, custom_include_headers: 'X-Test: retained' } };
  const migrated = await initializeGlobalGenerationSettings(current);
  assert.equal(migrated.temperature, 0.73);
  assert.equal(migrated.new_chat_prompt, '');
  assert.equal(migrated.openai_max_context, 32000);
  assert.equal(migrated.custom_include_body, 'seed: 42');
  assert.equal(migrated.custom_include_headers, 'X-Test: retained');
  assert.deepEqual(await initializeGlobalGenerationSettings({ name: 'Other', data: { temperature: 2 } }), migrated);
  assert.deepEqual(readUserSettings().nexustavern_generation_settings, migrated);
});

test('preset import/save/export never includes globals; generation ignores conflicting overrides', async () => {
  const globals = await patchGlobalGenerationSettings({ temperature: 0.42, new_chat_prompt: 'MY START', custom_include_body: '',
    custom_include_headers: '', squash_system_messages: false, openai_max_context: 8192, openai_max_tokens: 256 });
  const data = { temperature: 2, new_chat_prompt: 'FOREIGN START', custom_include_body: 'temperature: 2',
    prompts: [{ identifier: 'main', role: 'system', content: 'Preset instructions' }],
    prompt_order: [{ character_id: 100001, order: [{ identifier: 'main', enabled: true }] }] };
  await importPresetsToCategory('openai', [{ name: 'Foreign', data }]);
  await savePresetByName('openai', 'Foreign', { data });
  const disk = getPresetByName('openai', 'Foreign');
  assert.deepEqual(disk.data, stripGlobalPresetSettings(disk.data));
  assert.equal(disk.data.temperature, 2);
  assert.equal(disk.orderedPrompts[0].content, 'Preset instructions');
  assert.equal(exportPresetByName('openai', 'Foreign', { includeConnection: true }).data.temperature, 2);
  const saved = await savePresetByName('openai', 'User snapshot', { data: stripGlobalPresetSettings(applyGenerationSettings(disk, globals).data) });
  assert.equal(saved.data.temperature, 0.42);
  assert.equal(saved.data.new_chat_prompt, undefined);
  assert.deepEqual(readUserSettings().nexustavern_generation_settings, globals);
  const compiled = compileChatPrompt({ cardOverride: { name: 'Fixture' }, messagesOverride: [], recapOverride: { enabled: false },
    presetOverride: { data, orderedPrompts: [{ identifier: 'chatHistory', marker: true, enabled: true }] } });
  assert.equal(compiled.samplers.temperature, 0.42);
  assert.equal(compiled.stats.maxContext, 8192);
  assert.equal(compiled.messages.find((message) => message.source === 'newChatPrompt').content, 'MY START');
  assert.equal(compiled.samplers.custom_include_body, '');
});

test('global edits do not dirty presets or enter their drafts and survive switching/reverting', () => {
  const a = { name: 'A', data: { scenario_format: 'FOREIGN', extensions: { custom: true } }, orderedPrompts: [] };
  const first = applyGenerationSettings(a, { temperature: 0.3, scenario_format: 'MY FORMAT' });
  const changed = applyGenerationSettings(a, { temperature: 0.9, scenario_format: 'MY FORMAT' });
  assert.equal(serializeOpenaiComparable(first), serializeOpenaiComparable(changed));
  assert.equal(buildCompactOpenaiPresetDraft(changed).data.temperature, undefined);
  assert.equal(buildCompactOpenaiPresetDraft(changed).data.scenario_format, undefined);
  assert.equal(applyGenerationSettings({ ...a, name: 'B', data: { temperature: 2 } }, changed.data).data.temperature, 0.9);
  assert.equal(applyGenerationSettings(a, changed.data).data.scenario_format, 'MY FORMAT');
});

test('unknown fields and non-scalar values cannot enter global settings', async () => {
  await assert.rejects(patchGlobalGenerationSettings({ prompts: [] }), /Unknown/);
  await assert.rejects(patchGlobalGenerationSettings({ temperature: {} }), /Invalid/);
});

test('HTTP initializes globals before the first switch and patches them independently', async (t) => {
  const settings = readUserSettings();
  delete settings.nexustavern_generation_settings;
  settings.oai_settings = { ...settings.oai_settings, preset_settings_openai: 'Old legacy' };
  await writeUserSettings(settings);
  const { resolvePresetFilePath, invalidatePresetCaches } = await import('../server/services/presetStore.js');
  fs.writeFileSync(resolvePresetFilePath('openai', 'Old legacy'), JSON.stringify({ temperature: 0.65,
    new_chat_prompt: 'CURRENT', prompts: [], prompt_order: [] }));
  invalidatePresetCaches('openai');
  await savePresetByName('openai', 'New', { data: { temperature: 1.8, openai_max_tokens: 777,
    new_chat_prompt: 'FOREIGN', prompts: [], prompt_order: [] } });
  const app = express(); app.use(express.json()); app.use('/api/presets', presetsRouter);
  const server = app.listen(0, '127.0.0.1');
  await new Promise((resolve) => server.once('listening', resolve));
  t.after(() => new Promise((resolve) => server.close(resolve)));
  const base = `http://127.0.0.1:${server.address().port}/api/presets`;
  const switched = await fetch(`${base}/settings`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ activePresets: { openai: 'New' } }) });
  assert.equal(switched.status, 200);
  assert.equal(readUserSettings().nexustavern_generation_settings.temperature, 0.65);
  const response = await fetch(`${base}/generation-settings`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ temperature: 0.25 }) });
  assert.equal(response.status, 200);
  const overview = await (await fetch(`${base}/overview`)).json();
  assert.equal(overview.activePresets.openai, 'New');
  assert.equal(overview.generationSettings.temperature, 0.25);
  assert.equal(overview.generationSettings.new_chat_prompt, 'CURRENT');
  assert.equal(overview.generationSettings.load_samplers_on_preset_change, false);
  await fetch(`${base}/generation-settings`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ load_samplers_on_preset_change: true }) });
  const switchTo = async (name) => (await fetch(`${base}/settings`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ activePresets: { openai: name } }) })).json();
  assert.equal((await switchTo('Old legacy')).generationSettings.temperature, 0.65);
  const loaded = (await switchTo('New')).generationSettings;
  assert.equal(loaded.temperature, 1.8);
  assert.equal(loaded.openai_max_tokens, 777);
  assert.equal(loaded.new_chat_prompt, 'CURRENT');
  assert.equal(loaded.load_samplers_on_preset_change, true);
  await fetch(`${base}/generation-settings`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ temperature: 0.9 }) });
  assert.equal((await switchTo('New')).generationSettings.temperature, 0.9, 'same preset is not a switch');
  await fetch(`${base}/generation-settings`, { method: 'PATCH', headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ load_samplers_on_preset_change: false }) });
  assert.equal((await switchTo('Old legacy')).generationSettings.temperature, 0.9);
});