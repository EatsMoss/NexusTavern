import test from 'node:test';
import assert from 'node:assert/strict';
import {
  stripRedundantOpenaiDraftData,
  serializeOpenaiComparable,
  buildCompactOpenaiPresetDraft,
  applyOpenaiPresetDraftToDiskPreset,
  resolveAuthoritativePresetDraft,
} from '../src/core/presets/presetDraftHelpers.js';
import { applyEditedPromptToOrdered } from '../src/ui/organisms/PromptManager/promptGroupsModel.js';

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
    assert.equal(cleanData.temperature, 1.0);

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
    assert.equal(hydratedDoc.data.temperature, 0.72);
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
});
