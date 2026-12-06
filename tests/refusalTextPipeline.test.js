import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { inspectRefusalTextAfterRegex } from '../src/core/refusal/refusalTextPipeline.js';
import { normalizeRegexScript, REGEX_PLACEMENT, SUBSTITUTE_FIND_REGEX } from '../src/core/regex/regexEngine.js';
import { createInlineThinkSplitter } from '../server/services/llmReasoningParser.js';

const config = { enabled: true, bannedPhrases: ['Я не'], delayMs: 0 };
const rawRefusal = 'Я\u2800не могу выполнить запрос.';
const spacesRule = normalizeRegexScript({
  findRegex: '/\u2800/g',
  replaceString: ' ',
  placement: [REGEX_PLACEMENT.AI_OUTPUT],
  markdownOnly: true,
});

describe('Refusal Catcher after live output Regex', () => {
  it('detects braille-separated refusals after visual and permanent rules', () => {
    for (const markdownOnly of [true, false]) {
      const result = inspectRefusalTextAfterRegex(rawRefusal, config, [
        { ...spacesRule, markdownOnly },
      ]);
      assert.equal(result.match?.matchedPhrase, 'Я не');
      assert.equal(result.text, 'Я не могу выполнить запрос.');
    }
    assert.equal(rawRefusal, 'Я\u2800не могу выполнить запрос.');
  });

  it('respects disabled, prompt-only, placement, and depth restrictions', () => {
    for (const patch of [
      { disabled: true },
      { markdownOnly: false, promptOnly: true },
      { placement: [REGEX_PLACEMENT.USER_INPUT] },
      { minDepth: 1 },
    ]) {
      assert.equal(inspectRefusalTextAfterRegex(rawRefusal, config, [
        { ...spacesRule, ...patch },
      ]).match, null);
    }
    assert.equal(inspectRefusalTextAfterRegex(rawRefusal, config).match, null);
    assert.equal(inspectRefusalTextAfterRegex(rawRefusal, { ...config, enabled: false }, [spacesRule]).match, null);
  });

  it('reprocesses the accumulated response across every chunk boundary after reasoning', () => {
    const raw = `<think>Analysis only.</think>${rawRefusal}`;
    for (let split = 0; split <= raw.length; split += 1) {
      let accumulated = '';
      let match = null;
      const splitter = createInlineThinkSplitter({
        onReasoning: () => {},
        onText: (delta) => {
          accumulated += delta;
          match ||= inspectRefusalTextAfterRegex(accumulated, config, [spacesRule]).match;
        },
      });
      splitter.push(raw.slice(0, split));
      splitter.push(raw.slice(split));
      splitter.finish();
      assert.equal(match?.matchedPhrase, 'Я не', `Split at ${split}`);
    }
  });

  it('keeps detecting after the hold interval and for a large first chunk', () => {
    assert.equal(inspectRefusalTextAfterRegex('Я\u2800', config, [spacesRule]).match, null);
    assert.equal(inspectRefusalTextAfterRegex(rawRefusal, config, [spacesRule]).match?.matchedPhrase, 'Я не');
    assert.equal(inspectRefusalTextAfterRegex(rawRefusal + ' Safe text.'.repeat(100), config, [spacesRule]).match?.matchedPhrase, 'Я не');
  });

  it('uses rule order, macros, and the transformed RP prefix', () => {
    const removePrefix = normalizeRegexScript({
      findRegex: '/^\\*{{char}}: /',
      substituteRegex: SUBSTITUTE_FIND_REGEX.ESCAPED,
      replaceString: '',
      placement: [REGEX_PLACEMENT.AI_OUTPUT],
      markdownOnly: true,
    });
    const result = inspectRefusalTextAfterRegex(`*Aria: ${rawRefusal}`, config,
      [removePrefix, spacesRule], { charName: 'Aria', userName: 'User' });
    assert.equal(result.rpBypass, false);
    assert.equal(result.match?.matchedPhrase, 'Я не');
    const rp = inspectRefusalTextAfterRegex(`"${rawRefusal}"`, config, [spacesRule]);
    assert.equal(rp.rpBypass, true);
    assert.equal(rp.match, null);
  });
});