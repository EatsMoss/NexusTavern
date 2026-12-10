import { describe, it } from 'node:test';
import assert from 'node:assert/strict';
import { createInlineThinkSplitter, isSyntheticThinkPrefill } from '../server/services/llmReasoningParser.js';
import { stripReasoningFromHistoryText } from '../server/services/macroResolver.js';
import { extractThinkingAndCleanBody, applyTextFormattingRules } from '../src/core/messages/messageDecorator.js';
import { stripReasoningBlocksForTokens } from '../src/core/presets/tokenEstimator.js';
import { cleanChatPreview } from '../src/core/chats/timelineForest.js';
import { cleanChatPreviewSnippet } from '../src/core/cards/cardsApi.js';
import { resolveCharacterRowSnippet } from '../src/ui/molecules/CharacterCardRow/characterCardRowUtils.js';

const tags = ['think', 'thinking', 'reasoning', 'Thinking_Block', 'thinking_block', 'THINKING_BLOCK'];

function splitChunks(chunks) {
  let reasoning = '';
  let text = '';
  const splitter = createInlineThinkSplitter({
    onReasoning: (delta) => { reasoning += delta; },
    onText: (delta) => { text += delta; },
  });
  for (const chunk of chunks) splitter.push(chunk);
  splitter.finish();
  return { reasoning, text };
}

describe('Thinking_Block compatibility with inline reasoning tags', () => {
  it('separates reasoning and body at every network chunk boundary', () => {
    for (const tag of tags) {
      const raw = ` \n<${tag}>Analysis only.</${tag}>Answer.`;
      for (let split = 0; split <= raw.length; split += 1) {
        assert.deepEqual(splitChunks([raw.slice(0, split), raw.slice(split)]),
          { reasoning: 'Analysis only.', text: 'Answer.' }, `${tag}: split ${split}`);
      }
      assert.deepEqual(splitChunks([...raw]), { reasoning: 'Analysis only.', text: 'Answer.' });
    }
  });

  it('flushes unfinished reasoning without moving it into the answer', () => {
    for (const tag of tags) {
      assert.deepEqual(splitChunks([...`<${tag}>Unfinished analysis`]),
        { reasoning: 'Unfinished analysis', text: '' });
    }
  });

  it('preserves ordinary text and incomplete or unrelated opening tags', () => {
    for (const raw of ['Answer.', '<Thinking_Blo', '<Thinking_Block_extra>Story.</Thinking_Block_extra>']) {
      assert.deepEqual(splitChunks([...raw]), { reasoning: '', text: raw });
    }
  });

  it('extracts completed blocks and deduplicates explicit reasoning metadata', () => {
    for (const tag of tags) {
      const raw = `<${tag}>Analysis only.</${tag}>\nAnswer.`;
      assert.deepEqual(extractThinkingAndCleanBody(raw, 'Analysis only.'),
        { reasoningText: 'Analysis only.', cleanBody: 'Answer.' });
      assert.deepEqual(extractThinkingAndCleanBody(raw, 'Provider reasoning.'),
        { reasoningText: 'Provider reasoning.\n\nAnalysis only.', cleanBody: 'Answer.' });
    }
    assert.deepEqual(extractThinkingAndCleanBody(
      '<think>First.</think><Thinking_Block>Second.</Thinking_Block>Answer.'),
    { reasoningText: 'First.\n\nSecond.', cleanBody: 'Answer.' });
  });

  it('extracts an open block only while the message is streaming', () => {
    for (const tag of tags) {
      const raw = `Answer.\n<${tag}>Partial analysis`;
      assert.deepEqual(extractThinkingAndCleanBody(raw, '', { isStreaming: true }),
        { reasoningText: 'Partial analysis', cleanBody: 'Answer.' });
      assert.deepEqual(extractThinkingAndCleanBody(raw),
        { reasoningText: '', cleanBody: raw });
    }
  });

  it('protects reasoning content from automatic Markdown repair', () => {
    for (const tag of tags) {
      const raw = `<${tag}>An *unfinished thought</${tag}>\n\nAnswer.`;
      assert.equal(applyTextFormattingRules(raw), raw);
    }
  });

  it('excludes reasoning from history, token estimates, and card/chat previews', () => {
    for (const tag of tags) {
      const raw = `<${tag}>Hidden analysis.</${tag}>\nAnswer.`;
      for (const clean of [stripReasoningFromHistoryText, stripReasoningBlocksForTokens,
        cleanChatPreview, cleanChatPreviewSnippet]) {
        assert.equal(clean(raw), 'Answer.', `${tag}: ${clean.name}`);
      }
      assert.deepEqual(resolveCharacterRowSnippet({ chatsCount: 1, latestChatPreview: raw }),
        { text: 'Answer.', isIntro: false });
      assert.deepEqual(resolveCharacterRowSnippet({ first_mes: raw }),
        { text: 'Answer.', isIntro: true });
    }
  });

  it('recognizes empty prefills but never discards genuine reasoning or chat history', () => {
    for (const tag of tags) {
      const content = `<${tag}>\n\u2800</${tag}>`;
      assert.equal(isSyntheticThinkPrefill({ role: 'assistant', content }), true);
      assert.equal(isSyntheticThinkPrefill({ role: 'assistant', source: 'chatHistory', content }), false);
      assert.equal(isSyntheticThinkPrefill({ role: 'user', content }), false);
      assert.equal(isSyntheticThinkPrefill({ role: 'assistant', content: `<${tag}>Analysis.</${tag}>` }), false);
    }
  });
});