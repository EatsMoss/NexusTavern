import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import { createComfyAutosave } from '../src/core/comfyui/autosave.js';

test('image prompt blur flushes the latest debounced value immediately', async () => {
  const writes = [];
  const statuses = [];
  const queue = createComfyAutosave(async ({ value }) => { writes.push(value); }, (status) => statuses.push(status), 350);
  queue.enqueue({ value: 'First' });
  queue.enqueue({ value: 'Latest' });
  assert.deepEqual(writes, []);
  await queue.flush();
  assert.deepEqual(writes, ['Latest']);
  assert.equal(statuses.at(-1), 'All changes saved');
  queue.stop();
});

test('typing during prompt save keeps writes ordered and preserves exact whitespace', async () => {
  const writes = [];
  let release;
  const queue = createComfyAutosave(async ({ value }) => {
    writes.push(value);
    if (value === 'First') await new Promise((resolve) => { release = resolve; });
  }, () => {}, 350);
  queue.enqueue({ value: 'First' });
  const saved = queue.flush();
  queue.enqueue({ value: 'Intermediate' });
  queue.enqueue({ value: '  Latest\n' });
  assert.deepEqual(writes, ['First']);
  release();
  await saved;
  assert.deepEqual(writes, ['First', '  Latest\n']);
  queue.stop();
});

test('failed prompt autosave reports failure and can retry the same draft', async () => {
  const statuses = [];
  let fail = true;
  const queue = createComfyAutosave(async () => {
    if (fail) throw new Error('Save failed');
  }, (status) => statuses.push(status), 350);
  queue.enqueue({ value: 'Draft' });
  await queue.flush();
  assert.equal(statuses.at(-1), 'Not saved: Save failed');
  fail = false;
  queue.enqueue({ value: 'Draft' });
  await queue.flush();
  assert.equal(statuses.at(-1), 'All changes saved');
  queue.stop();
});

test('image prompt uses an immediate UI kit textarea without a separate edit/save mode', async () => {
  const read = (relative) => fs.readFile(new URL(`../${relative}`, import.meta.url), 'utf8');
  const [prompt, recap] = await Promise.all([
    read('src/ui/molecules/ImagePromptBox/ImagePromptBox.jsx'),
    read('src/ui/molecules/MessageRecapBox/MessageRecapBox.jsx'),
  ]);
  assert.match(prompt, /<Textarea/);
  assert.match(prompt, /onBlur=\{handleBlur\}/);
  assert.match(prompt, /readOnly=\{!canEdit\}/);
  assert.match(prompt, /validateComfyFinalPrompts/);
  assert.doesNotMatch(prompt, /hint=|role="status"|aria-live=|Saving changes|All changes saved/);
  assert.match(prompt, /status=\{saveFailed \? 'invalid' : ''\}/);
  assert.match(prompt, /draftRef.current === savedRef.current/);
  assert.doesNotMatch(prompt, /onSaveRecap=|editLabel=|saveLabel=|<Button|isEditing/);
  assert.match(recap, /children != null \? children : isEditing/);
});

test('image prompt expansion belongs to the message card and editor identity remains stable across variants', async () => {
  const read = (relative) => fs.readFile(new URL(`../${relative}`, import.meta.url), 'utf8');
  const [card, prompt, recap] = await Promise.all([
    read('src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx'),
    read('src/ui/molecules/ImagePromptBox/ImagePromptBox.jsx'),
    read('src/ui/molecules/MessageRecapBox/MessageRecapBox.jsx'),
  ]);
  assert.match(card, /const \[imagePromptOpen, setImagePromptOpen\] = useState\(false\)/);
  assert.equal((card.match(/open=\{imagePromptOpen\} onOpenChange=\{setImagePromptOpen\}/g) || []).length, 2);
  assert.match(card, /<ImagePromptBox key=\{message.image.messageId\}/);
  assert.match(card, /<ImagePromptBox key=\{message.plugin.messageId\}/);
  assert.doesNotMatch(card, /<ImagePromptBox key=\{[^}]*variantId/);
  assert.match(prompt, /variantChanged && wasGeneratingRef.current && draftRef.current !== savedRef.current/);
  assert.match(prompt, /if \(activeVariantRef.current === savedVariantId\) savedRef.current = value/);
  assert.match(prompt, /open=\{open\}/);
  assert.match(prompt, /onOpenChange=\{onOpenChange\}/);
  assert.match(recap, /const isOpen = open \?\? internalOpen/);
  assert.match(recap, /if \(open === undefined\) setInternalOpen\(nextOpen\)/);
  assert.match(recap, /onOpenChange\?\.\(nextOpen\)/);
  assert.match(recap, /setIsOpen\(!isOpen\)/);
});

test('image actions preserve reading position and resized prompt height across variant remounts', async () => {
  const read = (relative) => fs.readFile(new URL(`../${relative}`, import.meta.url), 'utf8');
  const [card, prompt, viewport] = await Promise.all([
    read('src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx'),
    read('src/ui/molecules/ImagePromptBox/ImagePromptBox.jsx'),
    read('src/features/chat/ChatViewport.jsx'),
  ]);
  assert.match(card, /const imagePromptResizeRef = useRef\(''\)/);
  assert.equal((card.match(/resizeState=\{imagePromptResizeRef\}/g) || []).length, 2);
  assert.match(prompt, /resizeState.current = previous.style.height/);
  assert.match(prompt, /node.style.height = resizeState.current/);
  assert.match(prompt, /textareaRef=\{attachTextarea\}/);
  assert.equal((viewport.match(/preserveImageReadingRef.current = true;\s+captureSwipeReadingAnchor\(message.index\)/g) || []).length, 2);
  assert.match(viewport, /generationJustStarted && autoScrollEnabled && !preserveImageReadingRef.current/);
  assert.match(viewport, /const scrollToLatest = useCallback\(\(\) => \{\s+preserveImageReadingRef.current = false/);
});

test('image prompt editing remains enabled during generation without overwriting live message state', async () => {
  const read = (relative) => fs.readFile(new URL(`../${relative}`, import.meta.url), 'utf8');
  const [viewport, card, workspace] = await Promise.all([
    read('src/features/chat/ChatViewport.jsx'),
    read('src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx'),
    read('src/features/chat/useChatAttachments.js'),
  ]);
  assert.match(viewport, /imagePromptDisabled=\{loadingChat\}/);
  assert.equal((card.match(/disabled=\{imagePromptDisabled\}/g) || []).length, 2);
  assert.match(card, /prev.imagePromptDisabled === next.imagePromptDisabled/);
  const save = workspace.slice(workspace.indexOf('const handleSaveImagePrompt'), workspace.indexOf('const handleRemoveMessageAttachment'));
  assert.doesNotMatch(save, /current.isStreaming|current.imageGenerating|\.\.\.mapServerMsgToUi\(res.message\)/);
  assert.match(save, /\{ \.\.\.item,/);
});