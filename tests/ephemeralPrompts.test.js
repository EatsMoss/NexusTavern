import assert from 'node:assert/strict';
import { randomUUID } from 'node:crypto';
import * as fs from 'node:fs/promises';
import path from 'node:path';
import test from 'node:test';
import { isolateServer, mountApi } from './serverFixture.js';
import {
  advancePromptTurn, promptRows, refreshPromptList, updatePromptPreview,
} from '../src/features/chat/ephemeral-prompts/promptVisibility.js';

const route = '/api/ephemeral-prompts';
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
  const server = await isolateServer(t);
  const [{ ephemeralPromptsRouter }, compiler, chats, persistence] = await server.load(
    'routes/ephemeralPrompts.js', 'services/promptCompiler.js',
    'services/chatStore.js', 'services/llmResponsePersistence.js',
  );
  const send = await mountApi(t, { [route]: ephemeralPromptsRouter });

  async function chat(name, metadata = {}, history = [first, last]) {
    const { key, read: raw } = await server.chat(name, metadata, history);
    const read = async () => (await raw()).trimEnd().split('\n').map(JSON.parse);
    const request = (method, { id, prompt, keyOverride } = {}, status) => {
      const target = { ...key, ...keyOverride };
      const endpoint = id ? `${route}/${encodeURIComponent(id)}` : route;
      return method === 'GET' || method === 'DELETE'
        ? send(method, `${endpoint}?${new URLSearchParams(target)}`, undefined, status)
        : send(method, endpoint, { ...target, prompt }, status);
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

  return { chat, chatDir: server.chatDir, ...chats, ...persistence };
}

function pending(content, options = {}) {
  return Object.freeze({ role: 'system', depth: -1, content, ...options });
}

function withId(prompt) {
  return { id: randomUUID(), ttl: 2, ...prompt };
}

test('place only active prompts and live previews in chat gaps', () => {
  const at = (depth) => withId(pending(String(depth), { depth }));
  const rows = promptRows({
    prompts: [-9, 0, 1, -2, 3, 9].map(at),
    preview: { prompts: [at(-1)] },
    expiredPrompts: [at(-1), at(-2), at(9)],
  }, 3);
  const depths = (gap) => rows.get(gap).map(({ depth }) => depth);
  assert.deepEqual(depths(0), [-9, 0]);
  assert.deepEqual(depths(1), [1]);
  assert.deepEqual(depths(2), [-2]);
  assert.deepEqual(depths(3), [3, 9, -1]);
});

test('exclude expired prompts from chat in every generation mode', () => {
  const active = withId(pending('Active'));
  const expired = withId(pending('Expired', { ttl: 1 }));
  const state = { prompts: [active], expiredPrompts: [expired] };
  for (const [mode, gap] of [['reply', 19], ['swipe', 19], ['continue', 20]]) {
    assert.deepEqual(promptRows(state, 20, mode), new Map([[gap, [active]]]));
  }
});

test('retain expired prompts until the next saved message', () => {
  const first = withId(pending('First', { ttl: 1 }));
  const second = withId(pending('Second'));
  const active = { ...second, ttl: 1 };
  const injection = withId(pending('Decision', { ttl: 1 }));
  const turn = advancePromptTurn({ prompts: [first, second] }, [injection]);
  assert.deepEqual(turn, {
    prompts: [active], expiredPrompts: [first, injection],
  });
  const refreshed = refreshPromptList(turn, [active]);
  assert.deepEqual(refreshPromptList(refreshed, [active]), turn);
  const next = advancePromptTurn(refreshed);
  assert.deepEqual(next, { prompts: [], expiredPrompts: [active] });
  assert.deepEqual(advancePromptTurn(next), { prompts: [], expiredPrompts: [] });
  assert.deepEqual(advancePromptTurn(turn), next);
  assert.equal(second.ttl, 2);
});

test('show decision prompts until expiry or the first saved refresh', () => {
  const once = withId(pending('Once', { ttl: 1 }));
  const twice = withId(pending('Twice'));
  const show = (preview, prompt) => updatePromptPreview(preview, 'reply', {
    type: 'decision_prompt', prompt,
  });
  const first = show(null, once);
  assert.deepEqual(first.prompts, [once]);
  const preview = show(first, twice);
  const state = { prompts: [], expiredPrompts: [], preview };
  const refreshed = { ...state, ...refreshPromptList(state, []) };
  assert.deepEqual(refreshed.preview.prompts, [once, twice]);

  const done = { type: 'done', message: last, expiredPrompts: [once] };
  const saved = {
    ...advancePromptTurn(refreshed, done.expiredPrompts),
    preview: updatePromptPreview(refreshed.preview, 'reply', done),
  };
  assert.deepEqual(saved.preview.prompts, [twice]);
  assert.deepEqual(saved.expiredPrompts, [once]);
  const active = { ...twice, id: randomUUID(), ttl: 1 };
  assert.deepEqual(refreshPromptList(saved, [active]), {
    prompts: [active], expiredPrompts: [once], preview: null,
  });
});

test('clear only the interrupted request’s previews', () => {
  const event = { type: 'decision_prompt', prompt: withId(pending('Retry')) };
  const preview = updatePromptPreview(null, 'first', event);
  for (const end of [null, { type: 'done', message: last, stopped: true }]) {
    assert.equal(updatePromptPreview(preview, 'first', end), null);
  }
  const next = updatePromptPreview(preview, 'second', event);
  assert.deepEqual(next.prompts, [event.prompt]);
  assert.equal(updatePromptPreview(next, 'first', null), next);
});

test('exclude manual deletions and active prompts from expired entries', () => {
  const entry = withId(pending('Remove', { ttl: 1 }));
  const start = { prompts: [entry], expiredPrompts: [] };
  const empty = { prompts: [], expiredPrompts: [] };
  assert.deepEqual(advancePromptTurn(refreshPromptList(start, [])), empty);
  const pendingRead = refreshPromptList(start, start.prompts, entry.id);
  assert.deepEqual(advancePromptTurn(pendingRead), empty);
  const turn = advancePromptTurn(start);
  assert.deepEqual(refreshPromptList(turn, [], entry.id), empty);
  assert.deepEqual(refreshPromptList(turn, [entry]), start);
});

test('Ephemeral prompt contracts', { timeout: 30_000 }, async (t) => {
  const api = await fixture(t);

  await t.test('CRUD preserves order and chat rows and validates input', async () => {
    const { request, read } = await api.chat('crud.jsonl', { note_prompt: 'Note' });
    assert.deepEqual(await request('GET'), { prompts: [] });

    const original = pending('Temporary direction', { role: 'user', depth: 0 });
    const created = await request('POST', { prompt: original });
    const [{ id }] = created.prompts;
    assert.match(id, /^[a-f\d-]{36}$/);
    const saved = { id, ...original, ttl: 2 };
    assert.deepEqual(created, { prompts: [saved] });

    const second = pending('Second direction', { role: 'assistant', ttl: 5 });
    const added = await request('POST', { prompt: second });
    const secondSaved = { id: added.prompts[1].id, ...second };
    assert.notEqual(secondSaved.id, id);
    assert.deepEqual(added, { prompts: [saved, secondSaved] });

    const replacement = pending('Replacement', { depth: 20, ttl: 3 });
    const expected = [{ id, ...replacement }, secondSaved];
    assert.deepEqual(await request('PUT', { id, prompt: replacement }), { prompts: expected });
    assert.deepEqual(await request('GET'), { prompts: expected });

    for (const invalid of [
      { role: 'tool' }, { depth: '0' }, { depth: -1.5 }, { content: ' ' },
      { depth: 1.5 }, { depth: Number.MAX_SAFE_INTEGER + 1 },
      { ttl: 0 }, { ttl: -1 }, { ttl: 1.5 }, { ttl: '2' }, { ttl: null },
      { ttl: Number.MAX_SAFE_INTEGER + 1 },
    ]) {
      await request('POST', { prompt: { ...original, ...invalid } }, 400);
    }
    await request('DELETE', { id: 'invalid' }, 400);
    await request('DELETE', { id: randomUUID() }, 404);
    await request('GET', { keyOverride: { chatFileName: 'missing.jsonl' } }, 404);
    await request('GET', { keyOverride: { chatFileName: '../crud.jsonl' } }, 400);
    assert.deepEqual(await request('DELETE', { id }), { prompts: [secondSaved] });
    const [header, ...messages] = await read();
    assert.deepEqual(header.chat_metadata, {
      note_prompt: 'Note', ephemeralPrompts: [secondSaved],
    });
    assert.deepEqual(messages, [first, last]);
  });

  await t.test('Require complete filenames for existing regular chat files', async () => {
    const name = 'Guide - Branch #2.JSONL';
    const { request } = await api.chat(name);
    await request('GET');
    for (const chatFileName of ['Guide - Branch #2', 'other\\' + name, `other/${name}`]) {
      await request('GET', { keyOverride: { chatFileName } }, 400);
    }
    const chatFileName = 'not-a-file.jsonl';
    await fs.mkdir(path.join(api.chatDir, chatFileName));
    await request('GET', { keyOverride: { chatFileName } }, 404);
  });

  await t.test('Compile stored and pending prompts literally at their chat depth', async () => {
    const stored = [
      withId(pending('At the top {{char}}', { depth: -99 })),
      withId(pending('Beyond history', { depth: 99 })),
      withId(pending('Depth one', { depth: 1 })),
      withId(pending('Depth zero', { depth: 0 })),
      withId(pending('Before last', { depth: -2, role: 'user' })),
      withId(pending('At the bottom', { role: 'assistant' })),
    ];
    const middle = { ...first, mes: 'Middle message' };
    const { read, compile } = await api.chat('compile.jsonl', {
      ephemeralPrompts: stored,
      note_prompt: 'Author note for {{char}}',
      note_interval: 1, note_depth: 1, note_position: 1,
    }, [first, middle, last]);
    const baseline = await read();
    const additions = Object.freeze([
      pending('\nSame depth for {{char}}\n', { depth: -2 }),
      pending('After first', { depth: 1 }), pending('End of history', { depth: -1 }),
    ]);
    const compiled = compile({ ephemeralPrompts: additions });
    assert.deepEqual(compiled.messages.map(({ role, content }) => [role, content]), [
      ['system', 'At the top {{char}}'],
      ['system', 'Depth zero'],
      ['user', first.mes],
      ['system', 'Depth one'],
      ['system', 'After first'],
      ['user', middle.mes],
      ['system', 'Author note for Guide'],
      ['user', 'Before last'],
      ['system', '\nSame depth for {{char}}\n'],
      ['assistant', last.mes],
      ['system', 'Beyond history'],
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
    assert.deepEqual(await request('GET'), { prompts: [limit] });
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
    const state = async () => (await request('GET')).prompts;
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
