import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_ASSISTANT_PRESET_NAME,
  DEFAULT_RP_PRESET_NAME,
  buildBaseAssistantPresetData,
  buildBaseRpPresetData,
  buildEmptyRpPresetData,
} from '../server/defaults/defaultPresets.js';
import { ST_DEFAULT_SYSTEM_PROMPTS } from '../server/services/presetStore.js';
import {
  UNDELETABLE_SYSTEM_PROMPT_IDS,
  buildPromptTree,
} from '../src/ui/organisms/PromptManager/promptGroupsModel.js';
import { resolveEffectiveOrderedPrompts } from '../src/core/presets/promptCompilationRules.js';

function simulateNormalizedOrderedPrompts(presetData) {
  const byId = new Map(presetData.prompts.map((p) => [p.identifier, p]));
  const slot = presetData.prompt_order.find((s) => s.character_id === 100001);
  assert.ok(slot, 'Expected character_id 100001 prompt_order slot');
  return slot.order.map((entry) => {
    const def = byId.get(entry.identifier);
    assert.ok(def, `Missing prompt definition for ${entry.identifier}`);
    return {
      ...def,
      enabled: entry.identifier === 'chatHistory' ? true : Boolean(entry.enabled),
    };
  });
}

test('new assistant and RP presets use the canonical new chat prompt', () => {
  for (const build of [buildBaseAssistantPresetData, buildBaseRpPresetData, buildEmptyRpPresetData]) {
    assert.equal(build().new_chat_prompt, 'Start a new chat');
  }
});

test('new RP presets preserve the canonical structure, settings and protected prompts with empty Main and Last', () => {
  const original = buildBaseRpPresetData();
  const empty = buildEmptyRpPresetData();
  const expected = structuredClone(original);
  for (const prompt of expected.prompts) {
    if (prompt.identifier === 'main' || prompt.identifier === 'jailbreak') prompt.content = '';
  }
  assert.deepEqual(empty, expected);
  assert.notEqual(original.prompts.find((prompt) => prompt.identifier === 'main').content, '');
  const ordered = simulateNormalizedOrderedPrompts(empty);
  for (const id of UNDELETABLE_SYSTEM_PROMPT_IDS) {
    assert.ok(ordered.some((prompt) => prompt.identifier === id));
  }
  const tree = buildPromptTree(ordered);
  assert.deepEqual(tree.map((node) => node.xmlTag || node.id),
    ['unused', 'chat_guidelines', 'scenario', 'chatHistory', 'post_history']);
});

test('defaultPresets — NexusTavern Base Assistant & NexusTavern - Base RP', async (t) => {
  await t.test('names match exact canonical strings', () => {
    assert.equal(DEFAULT_ASSISTANT_PRESET_NAME, 'NexusTavern - Base Assistant');
    assert.equal(DEFAULT_RP_PRESET_NAME, 'NexusTavern - Base RP');
  });

  await t.test('NexusTavern Base Assistant keeps all 12 undeletable ST system prompts & disables RP extras', () => {
    const data = buildBaseAssistantPresetData();
    const ordered = simulateNormalizedOrderedPrompts(data);

    const presentIds = new Set(ordered.map((p) => p.identifier));
    for (const sys of ST_DEFAULT_SYSTEM_PROMPTS) {
      assert.ok(presentIds.has(sys.identifier), `Missing system prompt: ${sys.identifier}`);
    }
    for (const id of UNDELETABLE_SYSTEM_PROMPT_IDS) {
      assert.ok(presentIds.has(id), `Missing undeletable prompt: ${id}`);
    }

    const effective = resolveEffectiveOrderedPrompts(ordered);
    assert.deepEqual(
      effective.map((p) => p.identifier),
      ['main', 'charDescription', 'chatHistory'],
    );
  });

  await t.test('NexusTavern - Base RP builds clean XML folder tree (<unused>, <chat_guidelines>, <scenario> + <{{user}}>, <post_history>) and omits disabled legacy prompts', () => {
    const data = buildBaseRpPresetData();
    const ordered = simulateNormalizedOrderedPrompts(data);

    const presentIds = new Set(ordered.map((p) => p.identifier));
    for (const id of UNDELETABLE_SYSTEM_PROMPT_IDS) {
      assert.ok(presentIds.has(id), `Missing undeletable prompt: ${id}`);
    }

    const tree = buildPromptTree(ordered);
    assert.deepEqual(
      tree.map((node) => (node.type === 'group' ? `group:${node.xmlTag}:${node.enabled}` : `prompt:${node.id}`)),
      [
        'group:unused:false',
        'group:chat_guidelines:true',
        'group:scenario:true',
        'prompt:chatHistory',
        'group:post_history:true',
      ],
    );

    // Check nested <{{user}}> folder inside <scenario>
    const scenarioGroup = tree[2];
    assert.equal(scenarioGroup.hasSubgroups, true);
    const nestedUserGroup = scenarioGroup.children.find((ch) => ch.type === 'group');
    assert.ok(nestedUserGroup);
    assert.equal(nestedUserGroup.xmlTag, '{{user}}');

    // Check disabled <unused> hides legacy prompts completely during compilation
    const effective = resolveEffectiveOrderedPrompts(ordered);
    const effectiveIds = effective.map((p) => p.identifier);
    assert.equal(effectiveIds.includes('dialogueExamples'), false);
    assert.equal(effectiveIds.includes('enhanceDefinitions'), false);
    assert.equal(effectiveIds.includes('charPersonality'), false);
    assert.equal(effectiveIds.includes('scenario'), false);
    assert.equal(effectiveIds.includes('nsfw'), false);
    assert.equal(effectiveIds.includes('main'), true);
    assert.equal(effectiveIds.includes('personaDescription'), true);
    assert.equal(effectiveIds.includes('charDescription'), true);
    assert.equal(effectiveIds.includes('chatHistory'), true);
    assert.equal(effectiveIds.includes('jailbreak'), true);

    // Ensure content-neutral RP text (no NSFW keywords and no censorship disclaimers)
    const mainContent = ordered.find((p) => p.identifier === 'main').content.toLowerCase();
    assert.equal(mainContent.includes('nsfw'), false);
    assert.equal(mainContent.includes('sex'), false);
    assert.equal(mainContent.includes('erotica'), false);
    assert.equal(mainContent.includes('safe for work'), false);
  });
});
