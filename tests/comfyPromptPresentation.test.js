import { test } from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import { toCompactClientMessage, writeParsedJsonlChat, readParsedJsonlChat, invalidateChatFileCache } from '../server/services/chatJsonlCodec.js';

const extra = (positive) => ({ media: [{ type: 'image', url: '/user/images/fixture.png' }],
  nexustavern: { plugin: { id: 'comfyui', messageId: 'image', variantId: positive,
    prompts: { positive, negative: 'Private negative' }, snapshot: { private: true }, jobId: 'job', promptId: 'prompt' } } });

test('image cards expose only the final positive prompt of the selected variant after JSONL reload', async () => {
  const directory = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-comfy-prompt-ui-'));
  const filePath = path.join(directory, 'chat.jsonl');
  const first = extra('Style prefix\nOriginal forest');
  const second = extra('Style prefix\nReviewed mountain');
  const message = { is_system: true, name: 'ComfyUI', mes: '', extra: first,
    swipes: ['', ''], swipe_id: 1, swipe_info: [{ extra: first }, { extra: second }] };
  try {
    await writeParsedJsonlChat(filePath, { chat_metadata: {} }, [message]);
    invalidateChatFileCache(filePath);
    const saved = readParsedJsonlChat(filePath).messages[0];
    const active = toCompactClientMessage(saved, 0);
    assert.equal(active.plugin.positivePrompt, 'Style prefix\nReviewed mountain');
    assert.equal(toCompactClientMessage({ ...saved, swipe_id: 0 }, 0).plugin.positivePrompt, 'Style prefix\nOriginal forest');
    assert.doesNotMatch(JSON.stringify(active.plugin), /negative|snapshot|jobId|promptId/);
    assert.equal(toCompactClientMessage({ is_system: true, extra: { nexustavern: {
      plugin: { id: 'comfyui', messageId: 'legacy' } } } }, 0).plugin.positivePrompt, '');
    assert.equal(toCompactClientMessage({ extra: first }, 0).plugin, undefined);
  } finally { invalidateChatFileCache(filePath); await fs.rm(directory, { recursive: true, force: true }); }
});

test('image prompt reuses the collapsed recap shell with immediate editing and autosave', async () => {
  const read = (relative) => fs.readFile(new URL(`../${relative}`, import.meta.url), 'utf8');
  const [prompt, recap, kit, sandbox, card, composer, toggles] = await Promise.all([
    read('src/ui/molecules/ImagePromptBox/ImagePromptBox.jsx'), read('src/ui/molecules/MessageRecapBox/MessageRecapBox.jsx'),
    read('src/ui/index.js'), read('src/ui/tokens/TokenSandbox.jsx'), read('src/ui/organisms/ChatMessageCard/ChatMessageCard.jsx'),
    read('src/features/chat/ChatComposer.jsx'), read('src/ui/molecules/IconToggleGroup/IconToggleGroup.css'),
  ]);
  assert.match(prompt, /<MessageRecapBox/);
  assert.match(prompt, /recapText=\{draft\}/);
  assert.match(prompt, /label="Image Prompt"/);
  assert.doesNotMatch(prompt, /defaultOpen|isCompressed|dangerouslySetInnerHTML/);
  assert.match(prompt, /<Textarea/);
  assert.match(prompt, /createComfyAutosave/);
  assert.match(prompt, /onBlur=\{handleBlur\}/);
  assert.doesNotMatch(prompt, /onSaveRecap=|editLabel=|saveLabel=/);
  assert.match(recap, /defaultOpen = false/);
  assert.match(recap, /label = 'Scene Recap'/);
  assert.match(recap, /icon = 'scissors'/);
  assert.match(recap, /aria-expanded=\{effectiveOpen\}/);
  assert.match(recap, /e.key === 'Enter' \|\| e.key === ' '/);
  assert.match(kit, /export \{ ImagePromptBox \}/);
  assert.match(sandbox, /positivePrompt: imagePrompt/);
  assert.match(sandbox, /onSaveImagePrompt=/);
  assert.ok(card.indexOf('<ImagePromptBox') > card.indexOf('message.attachments.map'));
  assert.ok(card.indexOf('<ImagePromptBox') < card.indexOf('<footer className="bb-chat-msg-card__footer"'));
  assert.match(card, /<ImagePromptBox key=\{message.plugin.messageId\}/);
  assert.match(card, /variantId=\{message.plugin.variantId\}/);
  assert.match(card, /prompt=\{message.plugin.positivePrompt\}/);
  assert.match(card, /icon="seedRotation" variant="ghost" size="md"/);
  assert.doesNotMatch(card, /label="Regenerate Prompt on Swipe"/);
  assert.match(composer, /<IconToggleGroup\s+variant="ghost"/);
  assert.match(toggles, /\.bb-icon-toggle-btn--ghost\.is-active,[\s\S]*?background: transparent/);
});