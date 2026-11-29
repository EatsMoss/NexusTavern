import test from 'node:test';
import assert from 'node:assert/strict';
import {
  matchesPromptInjectionTrigger,
  resolveEffectiveOrderedPrompts,
} from '../src/core/presets/promptCompilationRules.js';
import {
  buildPromptTree,
  flattenPromptTree,
} from '../src/ui/organisms/PromptManager/promptGroupsModel.js';
import { compileChatPrompt } from '../server/services/promptCompiler.js';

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
    const compiled = compileChatPrompt({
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
    });

    const personaBlock = compiled.messages.find((m) => m.source === 'personaDescription');
    const charBlock = compiled.messages.find((m) => m.source === 'charDescription');
    assert.ok(personaBlock, 'Expected personaDescription block in compiled prompt');
    assert.ok(personaBlock.content.length > 0);
    assert.equal(personaBlock.role, 'user');
    assert.ok(charBlock);
    assert.equal(charBlock.role, 'user');
  });
});
