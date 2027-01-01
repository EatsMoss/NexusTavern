import assert from 'node:assert/strict';
import test from 'node:test';
import { buildExtensionInjectedPrompts, resolvePromptEditorTarget, computeTotalPromptTokens,
  buildExtensionPromptConfigPatch } from '../src/core/presets/promptGroupsModel.js';
import { buildCompactOpenaiPresetDraft, applyOpenaiPresetDraftToDiskPreset } from '../src/core/presets/presetDraftHelpers.js';
import { writeExtensionPromptOverride } from '../src/core/presets/extensionPromptOverrides.js';

test('extension entries expose content, metadata, disabled switches and isolated persisted overrides', () => {
  const source = 'plugin:example.memory/rules';
  const data = { extension_prompt_overrides: writeExtensionPromptOverride({}, source,
    { content: 'Edited rules', enabled: false, role: 'user' }) };
  const context = { extensionPromptContributions: [{ source, pluginId: 'example.memory', id: 'rules',
    content: 'Generated rules', role: 'system', position: 'before-history' }], extensionPromptData: data,
    extensionPromptMetadata: { 'example.memory': { name: 'Memory', icon: 'bookOpen' } } };
  const [entry] = buildExtensionInjectedPrompts(context);
  assert.equal(entry.extensionIcon, 'bookOpen');
  assert.equal(entry.prompt.content, 'Edited rules');
  assert.equal(entry.prompt.enabled, false);
  assert.equal(entry.slotAnchor, 'before_chat_history');
  assert.equal(computeTotalPromptTokens([], context), 0);
  assert.equal(resolvePromptEditorTarget([], { mode: 'prompt', id: source }, context).target.role, 'user');
  const draft = buildCompactOpenaiPresetDraft({ name: 'Fixture', data, orderedPrompts: [] });
  assert.deepEqual(applyOpenaiPresetDraftToDiskPreset({ name: 'Fixture', data: {} }, JSON.parse(JSON.stringify(draft))).data, data);
  context.extensionPromptData = { extension_prompt_overrides: writeExtensionPromptOverride(data, source, { enabled: true }) };
  assert.equal(buildExtensionInjectedPrompts(context)[0].prompt.enabled, true);
  assert.ok(computeTotalPromptTokens([], context) > 0);
});

test('disabled recap prompts remain editable and persist individual enable flags', () => {
  const entries = buildExtensionInjectedPrompts({ recapConfig: { enabled: true, openingEnabled: false,
    closingEnabled: false, openingPrompt: 'Opening rules', closingPrompt: 'Closing rules' } });
  assert.equal(entries.length, 2);
  assert.ok(entries.every((entry) => !entry.prompt.enabled));
  assert.equal(buildExtensionPromptConfigPatch({ ...entries[0].prompt, enabled: true }).patch.openingEnabled, true);
  assert.deepEqual(buildExtensionPromptConfigPatch({ ...entries[0].prompt, enabled: true, extensionToggleOnly: true }),
    { extensionId: 'recap', patch: { openingEnabled: true } });
});