import test from 'node:test';
import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { stripThinkingBlocks, prepareMessageBodyEdit, extractThinkingAndCleanBody } from '../src/core/messages/messageDecorator.js';

const source = (path) => readFileSync(new URL(path, import.meta.url), 'utf8').replace(/\r\n/g, '\n');
const card = source('../src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx');

test('Edit Message hides every supported inline Think tag and preserves reasoning on save', () => {
  for (const tag of ['think', 'thinking', 'reasoning', 'Thinking_Block', 'THINK']) {
    const raw = `<${tag}>Original thoughts</${tag}>\n<story>Original reply</story>\n<recap>Original recap</recap>`;
    assert.equal(stripThinkingBlocks(raw), '\n<story>Original reply</story>\n<recap>Original recap</recap>');
    const edited = prepareMessageBodyEdit(raw, 'Provider thoughts', '<story>Edited reply</story>\n<recap>Original recap</recap>');
    assert.deepEqual(edited, {
      text: '<story>Edited reply</story>\n<recap>Original recap</recap>',
      reasoning: 'Provider thoughts\n\nOriginal thoughts',
    });
    assert.equal(extractThinkingAndCleanBody(edited.text, edited.reasoning).reasoningText, edited.reasoning);
  }
});

test('message body edits cannot replace Think by inserting inline reasoning tags', () => {
  assert.deepEqual(prepareMessageBodyEdit('Original reply', 'Keep this thought',
    '<think>Replace thought</think>Edited reply<reasoning>Another thought</reasoning>'), {
    text: 'Edited reply', reasoning: 'Keep this thought',
  });
  assert.deepEqual(prepareMessageBodyEdit('<think>Same</think>Reply', 'Same', ''), { text: '', reasoning: 'Same' });
  assert.equal(stripThinkingBlocks('<other>Keep markup</other>'), '<other>Keep markup</other>');
});

test('quick Think save changes only reasoning and migrates inline tags without changing story or recap', async () => {
  const start = card.indexOf('const handleQuickSaveThink = useCallback(');
  const end = card.indexOf('\n\n  const handleCancelEdit', start);
  assert.ok(start >= 0 && end > start);
  const calls = [];
  const context = { current: {
    message: { index: 3, text: '<think>Old</think><story>Reply</story><recap>Summary</recap>', reasoning: 'Old' },
    onSaveEdit: async (...args) => { calls.push(args); return true; },
  } };
  const create = new Function('latestSaveRecapCtxRef', 'stripThinkingBlocks', `
    const useCallback = (callback) => callback;
    ${card.slice(start, end)}
    return handleQuickSaveThink;
  `);
  const save = create(context, stripThinkingBlocks);
  assert.equal(await save('Edited thoughts'), true);
  assert.deepEqual(calls[0], [3, '<story>Reply</story><recap>Summary</recap>', false, 'Edited thoughts']);
  assert.equal(await save(''), true);
  assert.equal(calls[1][3], '', 'Empty Think must remove reasoning rather than restore old inline content');
  context.current.message.isStreaming = true;
  assert.equal(await save('Blocked'), false);
  assert.equal(calls.length, 2);
});

test('Think and Recap share the UI-kit editor while keeping raw Think separate from display transforms', () => {
  const decorator = source('../src/ui/molecules/MessageDecorator/MessageDecorator.jsx');
  const box = source('../src/ui/molecules/MessageRecapBox/MessageRecapBox.jsx');
  assert.match(decorator, /<MessageRecapBox[\s\S]*?label=\{finishedReasoningLabel\}/);
  assert.match(decorator, /'Reasoning and source reading finished\.' : 'Reasoning finished\.'/);
  assert.doesNotMatch(decorator, /[\u0400-\u04ff]/);
  assert.match(decorator, /recapText=\{reasoningText\}/);
  assert.match(decorator, /editorText=\{extractThinkingAndCleanBody\(text, reasoning\)\.reasoningText\}/);
  assert.match(decorator, /streamingLabel=\{webReadingHeading \|\| liveThinkingHeading/);
  assert.match(decorator, /metaLabel=\{reasoningMetaLabel\}/);
  assert.match(decorator, /onSaveRecap=\{reasoningText \? onSaveThink : undefined\}/);
  assert.doesNotMatch(decorator, /bb-reasoning-box/);
  assert.match(box, /Boolean\(onSaveRecap\) && !isStreaming/);
  assert.match(box, /savingRef\.current \|\| isStreaming/);
  assert.match(box, /if \(ok !== false\)/);
  assert.match(box, /setDraftRecap\(editorText\)/);
  assert.doesNotMatch(card, /draftReasoning|setDraftReasoning|Chain of Thought \/ Reasoning \(optional\)/);
  assert.match(card, /onSaveThink=\{onSaveEdit && !editingDisabled && !isStreaming/);
});

test('shared inline editor blocks duplicate saves and stays open when persistence fails', async () => {
  const box = source('../src/ui/molecules/MessageRecapBox/MessageRecapBox.jsx');
  const start = box.indexOf('const handleSaveEdit = async () => {');
  const end = box.indexOf('\n\n  const barTooltipContent', start);
  assert.ok(start >= 0 && end > start);
  let complete;
  let calls = 0;
  let editing = true;
  let saving = false;
  const savingRef = { current: false };
  const create = new Function('onSaveRecap', 'savingRef', 'setSaving', 'setIsEditing', 'isStreaming', `
    const draftRecap = 'Updated Think';
    ${box.slice(start, end)}
    return handleSaveEdit;
  `);
  const save = create(() => {
    calls++;
    return new Promise((resolve) => { complete = resolve; });
  }, savingRef, (value) => { saving = value; }, (value) => { editing = value; }, false);
  const pending = save();
  await save();
  assert.equal(calls, 1);
  assert.equal(saving, true);
  complete(false);
  await pending;
  assert.equal(editing, true);
  assert.equal(saving, false);
  assert.equal(savingRef.current, false);
  const retry = save();
  complete(true);
  await retry;
  assert.equal(editing, false);
  const streamingSave = create(() => { throw new Error('Streaming cannot be edited'); }, savingRef, () => {}, () => {}, true);
  await streamingSave();
});

test('Think heading motion belongs to the shared UI kit and restarts only when its label changes', () => {
  const box = source('../src/ui/molecules/MessageRecapBox/MessageRecapBox.jsx');
  const css = source('../src/ui/molecules/MessageRecapBox/MessageRecapBox.css');
  const decorator = source('../src/ui/molecules/MessageDecorator/MessageDecorator.jsx');
  const showcase = source('../src/ui/tokens/AtomsMoleculesShowcase.jsx');
  assert.match(box, /animateStreamingLabel = false/);
  assert.match(box, /isStreaming && animateStreamingLabel/);
  assert.match(box, /key=\{streamingLabel\} className="bb-recap-box__live-heading"/);
  assert.match(decorator, /animateStreamingLabel=\{Boolean\(reading\) \|\| isActivelyThinking\}/);
  assert.match(css, /animation: bb-recap-heading-enter var\(--md-sys-motion-duration-medium/);
  assert.match(css, /translate3d\(0, 5px, 0\)/);
  assert.match(css, /@media \(prefers-reduced-motion: reduce\)[\s\S]*?animation: none/);
  assert.match(showcase, /streamingLabel="Interpreting the scene"\s+animateStreamingLabel/);
});