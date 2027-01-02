import test from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import os from 'node:os';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { execFileSync } from 'node:child_process';
import { buildMacroContext } from '../src/core/macros/macroContext.js';
import { renderTemplate as resolveMacros } from '../src/core/templates/engine.js';
import { applyMacroVariableChanges, diffMacroVariables } from '../src/core/macros/macroState.js';

test('macro context reads active swipe, history IDs, card fields and isolated variable maps', () => {
  const settings = { extension_settings: { variables: { global: { shared: 'value' } } } };
  const metadata = { variables: { score: 2 } };
  const ctx = buildMacroContext({ settings, metadata, userName: 'Bob', card: {
    name: 'Alice', creator_notes: 'Notes', character_version: 'v2', first_mes: 'Hello {{user}}',
    extensions: { depth_prompt: { prompt: 'Depth' } },
  }, messages: [{ is_user: true, mes: 'Hi' }, { mes: 'stale', swipes: ['One', 'Two', 'Three'], swipe_id: 1 }],
  modelId: 'fallback-model', maxContextTokens: 4000, maxResponseTokens: 1000 });
  assert.equal(resolveMacros('{{lastChatMessage}}|{{lastMessageId}}|{{currentSwipeId}}|{{lastSwipeId}}', ctx), 'Two|1|2|3');
  const card = '{{charCreatorNotes}}|{{charVersion}}|{{charDepthPrompt}}|{{charFirstMessage}}';
  assert.equal(resolveMacros(card, ctx), 'Notes|v2|Depth|Hello {{user}}');
  const info = '{{model}}|{{maxPrompt}}|{{globalVariables.shared}}{{variables.score | plus: 1}}';
  assert.equal(resolveMacros(info, ctx), 'fallback-model|3000|value3');
  assert.equal(metadata.variables.score, 2);
  assert.equal(settings.extension_settings.variables.global.shared, 'value');
});

test('variable changes preserve unrelated edits and delete only specified keys', () => {
  const changes = diffMacroVariables(new Map([['old', 1], ['same', 2]]), new Map([['new', 3], ['same', 2]]));
  assert.deepEqual(applyMacroVariableChanges({ old: 1, same: 2, external: 4 }, changes), { new: 3, same: 2, external: 4 });
});

test('date filters support formats, UTC offsets and differences', () => {
  const now = new Date('2026-12-07T12:05:09.123Z');
  assert.equal(resolveMacros("{{'UTC+3' | time}}", { now }), '3:05 PM');
  assert.equal(resolveMacros("{{'UTC-03:30' | time}}", { now }), '8:35 AM');
  const format = "{{'[Year:] YYYY [unix:] X' | datetimeformat}}";
  assert.equal(resolveMacros(format, { now }), 'Year: 2026 unix: 1796645109');
  const diff = "{{'2026-12-07T12:00:00Z' | timeDiff: '2026-12-07T10:00:00Z'}}";
  assert.equal(resolveMacros(diff, { now }), '2 hours');
  assert.equal(resolveMacros('{{idleDuration}}', { now, lastUserMessageDate: '2026-12-07T12:03:09.123Z' }), '2 minutes');
  assert.throws(() => resolveMacros("{{'UTC+999' | time}}", { now }), /Invalid time/);
});

test('compiler preview and successful reply/swipe persistence use isolated ST-compatible state', () => {
  const root = fileURLToPath(new URL('../', import.meta.url));
  const workspace = fs.mkdtempSync(path.join(os.tmpdir(), 'nt-macro-context-'));
  try {
    fs.cpSync(path.join(root, 'server'), path.join(workspace, 'server'), { recursive: true });
    fs.cpSync(path.join(root, 'src', 'core'), path.join(workspace, 'src', 'core'), { recursive: true });
    fs.writeFileSync(path.join(workspace, 'package.json'), '{"type":"module"}');
    fs.symlinkSync(path.join(root, 'node_modules'), path.join(workspace, 'node_modules'), 'junction');
    const output = execFileSync(process.execPath, ['--input-type=module', '-e', `
      import assert from 'node:assert/strict';
      import fs from 'node:fs';
      import path from 'node:path';
      import { compileChatPrompt } from './server/services/promptCompiler.js';
      import { SETTINGS_FILE_PATH } from './server/services/cardStore.js';
      import { resolveChatFilePath, writeParsedJsonlChat, readParsedJsonlChat } from './server/services/chatStore.js';
      import { persistGeneratedOutput } from './server/services/llmResponsePersistence.js';
      import { persistGlobalMacroVariables } from './server/services/macroVariablePersistence.js';
      const settings = { nexustavern_generation_settings: { openai_max_context: 4000, openai_max_tokens: 1000, squash_system_messages: false, new_chat_prompt: '' }, username: 'Bob', extension_settings: { variables: { global: { shared: 'saved' } } } };
      fs.mkdirSync(path.dirname(SETTINGS_FILE_PATH), { recursive: true });
      fs.writeFileSync(SETTINGS_FILE_PATH, JSON.stringify(settings));
      const characterAvatar = 'macro-fixture.json';
      const chatFileName = 'test.jsonl';
      const { filePath } = resolveChatFilePath(characterAvatar, chatFileName);
      await writeParsedJsonlChat(filePath, { user_name: 'Bob', chat_metadata: { variables: { count: '0' }, untouched: 'keep' } }, [
        { is_user: true, mes: 'Hello' }, { is_user: false, mes: 'Second', swipes: ['First', 'Second'], swipe_id: 1 },
      ]);
      const beforeChat = fs.readFileSync(filePath, 'utf8');
      const beforeSettings = fs.readFileSync(SETTINGS_FILE_PATH, 'utf8');
      const input = { characterAvatar, chatFileName, cardOverride: { name: 'Alice', creator_notes: 'Notes' },
        targetModel: { modelId: 'fallback-model' }, presetOverride: { data: { openai_max_context: 4000, openai_max_tokens: 1000, squash_system_messages: false, new_chat_prompt: '' },
          orderedPrompts: [{ identifier: 'main', role: 'system', enabled: true,
            content: '{{lastChatMessage}}|{{lastMessageId}}|{{currentSwipeId}}|{{lastSwipeId}}|' +
              '{{charCreatorNotes}}|{{model}}|{{maxPrompt}}|' +
              "{{'count' | incvar}}{{'shared' | addglobalvar: '-changed'}}" },
            { identifier: 'chatHistory', marker: true, enabled: true }] } };
      const compiled = compileChatPrompt(input);
      assert.equal(compiled.messages.find(m => m.source === 'main').content, 'Second|1|2|2|Notes|fallback-model|3000|1');
      assert.equal(compileChatPrompt(input).messages.find(m => m.source === 'main').content, compiled.messages.find(m => m.source === 'main').content);
      assert.equal(fs.readFileSync(filePath, 'utf8'), beforeChat);
      assert.equal(fs.readFileSync(SETTINGS_FILE_PATH, 'utf8'), beforeSettings);
      const base = { persist: true, characterAvatar, chatFileName, normalizedMode: 'reply', charName: 'Alice',
        finalCleanText: 'Reply', finalCleanReasoning: '', target: { connectionName: 'Test', modelName: 'Test' },
        macroVariableChanges: compiled.macroVariableChanges };
      await persistGeneratedOutput(base);
      await persistGlobalMacroVariables(compiled.macroVariableChanges.global);
      let parsed = readParsedJsonlChat(filePath);
      assert.equal(parsed.header.chat_metadata.variables.count, '1');
      assert.equal(parsed.header.chat_metadata.untouched, 'keep');
      assert.equal(parsed.messages.at(-1).macroVariableChanges, undefined);
      const saved = JSON.parse(fs.readFileSync(SETTINGS_FILE_PATH));
      assert.equal(saved.extension_settings.variables.global.shared, 'saved-changed');
      await persistGeneratedOutput({ ...base, normalizedMode: 'swipe', resolvedIdx: 2,
        macroVariableChanges: { local: { set: { count: '2' }, remove: [] } } });
      parsed = readParsedJsonlChat(filePath);
      assert.equal(parsed.header.chat_metadata.variables.count, '2');
      assert.equal(parsed.messages[2].swipes.length, 2);
      await persistGeneratedOutput({ ...base, normalizedMode: 'continue', resolvedIdx: 2,
        macroVariableChanges: { local: { set: { count: '3' }, remove: [] } } });
      assert.equal(readParsedJsonlChat(filePath).header.chat_metadata.variables.count, '3');
      const persistedChat = fs.readFileSync(filePath, 'utf8');
      assert.equal(await persistGeneratedOutput({ ...base, persist: false }), null);
      assert.equal(await persistGeneratedOutput({ ...base, finalCleanText: '', finalCleanReasoning: '' }), null);
      assert.equal(fs.readFileSync(filePath, 'utf8'), persistedChat);
      const preview = compileChatPrompt({ ...input, characterAvatar: '', chatFileName: '', messagesOverride: [
        { is_user: true, mes: 'Hi' }, { is_user: false, mes: 'stale', swipes: ['A', 'B', 'C'], swipeId: 2 },
      ] });
      assert.ok(preview.messages.find(m => m.source === 'main').content.startsWith('C|1|3|3|'));
      console.log('Isolated macro checks passed');
    `], { cwd: workspace, encoding: 'utf8', timeout: 30000 });
    assert.match(output, /Isolated macro checks passed/);
  } finally {
    fs.rmSync(workspace, { recursive: true, force: true });
  }
});