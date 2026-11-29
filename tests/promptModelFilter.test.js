import test from 'node:test';
import assert from 'node:assert/strict';
import {
  resolveCanonicalModelFamily,
  normalizePromptModelFilter,
  evaluatePromptModelFilter,
  resolvePromptModelFilterBadgeMeta,
} from '../src/core/presets/promptModelFilter.js';
import { resolveEffectiveOrderedPrompts } from '../src/core/presets/promptCompilationRules.js';
import {
  buildPromptTree,
  computeTotalEnabledTreeTokens,
  applyEditedPromptToOrdered,
  applyEditedGroupToOrdered,
  createNewXmlGroupPair,
} from '../src/ui/organisms/PromptManager/promptGroupsModel.js';

test('promptModelFilter — family detection, model matching, tree tokens & compilation', async (t) => {
  await t.test('detects canonical model families and custom families accurately', () => {
    assert.equal(resolveCanonicalModelFamily('gemini-4-argon'), 'gemini');
    assert.equal(resolveCanonicalModelFamily('claude-opus-4-6-europapa'), 'claude');
    assert.equal(resolveCanonicalModelFamily('deepseek/deepseek-r1'), 'deepseek');
    assert.equal(resolveCanonicalModelFamily('gpt-4.1-mini'), 'gpt');
    assert.equal(resolveCanonicalModelFamily('grok-3-beta'), 'grok');

    const customFamilies = [{ id: 'argon_custom', label: 'Argon', keyword: 'argon' }];
    assert.equal(
      resolveCanonicalModelFamily('my-argon-v2', '', '', customFamilies),
      'argon_custom',
    );
  });

  await t.test('evaluates multi-family and specific model filters against active chat model', () => {
    const geminiFilter = normalizePromptModelFilter({
      families: ['gemini'],
      models: [],
    });
    assert.equal(
      evaluatePromptModelFilter(geminiFilter, {
        modelId: 'gemini-4-argon',
        modelName: 'Gemini 4 Argon',
      }).isMatch,
      true,
    );
    assert.equal(
      evaluatePromptModelFilter(geminiFilter, {
        modelId: 'claude-opus-4-6',
        modelName: 'Claude Opus 4.6',
      }).isMatch,
      false,
    );

    const specificFilter = normalizePromptModelFilter({
      families: ['claude'],
      models: ['gemini-4-argon'],
    });
    assert.equal(
      evaluatePromptModelFilter(specificFilter, {
        modelId: 'google/gemini-4-argon',
        rawModelId: 'google-ai::gemini-4-argon',
      }).isMatch,
      true,
    );
    assert.equal(
      evaluatePromptModelFilter(specificFilter, {
        modelId: 'gemini-2.5-pro',
      }).isMatch,
      false,
    );
    assert.equal(
      evaluatePromptModelFilter(specificFilter, {
        modelId: 'claude-sonnet-4-20250514',
      }).isMatch,
      true,
    );
  });

  await t.test('builds badge metadata with family icon keys and active/standby status', () => {
    const badgeActive = resolvePromptModelFilterBadgeMeta(
      { families: ['gemini'], models: ['claude-opus-4'] },
      { modelId: 'gemini-4-argon', modelName: 'Gemini 4 Argon' },
    );
    assert.ok(badgeActive);
    assert.equal(badgeActive.isMatch, true);
    assert.equal(badgeActive.primaryLabel, 'Gemini +1');
    assert.equal(badgeActive.icons[0].key, 'makersuite');
    assert.equal(badgeActive.icons[1].key, 'claude');

    const badgeStandby = resolvePromptModelFilterBadgeMeta(
      { families: [], models: ['gemini-4-argon'] },
      { modelId: 'claude-opus-4', modelName: 'Claude Opus 4' },
    );
    assert.ok(badgeStandby);
    assert.equal(badgeStandby.isMatch, false);
    assert.equal(badgeStandby.primaryLabel, 'gemini-4-argon');
    assert.equal(badgeStandby.icons[0].key, 'makersuite');
  });

  await t.test('filters prompts and entire XML groups in resolveEffectiveOrderedPrompts', () => {
    const { groupId, openPrompt, closePrompt } = createNewXmlGroupPair([], 'gemini_rules');
    openPrompt.bb_model_filter = { families: ['gemini'], models: [] };
    closePrompt.bb_model_filter = { families: ['gemini'], models: [] };

    const ordered = [
      {
        identifier: 'main',
        name: 'Main Prompt',
        role: 'system',
        content: 'Always active system instructions.',
        enabled: true,
      },
      {
        identifier: 'argon_only',
        name: 'Argon Special',
        role: 'system',
        content: 'Only sent to gemini-4-argon.',
        enabled: true,
        bb_model_filter: { families: [], models: ['gemini-4-argon'] },
      },
      openPrompt,
      {
        identifier: 'inside_gemini_group',
        name: 'Nested Gemini Child',
        role: 'system',
        content: 'Inside Gemini XML group.',
        enabled: true,
      },
      closePrompt,
      {
        identifier: 'chatHistory',
        name: 'Chat History',
        marker: true,
        enabled: true,
      },
    ];

    const compiledForClaude = resolveEffectiveOrderedPrompts(ordered, {
      generationType: 'normal',
      activeModelContext: { modelId: 'claude-opus-4-6', family: 'claude' },
    });
    assert.deepEqual(
      compiledForClaude.map((p) => p.identifier),
      ['main', 'chatHistory'],
    );

    const compiledForGeminiPro = resolveEffectiveOrderedPrompts(ordered, {
      generationType: 'normal',
      activeModelContext: { modelId: 'gemini-2.5-pro', family: 'gemini' },
    });
    assert.deepEqual(
      compiledForGeminiPro.map((p) => p.identifier),
      ['main', openPrompt.identifier, 'inside_gemini_group', closePrompt.identifier, 'chatHistory'],
    );

    const compiledForGeminiArgon = resolveEffectiveOrderedPrompts(ordered, {
      generationType: 'normal',
      activeModelContext: { modelId: 'gemini-4-argon', family: 'gemini' },
    });
    assert.deepEqual(
      compiledForGeminiArgon.map((p) => p.identifier),
      [
        'main',
        'argon_only',
        openPrompt.identifier,
        'inside_gemini_group',
        closePrompt.identifier,
        'chatHistory',
      ],
    );
    assert.ok(groupId);
  });

  await t.test('excludes standby model-filtered prompts and groups from active tree token sum', () => {
    const { groupId, openPrompt, closePrompt } = createNewXmlGroupPair([], 'claude_only_group');
    let ordered = [
      {
        identifier: 'base_prompt',
        name: 'Base',
        role: 'system',
        content: 'Hello world base prompt text',
        enabled: true,
      },
      {
        identifier: 'gemini_prompt',
        name: 'Gemini Rules',
        role: 'system',
        content: 'Specific instructions for Gemini models only with extra tokens',
        enabled: true,
      },
      openPrompt,
      {
        identifier: 'claude_child',
        name: 'Claude Child',
        role: 'system',
        content: 'Nested instructions inside Claude group',
        enabled: true,
      },
      closePrompt,
    ];

    ordered = applyEditedPromptToOrdered(ordered, {
      identifier: 'gemini_prompt',
      bb_model_filter: { families: ['gemini'], models: [] },
    });
    ordered = applyEditedGroupToOrdered(ordered, {
      groupId,
      xmlTag: 'claude_only_group',
      groupName: 'claude_only_group',
      role: 'system',
      injection_position: 0,
      injection_depth: 4,
      injection_order: 100,
      preamble: '',
      postamble: '',
      bb_icon: '',
      bb_model_filter: { families: ['claude'], models: [] },
    });

    const geminiCtx = {
      activeModelMeta: { modelId: 'gemini-4-argon', modelName: 'Gemini 4 Argon' },
    };
    const treeOnGemini = buildPromptTree(ordered, geminiCtx);
    const tokensOnGemini = computeTotalEnabledTreeTokens(treeOnGemini, geminiCtx);

    const claudeGroupNode = treeOnGemini.find((n) => n.type === 'group');
    const geminiPromptNode = treeOnGemini.find((n) => n.id === 'gemini_prompt');
    assert.equal(geminiPromptNode.isModelFilteredOut, false);
    assert.equal(claudeGroupNode.isModelFilteredOut, true);
    assert.equal(
      tokensOnGemini,
      treeOnGemini[0].tokens + geminiPromptNode.tokens,
    );
  });
});
