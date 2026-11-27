import test from 'node:test';
import assert from 'node:assert/strict';
import {
  DEFAULT_TITLE_GEN_PROMPT,
  normalizeTitleGenConfig,
  buildTitleGenMessages,
  sanitizeGeneratedTitle,
} from '../src/core/titleGen/titleGenEngine.js';
import { createInlineThinkSplitter } from '../server/services/llmReasoningParser.js';
import { readUpstreamSseBody } from '../server/services/llmProviderAdapters.js';

test('titleGenEngine — config normalization, macro compilation & title sanitization', async (t) => {
  await t.test('normalizes defaults and clamps contextMessages cleanly', () => {
    const def = normalizeTitleGenConfig(null);
    assert.equal(def.enabled, true);
    assert.equal(def.useCustomModel, false);
    assert.equal(def.contextMessages, 12);
    assert.equal(def.prompt, DEFAULT_TITLE_GEN_PROMPT);

    const clamped = normalizeTitleGenConfig({
      enabled: false,
      useCustomModel: true,
      customConnectionId: 'openrouter',
      customModelId: 'google/gemini-2.5-flash',
      contextMessages: 999,
      prompt: 'Custom {{char}} prompt',
    });
    assert.equal(clamped.enabled, false);
    assert.equal(clamped.useCustomModel, true);
    assert.equal(clamped.contextMessages, 30);
    assert.equal(clamped.prompt, 'Custom {{char}} prompt');
  });

  await t.test('strips <think>/<recap> blocks from context and injects regeneration instruction', () => {
    const msgs = buildTitleGenMessages({
      config: { contextMessages: 4 },
      kind: 'timeline',
      charName: 'Elowen',
      userName: 'Aki',
      previousTitle: 'Whispers in the Rain',
      messages: [
        {
          name: 'Elowen',
          is_user: false,
          mes: '<think>planning scene</think><recap>old recap</recap>Welcome to the starlit tower.',
        },
        {
          name: 'Aki',
          is_user: true,
          mes: 'I brought the ancient astrolabe.',
        },
      ],
    });
    assert.equal(msgs.length, 2);
    assert.ok(!msgs[1].content.includes('planning scene'));
    assert.ok(!msgs[1].content.includes('old recap'));
    assert.ok(msgs[1].content.includes('Welcome to the starlit tower.'));
    assert.ok(msgs[1].content.includes('Whispers in the Rain'));
  });

  await t.test('sanitizes quotes, prefixes, thinking tags, and trailing periods from model output', () => {
    assert.equal(
      sanitizeGeneratedTitle('<think>Let me think...</think>\nTitle: "The Starlit Astrolabe."'),
      'The Starlit Astrolabe',
    );
    assert.equal(
      sanitizeGeneratedTitle('«Тени над обсерваторией»\nExtra explanation'),
      'Тени над обсерваторией',
    );
  });

  await t.test('streams and finishes createInlineThinkSplitter cleanly across short title chunks', async () => {
    let bodyAcc = '';
    const inlineSplitter = createInlineThinkSplitter({
      onReasoning: () => {},
      onText: (chunk) => {
        bodyAcc += chunk;
      },
    });

    // Short 4-char title that stays in `init` buffer if < 7 chars ("<think>") until `.finish()` is called
    const fakeRes = {
      headers: new Headers({ 'content-type': 'application/json' }),
      async json() {
        return {
          choices: [{ message: { content: 'Dawn' } }],
        };
      },
    };

    await readUpstreamSseBody({
      res: fakeRes,
      protocol: 'openai',
      signal: null,
      emitReasoning: () => {},
      inlineSplitter,
    });
    inlineSplitter.finish();

    assert.equal(sanitizeGeneratedTitle(bodyAcc), 'Dawn');
  });
});
