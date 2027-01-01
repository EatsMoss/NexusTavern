import { patchGlobalGenerationSettings } from '../server/services/generationSettingsStore.js';
import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import {
  matchesPromptInjectionTrigger,
  resolveEffectiveOrderedPrompts,
  resolveEffectiveUseSysprompt,
} from '../src/core/presets/promptCompilationRules.js';
import {
  buildPromptTree,
  flattenPromptTree,
} from '../src/core/presets/promptGroupsModel.js';
import {
  compileChatPrompt,
  applyPromptPostProcessing,
} from '../server/services/promptCompiler.js';
import {
  buildOpenAiPayload,
  buildAnthropicPayload,
  buildGeminiPayload,
  calculateGeminiThinkingConfig,
} from '../server/services/llmProviderAdapters.js';
import { resolveModelCapabilities } from '../server/services/modelCapabilities.js';

test('promptCompilationRules & personaDescription compilation', async (t) => {
  await t.test('propagates XML group role and @Depth onto nested markers', () => {
    const rawOrdered = [
      {
        identifier: 'grp_open_scen',
        name: '▼ [grp_0002] <scenario>',
        role: 'user',
        content: '# SCENARIO\n<scenario>',
        marker: false,
        injection_position: 1,
        injection_depth: 3,
        injection_order: 120,
        enabled: true,
      },
      {
        identifier: 'grp_open_user',
        name: '▽ [grp_0003] <{{user}}>',
        role: 'system',
        content: '<{{user}}>',
        marker: false,
        enabled: true,
      },
      {
        identifier: 'personaDescription',
        name: 'Player Persona',
        role: 'system',
        marker: true,
        enabled: true,
      },
      {
        identifier: 'grp_close_user',
        name: '[△ grp_0003] </{{user}}>',
        role: 'system',
        content: '</{{user}}>',
        marker: false,
        enabled: true,
      },
      {
        identifier: 'charDescription',
        name: 'Character Card',
        role: 'system',
        marker: true,
        enabled: true,
      },
      {
        identifier: 'grp_close_scen',
        name: '[▲ grp_0002] </scenario>',
        role: 'user',
        content: '</scenario>',
        marker: false,
        enabled: true,
      },
    ];

    const flattened = flattenPromptTree(buildPromptTree(rawOrdered));
    const personaItem = flattened.find((p) => p.identifier === 'personaDescription');
    const charItem = flattened.find((p) => p.identifier === 'charDescription');
    assert.equal(personaItem.role, 'user');
    assert.equal(personaItem.injection_position, 1);
    assert.equal(personaItem.injection_depth, 3);
    assert.equal(personaItem.injection_order, 120);
    assert.equal(charItem.role, 'user');

    const effective = resolveEffectiveOrderedPrompts(rawOrdered, { generationType: 'normal' });
    assert.equal(effective.length, 6);
    for (const item of effective) {
      assert.equal(item.role, 'user');
      assert.equal(item.injection_position, 1);
      assert.equal(item.injection_depth, 3);
      assert.equal(item.injection_order, 120);
    }
  });

  await t.test('skips stray enabled children inside disabled XML groups & respects injection_trigger', () => {
    const rawOrdered = [
      {
        identifier: 'disabled_open',
        name: '▼ [grp_0001] <unused>',
        role: 'system',
        content: '<unused>',
        enabled: false,
      },
      {
        identifier: 'leaked_child',
        name: 'Stray Enabled Child',
        role: 'system',
        content: 'SHOULD NOT LEAK',
        enabled: true,
      },
      {
        identifier: 'disabled_close',
        name: '[▲ grp_0001] </unused>',
        role: 'system',
        content: '</unused>',
        enabled: false,
      },
      {
        identifier: 'swipe_only',
        name: 'Swipe Only Prompt',
        role: 'user',
        content: 'Regenerate variant',
        injection_trigger: ['regenerate'],
        enabled: true,
      },
      {
        identifier: 'chatHistory',
        name: 'Chat History',
        marker: true,
        enabled: true,
      },
    ];

    assert.deepEqual(
      resolveEffectiveOrderedPrompts(rawOrdered, { generationType: 'normal' }).map((p) => p.identifier),
      ['chatHistory'],
    );
    assert.deepEqual(
      resolveEffectiveOrderedPrompts(rawOrdered, { generationType: 'swipe' }).map((p) => p.identifier),
      ['swipe_only', 'chatHistory'],
    );
    assert.equal(matchesPromptInjectionTrigger(['normal', 'swipe'], 'reply'), true);
    assert.equal(matchesPromptInjectionTrigger(['continue'], 'normal'), false);
  });

  await t.test('compiles active player personaDescription with inherited XML group role', () => {
    const input = {
      cardOverride: {
        name: 'TestHeroine',
        description: 'A knight of the silver order.',
        first_mes: 'Greetings, traveler.',
      },
      presetOverride: {
        data: { squash_system_messages: true },
        orderedPrompts: [
          {
            identifier: 'scen_open',
            name: '▼ [grp_0001] <scenario>',
            role: 'user',
            content: '<scenario>',
            marker: false,
            enabled: true,
          },
          {
            identifier: 'personaDescription',
            name: 'Player Persona',
            role: 'user',
            marker: true,
            enabled: true,
          },
          {
            identifier: 'charDescription',
            name: 'Char Description',
            role: 'user',
            marker: true,
            enabled: true,
          },
          {
            identifier: 'scen_close',
            name: '[▲ grp_0001] </scenario>',
            role: 'user',
            content: '</scenario>',
            marker: false,
            enabled: true,
          },
          {
            identifier: 'chatHistory',
            name: 'Chat History',
            marker: true,
            enabled: true,
          },
        ],
      },
    };
    const rootDir = fileURLToPath(new URL('../', import.meta.url));
    const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-prompt-persona-'));
    try {
      // Isolate filesystem-backed services without reading or changing user data.
      fs.cpSync(path.join(rootDir, 'server'), path.join(workspace, 'server'), { recursive: true });
      fs.cpSync(path.join(rootDir, 'src', 'core'), path.join(workspace, 'src', 'core'), {
        recursive: true,
      });
      fs.writeFileSync(path.join(workspace, 'package.json'), '{"type":"module"}');
      fs.symlinkSync(path.join(rootDir, 'node_modules'), path.join(workspace, 'node_modules'), 'junction');

      const output = execFileSync(process.execPath, ['--input-type=module', '-e', `
        import assert from 'node:assert/strict';
        import fs from 'node:fs';
        import path from 'node:path';
        import { compileChatPrompt } from './server/services/promptCompiler.js';
        import { SETTINGS_FILE_PATH } from './server/services/cardStore.js';

        const avatar = 'test-player.png';
        const description = 'A cartographer searching for the lost silver city.';
        const settings = {
          user_avatar: avatar,
          power_user: {
            personas: { [avatar]: 'Test Player' },
            persona_descriptions: { [avatar]: { description, role: 'system' } },
          },
        };
        fs.mkdirSync(path.dirname(SETTINGS_FILE_PATH), { recursive: true });
        fs.writeFileSync(SETTINGS_FILE_PATH, JSON.stringify(settings));
        const input = ${JSON.stringify(input)};
        const compiled = compileChatPrompt(input);
        const personaBlock = compiled.messages.find(m => m.source === 'personaDescription');
        const charBlock = compiled.messages.find(m => m.source === 'charDescription');
        assert.ok(personaBlock, 'Expected personaDescription block in compiled prompt');
        assert.equal(personaBlock.content, description);
        assert.equal(personaBlock.role, 'user');
        assert.ok(charBlock);
        assert.equal(charBlock.role, 'user');

        settings.power_user.persona_descriptions[avatar].description = '';
        fs.writeFileSync(SETTINGS_FILE_PATH, JSON.stringify(settings));
        const empty = compileChatPrompt(input);
        assert.equal(empty.messages.some(m => m.source === 'personaDescription'), false);
        assert.ok(empty.messages.some(m => m.source === 'charDescription'));
        console.log('Isolated persona compilation checks passed');
      `], { cwd: workspace, encoding: 'utf8', timeout: 30000 });
      assert.match(output, /Isolated persona compilation checks passed/);
    } finally {
      fs.rmSync(workspace, { recursive: true, force: true });
    }
  });

  await t.test('resolves native API system prompts per protocol without claude_use_sysprompt leaking to Gemini/OpenAI', async () => {
    await patchGlobalGenerationSettings({ claude_use_sysprompt: false, use_makersuite_sysprompt: true, squash_system_messages: false, new_chat_prompt: '[Start]' });
    const legacyStPresetData = {
      claude_use_sysprompt: false,
      use_makersuite_sysprompt: true,
    };
    assert.equal(resolveEffectiveUseSysprompt(legacyStPresetData, { protocol: 'anthropic' }), false);
    assert.equal(resolveEffectiveUseSysprompt(legacyStPresetData, { protocol: 'gemini' }), true);
    assert.equal(resolveEffectiveUseSysprompt(legacyStPresetData, { protocol: 'openai' }), true);

    const compiledGemini = compileChatPrompt({
      cardOverride: {
        name: 'Elowen',
        description: 'Silver knight.',
        first_mes: 'Hail, traveler.',
      },
      targetModel: {
        protocol: 'gemini',
        upstreamModelId: 'gemini-2.5-pro',
      },
      presetOverride: {
        data: {
          ...legacyStPresetData,
          squash_system_messages: false,
          new_chat_prompt: '[Start]',
        },
        orderedPrompts: [
          {
            identifier: 'main',
            name: 'Main',
            role: 'system',
            content: 'Follow RP rules.',
            enabled: true,
          },
          {
            identifier: 'charDescription',
            name: 'Char',
            role: 'system',
            marker: true,
            enabled: true,
          },
          {
            identifier: 'chatHistory',
            name: 'Chat History',
            marker: true,
            enabled: true,
          },
        ],
      },
    });

    assert.equal(compiledGemini.samplers.use_sysprompt, true);
    const geminiCaps = resolveModelCapabilities({ modelId: 'gemini-2.5-pro', protocol: 'gemini' });
    const geminiBody = buildGeminiPayload(
      { protocol: 'gemini', upstreamModelId: 'gemini-2.5-pro' },
      compiledGemini,
      geminiCaps,
      false,
    );
    assert.ok(geminiBody.systemInstruction?.parts?.length >= 2);
    const sysText = geminiBody.systemInstruction.parts.map((p) => p.text).join('\n');
    assert.match(sysText, /Follow RP rules\./);
    assert.doesNotMatch(sysText, /\[Start\]/);
    assert.equal(geminiBody.contents[0].role, 'user');
    assert.match(geminiBody.contents[0].parts[0].text, /\[Start\]/);

    // Verify strict post-processing with squash_system_messages=false preserves all leading system blocks
    const strictMerged = applyPromptPostProcessing(
      [
        { role: 'system', content: 'Rule 1', source: 'main' },
        { role: 'system', content: 'Char info', source: 'charDescription' },
        { role: 'system', content: '[Start]', source: 'newChatPrompt' },
        { role: 'user', content: 'Hi', source: 'chatHistory' },
        { role: 'system', content: 'Post-history nudge', source: 'jailbreak' },
      ],
      'strict',
    );
    assert.equal(strictMerged[0].role, 'system');
    assert.match(strictMerged[0].content, /Rule 1/);
    assert.match(strictMerged[0].content, /Char info/);
    assert.equal(strictMerged[1].role, 'user');
    assert.match(strictMerged[1].content, /\[Start\]/);

    // Verify Anthropic native top-level `system` excludes `[Start]` and `dialogueExamples`
    const anthCaps = resolveModelCapabilities({ modelId: 'claude-sonnet-4-5', protocol: 'anthropic' });
    const anthBody = buildAnthropicPayload(
      { protocol: 'anthropic', upstreamModelId: 'claude-sonnet-4-5' },
      {
        charName: 'Elowen',
        messages: [
          { role: 'system', content: 'System guide', source: 'main' },
          { role: 'system', content: 'Example', name: 'example_assistant', source: 'dialogueExamples' },
          { role: 'system', content: '[Start]', source: 'newChatPrompt' },
          { role: 'user', content: 'Hello!', source: 'chatHistory' },
        ],
        samplers: { max_tokens: 512, temperature: 1, use_sysprompt: true },
      },
      anthCaps,
      false,
    );
    assert.equal(anthBody.system, 'System guide');
    assert.equal(anthBody.messages[0].role, 'assistant');
    assert.equal(anthBody.messages[0].content, 'Example');
    assert.equal(anthBody.messages[1].role, 'user');
    assert.match(anthBody.messages[1].content, /\[Start\]/);

    // Verify OpenAI payload preserves compiled message roles 1:1 without hidden strictAlternation rewrites
    const claudeOaiCaps = resolveModelCapabilities({ modelId: 'claude-sonnet-4-5', protocol: 'openai' });
    const claudeOaiBody = buildOpenAiPayload(
      { protocol: 'openai', upstreamModelId: 'claude-sonnet-4-5' },
      {
        charName: 'Elowen',
        messages: [
          { role: 'system', content: 'System guide', source: 'main' },
          { role: 'system', content: '[Start]', source: 'newChatPrompt' },
          { role: 'user', content: 'Hello!', source: 'chatHistory' },
        ],
        samplers: { max_tokens: 512, temperature: 1, use_sysprompt: true },
      },
      claudeOaiCaps,
      false,
    );
    assert.equal(claudeOaiBody.messages[0].role, 'system');
    assert.equal(claudeOaiBody.messages[0].content, 'System guide');
    assert.equal(claudeOaiBody.messages[1].role, 'system');
    assert.match(claudeOaiBody.messages[1].content, /\[Start\]/);
    assert.equal(claudeOaiBody.messages[2].role, 'user');
    assert.equal(claudeOaiBody.messages[2].content, 'Hello!');
  });

  await t.test('disables reasoning / thinking across OpenAI, OpenRouter, Anthropic & Gemini when show_thoughts is false', () => {
    // 1. OpenRouter (OpenAI protocol): sends reasoning_effort: 'none' (and 'low' for Gemini Pro) even when effort is 'high'
    const orTarget = {
      protocol: 'openai',
      routeId: 'openrouter',
      endpointUrl: 'https://openrouter.ai/api/v1/chat/completions',
      upstreamModelId: 'deepseek/deepseek-r1',
    };
    const orCaps = resolveModelCapabilities({
      modelId: 'deepseek/deepseek-r1',
      protocol: 'openai',
      routeId: 'openrouter',
    });
    const orBody = buildOpenAiPayload(
      orTarget,
      {
        charName: 'Elowen',
        messages: [{ role: 'user', content: 'Hi' }],
        samplers: { max_tokens: 1024, temperature: 1, reasoning_effort: 'high', show_thoughts: false },
      },
      orCaps,
      false,
    );
    assert.equal(orBody.reasoning_effort, 'none');

    // 2. GPT-5 (OpenAI protocol): clamps to 'minimal' when show_thoughts is false
    const gpt5Target = {
      protocol: 'openai',
      routeId: 'openai',
      endpointUrl: 'https://api.openai.com/v1/chat/completions',
      upstreamModelId: 'gpt-5.2',
    };
    const gpt5Caps = resolveModelCapabilities({ modelId: 'gpt-5.2', protocol: 'openai' });
    const gpt5Body = buildOpenAiPayload(
      gpt5Target,
      {
        charName: 'Elowen',
        messages: [{ role: 'user', content: 'Hi' }],
        samplers: { max_tokens: 1024, temperature: 1, reasoning_effort: 'high', show_thoughts: false },
      },
      gpt5Caps,
      false,
    );
    assert.equal(gpt5Body.reasoning_effort, 'minimal');

    // 3. Anthropic (Claude 4.5+): omits `thinking` & `output_config` effort when show_thoughts is false
    const anthCaps = resolveModelCapabilities({ modelId: 'claude-sonnet-4-5', protocol: 'anthropic' });
    const anthBody = buildAnthropicPayload(
      { protocol: 'anthropic', upstreamModelId: 'claude-sonnet-4-5' },
      {
        charName: 'Elowen',
        messages: [{ role: 'user', content: 'Hi' }],
        samplers: { max_tokens: 4096, temperature: 1, reasoning_effort: 'high', show_thoughts: false },
      },
      anthCaps,
      false,
    );
    assert.equal(anthBody.thinking, undefined);
    assert.equal(anthBody.temperature, 1);

    // 4. Gemini 2.5 Flash & Pro + Gemini 3: disables thinkingBudget (0 for Flash, 128 for Pro) and sets includeThoughts: false
    const gemFlashCaps = resolveModelCapabilities({ modelId: 'gemini-2.5-flash', protocol: 'gemini' });
    const gemFlashBody = buildGeminiPayload(
      { protocol: 'gemini', upstreamModelId: 'gemini-2.5-flash', supportsReasoning: false },
      {
        charName: 'Elowen',
        messages: [{ role: 'user', content: 'Hi' }],
        samplers: { max_tokens: 2048, temperature: 1, reasoning_effort: 'auto', show_thoughts: false },
      },
      gemFlashCaps,
      false,
    );
    assert.deepEqual(gemFlashBody.generationConfig.thinkingConfig, {
      includeThoughts: false,
      thinkingBudget: 0,
    });

    const gemProCaps = resolveModelCapabilities({ modelId: 'gemini-2.5-pro', protocol: 'gemini' });
    const gemProBody = buildGeminiPayload(
      { protocol: 'gemini', upstreamModelId: 'gemini-2.5-pro', supportsReasoning: true },
      {
        charName: 'Elowen',
        messages: [{ role: 'user', content: 'Hi' }],
        samplers: { max_tokens: 2048, temperature: 1, reasoning_effort: 'high', show_thoughts: false },
      },
      gemProCaps,
      false,
    );
    assert.deepEqual(gemProBody.generationConfig.thinkingConfig, {
      includeThoughts: false,
      thinkingBudget: 0,
    });

    // 5. "On (Hide Thoughts)" mode (`show_thoughts: true, reasoning_hidden: true`):
    // keeps active thinking budget/effort while setting `includeThoughts: false`
    const gemHiddenBody = buildGeminiPayload(
      { protocol: 'gemini', upstreamModelId: 'gemini-4-argon', supportsReasoning: true },
      {
        charName: 'Elowen',
        messages: [{ role: 'user', content: 'Hi' }],
        samplers: {
          max_tokens: 4000,
          temperature: 1,
          reasoning_effort: 'high',
          show_thoughts: true,
          reasoning_hidden: true,
        },
      },
      resolveModelCapabilities({ modelId: 'gemini-4-argon', protocol: 'gemini' }),
      false,
    );
    assert.deepEqual(gemHiddenBody.generationConfig.thinkingConfig, {
      includeThoughts: false,
      thinkingLevel: 'HIGH',
    });

    // 6. Gemini 4 models map effort to thinkingLevel 1:1 without silent fallbacks and preserve trailing space on assistant prefill turns
    assert.deepEqual(calculateGeminiThinkingConfig(30000, 'medium', 'gemini-4-argon', true, true), {
      includeThoughts: true,
      thinkingLevel: 'MEDIUM',
    });
    assert.deepEqual(calculateGeminiThinkingConfig(30000, 'auto', 'gemini-4-argon', false, false), {
      includeThoughts: false,
      thinkingLevel: 'MINIMAL',
    });

    const gemPrefillBody = buildGeminiPayload(
      { protocol: 'gemini', upstreamModelId: 'gemini-4-argon', supportsReasoning: true },
      {
        charName: 'Elowen',
        messages: [
          { role: 'user', content: 'Привет' },
          { role: 'assistant', content: 'Она ' },
        ],
        samplers: {
          max_tokens: 4000,
          temperature: 1,
          reasoning_effort: 'medium',
          show_thoughts: true,
        },
      },
      resolveModelCapabilities({ modelId: 'gemini-4-argon', protocol: 'gemini' }),
      false,
    );
    assert.equal(
      gemPrefillBody.contents[gemPrefillBody.contents.length - 1].parts[0].text,
      'Она ',
    );
  });
});
