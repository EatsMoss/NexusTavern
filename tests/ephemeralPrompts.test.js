import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import { once } from 'node:events';
import * as fs from 'node:fs/promises';
import os from 'node:os';
import path from 'node:path';
import test from 'node:test';
import { fileURLToPath, pathToFileURL } from 'node:url';
import express from 'express';

const root = fileURLToPath(new URL('..', import.meta.url));
const route = '/api/ephemeral-prompts';
const characterAvatar = 'Guide.png';
const first = { name: 'User', is_user: true, mes: 'First message' };
const last = { name: 'Guide', is_user: false, mes: 'Last message' };
const historyMarker = { identifier: 'chatHistory', enabled: true, marker: true };
const preset = {
  data: {
    squash_system_messages: false,
    custom_prompt_post_processing: '',
    new_chat_prompt: '',
    names_behavior: -1,
  },
  orderedPrompts: [historyMarker],
};

async function fixture(t) {
  const temp = await fs.mkdtemp(path.join(os.tmpdir(), 'nt-ephemeral-prompts-'));
  t.after(() => fs.rm(temp, { recursive: true, force: true }));
  await Promise.all([
    fs.cp(path.join(root, 'server'), path.join(temp, 'server'), { recursive: true }),
    fs.copyFile(path.join(root, 'package.json'), path.join(temp, 'package.json')),
    ...['src', 'node_modules'].map((name) => fs.symlink(
      path.join(root, name), path.join(temp, name), 'dir',
    )),
  ]);
  const load = (file) => import(pathToFileURL(path.join(temp, 'server', file)));
  const [{ ephemeralPromptsRouter }, compiler, chats, persistence] =
    await Promise.all([
      load('routes/ephemeralPrompts.js'),
      load('services/promptCompiler.js'),
      load('services/chatStore.js'),
      load('services/llmResponsePersistence.js'),
    ]);

  const app = express();
  app.use(express.json());
  app.use(route, ephemeralPromptsRouter);
  const server = app.listen(0, '127.0.0.1');
  await once(server, 'listening');
  t.after(() => new Promise((resolve, reject) => {
    server.close((error) => error ? reject(error) : resolve());
    server.closeAllConnections();
  }));
  const url = `http://127.0.0.1:${server.address().port}${route}`;
  const chatDir = path.join(temp, 'data', 'default-user', 'chats', 'Guide');
  await fs.mkdir(chatDir, { recursive: true });

  async function chat(chatFileName, chatMetadata = {}, messages = [first, last]) {
    const filePath = path.join(chatDir, chatFileName);
    const header = {
      chat_metadata: chatMetadata, user_name: 'User', character_name: 'Guide',
    };
    await fs.writeFile(filePath, [header, ...messages].map((m) =>
      JSON.stringify(m),
    ).join('\n') + '\n');

    const key = { characterAvatar, chatFileName };
    const read = async () => (await fs.readFile(filePath, 'utf8'))
      .trimEnd().split('\n').map((line) => JSON.parse(line));
    const request = async (method, { id, prompt, keyOverride = {} } = {}) => {
      const target = { ...key, ...keyOverride };
      const isQuery = method === 'GET' || method === 'DELETE';
      const endpoint = `${url}${id ? `/${encodeURIComponent(id)}` : ''}`;
      const response = isQuery
        ? await fetch(`${endpoint}?${new URLSearchParams(target)}`, { method })
        : await fetch(endpoint, {
            method,
            headers: { 'Content-Type': 'application/json' },
            body: JSON.stringify({ ...target, prompt }),
          });
      return { status: response.status, body: await response.json() };
    };
    const compile = (options = {}) => compiler.compileChatPrompt({
      ...key,
      cardOverride: { name: 'Guide' },
      presetOverride: preset,
      recapOverride: { enabled: false },
      ...options,
    });
    return { key, request, read, compile };
  }

  return { chat, chatDir, ...chats, ...persistence };
}

function pending(content, options = {}) {
  return Object.freeze({ role: 'system', depth: -1, content, ...options });
}

function withId(prompt) {
  return { id: randomUUID(), ttl: 2, ...prompt };
}

test('Ephemeral prompt contracts', { timeout: 30_000 }, async (t) => {
  const api = await fixture(t);

  await t.test('CRUD preserves order and chat rows and validates input', async () => {
    const { request, read } = await api.chat('crud.jsonl', { note_prompt: 'Note' });
    assert.deepEqual(await request('GET'), { status: 200, body: { prompts: [] } });

    const original = pending('Temporary direction', { role: 'user' });
    const created = await request('POST', { prompt: original });
    assert.equal(created.status, 200);
    assert.equal(created.body.prompts.length, 1);
    const [{ id }] = created.body.prompts;
    assert.match(id, /^[a-f\d-]{36}$/);
    const saved = { id, ...original, ttl: 2 };
    assert.deepEqual(created.body, { prompts: [saved] });

    const second = pending('Second direction', { role: 'assistant', ttl: 5 });
    const added = await request('POST', { prompt: second });
    assert.equal(added.status, 200);
    const secondSaved = { id: added.body.prompts[1].id, ...second };
    assert.notEqual(secondSaved.id, id);
    assert.deepEqual(added.body, { prompts: [saved, secondSaved] });

    const replacement = pending('Replacement', { depth: -20, ttl: 3 });
    const expected = [{ id, ...replacement }, secondSaved];
    assert.deepEqual(await request('PUT', { id, prompt: replacement }), {
      status: 200, body: { prompts: expected },
    });
    assert.deepEqual(await request('GET'), { status: 200, body: { prompts: expected } });

    for (const invalid of [
      { role: 'tool' }, { depth: 0 }, { depth: -1.5 }, { content: ' ' },
      { ttl: 0 }, { ttl: -1 }, { ttl: 1.5 }, { ttl: '2' }, { ttl: null },
      { ttl: Number.MAX_SAFE_INTEGER + 1 },
    ]) {
      const response = await request('POST', { prompt: { ...original, ...invalid } });
      assert.equal(response.status, 400, JSON.stringify(invalid));
    }
    assert.equal((await request('DELETE', { id: 'invalid' })).status, 400);
    assert.equal((await request('DELETE', { id: randomUUID() })).status, 404);
    assert.equal((await request('GET', {
      keyOverride: { chatFileName: 'missing.jsonl' },
    })).status, 404);
    assert.equal((await request('GET', {
      keyOverride: { chatFileName: '../crud.jsonl' },
    })).status, 400);
    assert.deepEqual(await request('DELETE', { id }), {
      status: 200, body: { prompts: [secondSaved] },
    });
    const [header, ...messages] = await read();
    assert.deepEqual(header.chat_metadata, {
      note_prompt: 'Note', ephemeralPrompts: [secondSaved],
    });
    assert.deepEqual(messages, [first, last]);
  });

  await t.test('Require complete filenames for existing regular chat files', async () => {
    const name = 'Guide - Branch #2.JSONL';
    const { request } = await api.chat(name);
    assert.equal((await request('GET')).status, 200);
    for (const chatFileName of ['Guide - Branch #2', 'other\\' + name, `other/${name}`]) {
      assert.equal((await request('GET', { keyOverride: { chatFileName } })).status, 400);
    }
    const chatFileName = 'not-a-file.jsonl';
    await fs.mkdir(path.join(api.chatDir, chatFileName));
    assert.equal((await request('GET', { keyOverride: { chatFileName } })).status, 404);
  });

  await t.test('Compile stored and pending prompts literally at their chat depth', async () => {
    const stored = [
      withId(pending('At the top {{char}}', { depth: -99 })),
      withId(pending('Before last', { depth: -2, role: 'user' })),
      withId(pending('At the bottom', { role: 'assistant' })),
    ];
    const { read, compile } = await api.chat('compile.jsonl', {
      ephemeralPrompts: stored,
      note_prompt: 'Author note for {{char}}',
      note_interval: 1, note_depth: 1, note_position: 1,
    });
    const baseline = await read();
    const additions = Object.freeze([
      pending('\nSame depth for {{char}}\n', { depth: -2 }), pending('End of history'),
    ]);
    const compiled = compile({ ephemeralPrompts: additions });
    assert.deepEqual(compiled.messages.map(({ role, content }) => [role, content]), [
      ['system', 'At the top {{char}}'],
      ['user', first.mes],
      ['system', 'Author note for Guide'],
      ['user', 'Before last'],
      ['system', '\nSame depth for {{char}}\n'],
      ['assistant', last.mes],
      ['assistant', 'At the bottom'],
      ['system', 'End of history'],
    ]);
    assert.equal(compiled.macroCtx.lastMessage, last.mes);
    assert.equal(compiled.macroCtx.charName, 'Guide');
    assert.equal(Object.hasOwn({ ...compiled }, 'macroCtx'), false);
    assert.equal(Object.hasOwn(JSON.parse(JSON.stringify(compiled)), 'macroCtx'), false);
    assert.deepEqual(await read(), baseline);
  });

  await t.test('Reject invalid TTLs and protect the prompt list from metadata patches', async () => {
    const limit = withId(pending('Largest TTL', { ttl: Number.MAX_SAFE_INTEGER }));
    const expired = withId(pending('Expired', { ttl: 0 }));
    const missingTtl = { id: randomUUID(), ...pending('Missing TTL') };
    const { key, request, read } = await api.chat('ttl.jsonl', {
      ephemeralPrompts: [limit, expired, missingTtl],
    });
    const args = [key.characterAvatar, key.chatFileName];
    assert.deepEqual((await request('GET')).body, { prompts: [limit] });
    const baseline = await read();
    await assert.rejects(api.appendChatMessage(...args, { mes: 'Rejected' }, false, {
      ephemeralPrompts: [pending('Bad TTL', { ttl: 0 })],
    }), /TTL/);
    assert.deepEqual(await read(), baseline);

    await api.appendChatMessage(...args, { mes: 'Accepted' });
    await api.patchChatMetadata(...args, { ephemeralPrompts: [limit], note_depth: 5 });
    const [header] = await read();
    assert.deepEqual(header.chat_metadata, {
      ephemeralPrompts: [{ ...limit, ttl: limit.ttl - 1 }], note_depth: 5,
    });

    const invalid = await api.chat('expired.jsonl', { ephemeralPrompts: [expired] });
    await api.appendChatMessage(invalid.key.characterAvatar, invalid.key.chatFileName);
    const [cleaned] = await invalid.read();
    assert.deepEqual(cleaned.chat_metadata.ephemeralPrompts, []);
  });

  await t.test('Save tree additions once and age only new chat turns', async () => {
    const existing = [withId(pending('Expires first', { ttl: 1 }))];
    const { key, read, compile, request } = await api.chat('turns.jsonl', {
      ephemeralPrompts: existing,
    });
    const additions = Object.freeze([pending('From decision tree')]);
    const compiled = compile({ ephemeralPrompts: additions });
    assert.ok(compiled.messages.some((m) => m.content === additions[0].content));
    const finish = (mode, text, ephemeralPrompts, persist = true) =>
      api.finalizeAndPersistStreamResponse({
        ...key,
        normalizedMode: mode,
        resolvedIdx: mode === 'reply' ? null : 2,
        baseContinueText: 'Swipe text',
        compiled,
        persist,
        activeTarget: { connectionName: 'Test API', modelName: 'Test Model' },
        ephemeralPrompts,
        attemptResult: {
          stoppedByUser: false,
          generatedText: text,
          generatedReasoning: '',
          durationMs: 25,
          genStartedIso: '2026-01-01T00:00:00.000Z',
          genFinishedIso: '2026-01-01T00:00:00.025Z',
        },
      });

    const baseline = await read();
    await finish('reply', 'Preview', additions, false);
    assert.deepEqual(await read(), baseline);
    assert.equal((await finish('reply', 'Saved reply', additions)).totalMessages, 3);
    const [, , , assistant] = await read();
    assert.equal(assistant.mes, 'Saved reply');
    const state = async () => (await request('GET')).body.prompts;
    const [created] = await state();
    assert.ok(created.id);
    assert.notEqual(created.id, existing[0].id);
    assert.deepEqual(await state(), [{ id: created.id, ...additions[0], ttl: 2 }]);

    const swipeAddition = pending('Swipe direction', { ttl: 3 });
    const continueAddition = pending('Continuation direction', { ttl: 4 });
    assert.equal((await finish('swipe', 'Swipe text', [swipeAddition])).totalMessages, 3);
    assert.equal((await finish('continue', ' continued', [continueAddition])).totalMessages, 3);
    const [kept, swipe, continued] = await state();
    assert.equal((await state()).length, 3);
    assert.deepEqual(kept, created);
    assert.deepEqual(swipe, { id: swipe.id, ...swipeAddition });
    assert.deepEqual(continued, { id: continued.id, ...continueAddition });
    assert.equal(new Set([kept.id, swipe.id, continued.id]).size, 3);
    assert.deepEqual((await read()).slice(1).map((m) => m.mes), [
      first.mes, last.mes, 'Swipe text continued',
    ]);

    const args = [key.characterAvatar, key.chatFileName];
    const afterContinue = await read();
    await api.getOrSelectMessageSwipe(...args, 2, 0, { persistSelection: false });
    assert.deepEqual(await read(), afterContinue);
    await api.getOrSelectMessageSwipe(...args, 2, 0);
    await api.deleteMessageSwipe(...args, 2, 0);
    await api.patchChatMessage(...args, 2, { mes: 'Edited reply' });
    await api.appendChatMessage(...args, { mes: 'System event', is_system: true });
    assert.deepEqual(await state(), [kept, swipe, continued]);

    await api.appendChatMessage(...args, { mes: 'New user message' });
    await api.deleteChatMessage(...args, 4);
    assert.deepEqual(await state(), [
      { ...kept, ttl: 1 }, { ...swipe, ttl: 2 }, { ...continued, ttl: 3 },
    ]);
    await Promise.all([
      api.appendChatMessage(...args, { mes: 'Concurrent user message' }),
      api.appendChatMessage(...args, { mes: 'Concurrent reply', is_user: false }),
    ]);
    assert.deepEqual(await state(), [{ ...continued, ttl: 1 }]);
    assert.equal((await read()).length, 7);
    await api.deleteChatMessage(...args, 4, { truncateTail: true });
    await api.deleteChatMessagesBatch(...args, [0, 1]);
    assert.deepEqual(await state(), [{ ...continued, ttl: 1 }]);
    await api.appendChatMessage(...args, { mes: 'Final reply', is_user: false });
    const [header] = await read();
    assert.deepEqual(header.chat_metadata.ephemeralPrompts, []);
  });
});
