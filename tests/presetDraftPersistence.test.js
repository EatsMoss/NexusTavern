import test from 'node:test';
import assert from 'node:assert/strict';
import {
  stripRedundantOpenaiDraftData,
  serializeOpenaiComparable,
  buildCompactOpenaiPresetDraft,
  applyOpenaiPresetDraftToDiskPreset,
  resolveAuthoritativePresetDraft,
  evaluateCharacterPresetAutoSwitch,
  resolveCharacterPresetSwitchAction,
} from '../src/core/presets/presetDraftHelpers.js';
import { applyEditedPromptToOrdered } from '../src/core/presets/promptGroupsModel.js';
import { resolveActivePresetFromList } from '../server/services/presetStore.js';

test('presetDraftHelpers — unsaved prompt/editor/sampler persistence & Revert semantics', async (t) => {
  const sampleDiskPreset = {
    category: 'openai',
    name: 'TestPreset',
    data: {
      temperature: 1.0,
      top_p: 0.95,
      openai_max_context: 32000,
      openai_max_tokens: 1200,
      prompts: Array.from({ length: 30 }, (_, i) => ({
        identifier: `p_${i}`,
        name: `Prompt ${i}`,
        content: 'Long system prompt body '.repeat(60),
      })),
      prompt_order: [
        {
          character_id: 100001,
          order: Array.from({ length: 30 }, (_, i) => ({ identifier: `p_${i}`, enabled: true })),
        },
      ],
    },
    orderedPrompts: [
      {
        identifier: 'main',
        name: 'Main Prompt',
        role: 'system',
        content: 'Original disk instructions.',
        enabled: true,
      },
      {
        identifier: 'chatHistory',
        name: 'Chat History',
        marker: true,
        enabled: true,
      },
    ],
    unlinkedPrompts: [],
  };

  await t.test('strips duplicate prompts/prompt_order from draft.data so unload keepalive stays compact', () => {
    const cleanData = stripRedundantOpenaiDraftData(sampleDiskPreset.data);
    assert.equal('prompts' in cleanData, false);
    assert.equal('prompt_order' in cleanData, false);
    assert.equal(cleanData.temperature, undefined);

    const draft = buildCompactOpenaiPresetDraft(sampleDiskPreset, 1700000000000);
    const serializedBytes = JSON.stringify({ presetDraft: draft }).length;
    assert.ok(
      serializedBytes < 5000,
      `Expected compact draft payload (<5 KB), got ${serializedBytes} bytes`,
    );
  });

  await t.test('round-trips PromptEditorSheet text edits & sampler tweaks across reloads/restarts without mutating disk preset', () => {
    const cleanSnapshot = serializeOpenaiComparable(sampleDiskPreset);

    // User edits prompt text in PromptEditorSheet and clicks Apply/Save, plus tweaks temperature
    const editedDoc = {
      ...sampleDiskPreset,
      data: { ...sampleDiskPreset.data, temperature: 0.72 },
      orderedPrompts: applyEditedPromptToOrdered(sampleDiskPreset.orderedPrompts, {
        identifier: 'main',
        name: 'Main Prompt',
        role: 'system',
        content: 'Edited in PromptEditorSheet and saved to session draft.',
        enabled: true,
      }),
    };

    const persistedDraft = buildCompactOpenaiPresetDraft(editedDoc, 1700000050000);

    // Disk preset remains untouched until explicit preset Save
    assert.equal(sampleDiskPreset.data.temperature, 1.0);
    assert.equal(sampleDiskPreset.orderedPrompts[0].content, 'Original disk instructions.');

    // Simulate full Tavern restart (localStorage empty, restored from server session.json)
    const afterRestart = resolveAuthoritativePresetDraft({
      localRecord: null,
      serverDraft: persistedDraft,
      serverDraftUpdatedAtMs: persistedDraft.updatedAtMs,
    });
    assert.equal(afterRestart.source, 'server');
    assert.equal(afterRestart.needsLocalSync, true);

    const hydratedDoc = applyOpenaiPresetDraftToDiskPreset(sampleDiskPreset, afterRestart.draft);
    assert.equal(hydratedDoc.data.temperature, 1.0, 'preset drafts cannot restore sampler edits');
    assert.equal(
      hydratedDoc.orderedPrompts[0].content,
      'Edited in PromptEditorSheet and saved to session draft.',
    );
    assert.ok(Array.isArray(hydratedDoc.data.prompts), 'Preserves underlying ST prompts array from disk');
    assert.notEqual(serializeOpenaiComparable(hydratedDoc), cleanSnapshot, 'Remains dirty so Revert is available');
  });

  await t.test('prevents stale drafts from resurrecting after Revert or Save tombstone', () => {
    const staleDraft = {
      category: 'openai',
      presetName: 'TestPreset',
      data: { temperature: 0.5 },
      orderedPrompts: [],
      updatedAtMs: 1000,
    };

    // Case 1: Reverted locally (tombstone at t=2000), server still had stale draft at t=1000
    const revertedLocally = resolveAuthoritativePresetDraft({
      localRecord: { cleared: true, updatedAtMs: 2000 },
      serverDraft: staleDraft,
      serverDraftUpdatedAtMs: 1000,
    });
    assert.equal(revertedLocally.draft, null);
    assert.equal(revertedLocally.needsServerSync, true);

    // Case 2: Reverted on server (serverDraft=null, serverDraftUpdatedAtMs=3000), stale local draft at t=1000
    const revertedOnServer = resolveAuthoritativePresetDraft({
      localRecord: staleDraft,
      serverDraft: null,
      serverDraftUpdatedAtMs: 3000,
    });
    assert.equal(revertedOnServer.draft, null);
    assert.equal(revertedOnServer.needsLocalSync, true);
  });

  await t.test('resolveActivePresetFromList — prevents 404 on empty folders & resolves fuzzy/deleted names', () => {
    // Empty TextGen Settings folder on fresh install -> returns "" instead of phantom "Default"
    assert.equal(resolveActivePresetFromList('', [], 'Default'), '');
    assert.equal(resolveActivePresetFromList('Default', [], 'Default'), '');

    const oaiList = [
      { name: 'Argon v2 ', fileName: 'Argon v2 .json' },
      { name: 'CustomRP', fileName: 'CustomRP.json' },
    ];

    // Preserves trailing space before .json and matches canonical p.name
    assert.equal(resolveActivePresetFromList('Argon v2 ', oaiList, 'Default'), 'Argon v2 ');
    assert.equal(resolveActivePresetFromList('Argon v2', oaiList, 'Default'), 'Argon v2 ');
    assert.equal(resolveActivePresetFromList('CustomRP.json', oaiList, 'Default'), 'CustomRP');

    // Deleted preset in settings.json falls back to real existing preset instead of broken name
    assert.equal(resolveActivePresetFromList('DeletedOldPreset', oaiList, 'Default'), 'Argon v2 ');
  });

  await t.test('evaluateCharacterPresetAutoSwitch — keeps last preset on page reload and switches on manual card change', () => {
    // 1. Presets finished booting while cards are still loading -> wait without applying bound preset
    let step = evaluateCharacterPresetAutoSwitch({
      presetsBootDone: true,
      loadingCards: true,
      bootBaselineRecorded: false,
      lastCardId: '',
      selectedCardId: '',
    });
    assert.equal(step.shouldApplyBoundPreset, false);
    assert.equal(step.nextBootBaselineRecorded, false);

    // 2. Boot card "Alice.png" finishes restoring -> records baseline WITHOUT overriding last active preset
    step = evaluateCharacterPresetAutoSwitch({
      presetsBootDone: true,
      loadingCards: false,
      bootBaselineRecorded: step.nextBootBaselineRecorded,
      lastCardId: step.nextLastCardId,
      selectedCardId: 'Alice.png',
    });
    assert.equal(step.shouldApplyBoundPreset, false);
    assert.equal(step.nextBootBaselineRecorded, true);
    assert.equal(step.nextLastCardId, 'Alice.png');

    // 3. Re-render on the same card -> no auto-switch
    step = evaluateCharacterPresetAutoSwitch({
      presetsBootDone: true,
      loadingCards: false,
      bootBaselineRecorded: step.nextBootBaselineRecorded,
      lastCardId: step.nextLastCardId,
      selectedCardId: 'Alice.png',
    });
    assert.equal(step.shouldApplyBoundPreset, false);

    // 4. User manually selects another character "Bob.png" -> applies Bob's bound preset
    step = evaluateCharacterPresetAutoSwitch({
      presetsBootDone: true,
      loadingCards: false,
      bootBaselineRecorded: step.nextBootBaselineRecorded,
      lastCardId: step.nextLastCardId,
      selectedCardId: 'Bob.png',
    });
    assert.equal(step.shouldApplyBoundPreset, true);
    assert.equal(step.nextLastCardId, 'Bob.png');

    // 5. User switches back to "Alice.png" -> applies Alice's bound preset
    step = evaluateCharacterPresetAutoSwitch({
      presetsBootDone: true,
      loadingCards: false,
      bootBaselineRecorded: step.nextBootBaselineRecorded,
      lastCardId: step.nextLastCardId,
      selectedCardId: 'Alice.png',
    });
    assert.equal(step.shouldApplyBoundPreset, true);
    assert.equal(step.nextLastCardId, 'Alice.png');

    // 6. Active character is cleared (e.g. deleted) -> evaluates transition to restore previous preset
    step = evaluateCharacterPresetAutoSwitch({
      presetsBootDone: true,
      loadingCards: false,
      bootBaselineRecorded: step.nextBootBaselineRecorded,
      lastCardId: step.nextLastCardId,
      selectedCardId: '',
    });
    assert.equal(step.shouldApplyBoundPreset, true);
    assert.equal(step.nextLastCardId, '');
  });

  await t.test('resolveCharacterPresetSwitchAction — restores previous preset on exit from bound character & across chained bindings', () => {
    const presets = [
      { name: 'NexusTavern - Base RP' },
      { name: 'NexusTavern - Base Assistant' },
      { name: 'SciFi Custom' },
    ];

    // 1. Default RP preset active on Nexus High; user enters Nexus Assistant (bound to Base Assistant)
    const enterAssistant = resolveCharacterPresetSwitchAction({
      boundPreset: 'NexusTavern - Base Assistant',
      currentPreset: 'NexusTavern - Base RP',
      preAutoSwitchPreset: '',
      availablePresets: presets,
    });
    assert.deepEqual(enterAssistant, {
      targetPreset: 'NexusTavern - Base Assistant',
      nextPreAutoSwitchPreset: 'NexusTavern - Base RP',
      mode: 'apply-bound',
    });

    // 2. From Nexus Assistant, user jumps directly to another bound card (SciFi Custom)
    //    Origin must stay 'NexusTavern - Base RP' instead of being overwritten by 'NexusTavern Base Assistant'
    const enterSecondBound = resolveCharacterPresetSwitchAction({
      boundPreset: 'SciFi Custom',
      currentPreset: enterAssistant.targetPreset,
      preAutoSwitchPreset: enterAssistant.nextPreAutoSwitchPreset,
      availablePresets: presets,
    });
    assert.deepEqual(enterSecondBound, {
      targetPreset: 'SciFi Custom',
      nextPreAutoSwitchPreset: 'NexusTavern - Base RP',
      mode: 'apply-bound',
    });

    // 3. User exits to an unbound character (e.g. Nexus High) -> restores 'NexusTavern - Base RP'
    const exitToUnbound = resolveCharacterPresetSwitchAction({
      boundPreset: '',
      currentPreset: enterSecondBound.targetPreset,
      preAutoSwitchPreset: enterSecondBound.nextPreAutoSwitchPreset,
      availablePresets: presets,
    });
    assert.deepEqual(exitToUnbound, {
      targetPreset: 'NexusTavern - Base RP',
      nextPreAutoSwitchPreset: '',
      mode: 'restore-previous',
    });

    // 4. Switching between two unbound characters does nothing
    const unboundToUnbound = resolveCharacterPresetSwitchAction({
      boundPreset: '',
      currentPreset: 'NexusTavern - Base RP',
      preAutoSwitchPreset: '',
      availablePresets: presets,
    });
    assert.deepEqual(unboundToUnbound, {
      targetPreset: '',
      nextPreAutoSwitchPreset: '',
      mode: 'none',
    });
  });
});
